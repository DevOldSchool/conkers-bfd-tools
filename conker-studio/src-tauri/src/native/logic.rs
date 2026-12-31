// Unrelocated US event VM, scene script and actor control records. These are
// distinct instruction sets. Keep source offsets and selectors even where the
// meaning of a particular call is unknown. Nothing here executes game code.
use super::*;
use serde_json::{json, Value};
const ARITY: [usize; 31] = [
    0, 3, 3, 3, 3, 3, 2, 2, 2, 3, 3, 3, 3, 3, 2, 1, 2, 2, 3, 3, 3, 3, 3, 3, 1, 1, 1, 1, 0, 3, 3,
];
pub(super) const DATA: usize = 0x80082b20;
/// What each event needs and completes (gTaskTable), in records of 20 bytes.
const EVENTS: usize = 0x80087430;
type Commands = Vec<(usize, usize, bool, Vec<(usize, i32)>)>;

/// The scene of the cutscenes that any scene can play.
const SHARED_CUTSCENES: usize = 37;
/// A program offset, the slot of a script and its scene, if not the current one.
type ScriptRequest = (usize, usize, Option<usize>);

// Native 6, class 1 starts a script or puts it next (1509C440). Only accept
// adjacent literal pushes, in reverse order, with no branch into the packet and
// an unambiguous pending argument count.
fn script_requests(rows: &Commands, entries: &[usize]) -> Vec<ScriptRequest> {
    use std::collections::VecDeque;
    let mut targets = BTreeSet::new();
    let mut pending = VecDeque::new();
    for &entry in entries {
        if entry != 0 {
            targets.insert(entry);
            pending.push_back((entry, 0));
        }
    }
    for (_, operation, _, args) in rows {
        for &(mode, dest) in args {
            if mode == 3 {
                targets.insert(dest as usize);
                if *operation == 25 {
                    pending.push_back((dest as usize, 0));
                }
            }
        }
    }
    let mut counts = vec![None; rows.len()];
    while let Some((offset, count)) = pending.pop_front() {
        let Ok(index) = rows.binary_search_by_key(&offset, |row| row.0) else {
            continue;
        };
        let count = match counts[index] {
            None => count,
            Some(old) if old == count || old == usize::MAX => continue,
            _ => usize::MAX,
        };
        counts[index] = Some(count);
        let (_, operation, _, args) = &rows[index];
        let after = match operation {
            24 => count.saturating_add(1),
            25 => 0,
            _ => count,
        };
        if matches!(operation, 15..=17) {
            if let Some(&(3, dest)) = args.last() {
                pending.push_back((dest as usize, after));
            }
        }
        if !matches!(operation, 15 | 26 | 28) && index + 1 < rows.len() {
            pending.push_back((rows[index + 1].0, after));
        }
    }
    let mut requests = vec![];
    for i in 2..rows.len() {
        let (offset, operation, _, args) = &rows[i];
        if *operation != 25 || args.as_slice() != [(6, 6)] {
            continue;
        }
        let Some(count @ 2..=8) = counts[i] else {
            continue;
        };
        // What the call gets, as far back as nothing else can lead into it.
        let pushed: Vec<_> = (0..count.min(i))
            .take_while(|back| !targets.contains(&rows[i - back].0))
            .map_while(
                |back| match (rows[i - 1 - back].1, &rows[i - 1 - back].3[..]) {
                    (24, &[(mode, value)]) => Some((mode == 4).then_some(value)),
                    _ => None,
                },
            )
            .collect();
        let (Some(&Some(selector @ 0x1000..=0x1fff)), Some(&Some(command))) =
            (pushed.first(), pushed.get(1))
        else {
            continue;
        };
        let scene = match (command, count) {
            // More arguments than these say where it happens.
            (1 | 2, 2 | 6) | (3, 4 | 8) => None,
            (1 | 2, 3) | (3, 5) => match pushed.get(count - 1) {
                Some(&Some(actor)) if command < 3 && actor & 0xf000 == 0x2000 => None,
                Some(&Some(scene)) => Some(scene as usize),
                _ => continue,
            },
            (4 | 5, 2 | 6) => Some(SHARED_CUTSCENES),
            _ => continue,
        };
        requests.push((*offset, selector as usize & 0xfff, scene));
    }
    requests
}

// The script loader computes the same sum in the game before it applies an edit.
pub(super) fn script_sum(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0, |sum: u32, &byte| {
        sum.wrapping_mul(31).wrapping_add(byte.into())
    })
}

fn event_program(bytes: &[u8], id: usize, out: &mut Studio) -> Result<Value> {
    let end = match word(bytes, 8) {
        0 => bytes.len(),
        n => n,
    };
    ensure!(
        word(bytes, 4) == bytes.len() && end <= bytes.len() && end >= 34,
        "Invalid program header"
    );
    let mut rows = Commands::new();
    let mut position = 32;
    let mut constants = BTreeMap::new();
    while position < end {
        let offset = position;
        let header = word(bytes, position);
        position += 2;
        let operation = header & 63;
        ensure!((1..ARITY.len()).contains(&operation), "Invalid operation");
        let mut wide = header & 64 != 0;
        let mut args = Vec::with_capacity(ARITY[operation]);
        for index in 0..ARITY[operation] {
            let mode = (header >> (13 - 3 * index)) & 7;
            ensure!(mode < 7, "Unknown operand mode");
            let value = if wide && matches!(mode, 3 | 4 | 6) {
                wide = false;
                position += 4;
                u32be(bytes, position - 4) as i32
            } else {
                position += 2;
                word(bytes, position - 2) as i16 as i32
            };
            if mode == 2 {
                let text = bytes
                    .get(end + value as usize..)
                    .ok_or_else(|| anyhow::anyhow!("Unknown constant"))?;
                let text = text.split(|byte| *byte == 0).next().unwrap();
                constants.insert(value, std::str::from_utf8(text)?);
            }
            args.push((mode, value));
        }
        ensure!(position <= end && !wide, "Truncated operation");
        rows.push((offset, operation, header & 64 != 0, args));
    }
    for (_, _, _, args) in &rows {
        for (mode, target) in args {
            if *mode == 3 {
                ensure!(
                    rows.binary_search_by_key(&(*target as usize), |row| row.0)
                        .is_ok(),
                    "Invalid event target"
                )
            }
        }
    }
    let entries = [
        32,
        word(bytes, 14),
        word(bytes, 16),
        word(bytes, 18),
        word(bytes, 20),
    ];
    let requests = script_requests(&rows, &entries);
    let file = format!("program-{id}.json");
    out.files.insert(
        file.clone(),
        serde_json::to_vec(&(rows.as_slice(), constants))?,
    );
    Ok(
        json!({"kind":"program","native":id,"file":file,"count":rows.len(),"flags":word(bytes,0),"stateBytes":word(bytes,6),"sum":script_sum(bytes),"entrypoints":entries,"scriptRequests":requests}),
    )
}

fn behavior(bytes: &[u8], id: usize, out: &mut Studio) -> Result<Option<Value>> {
    // As in the animation label generator, leave tables outside the reviewed
    // program grammar unsupported. Their timed motion events are independent.
    // behaviorNames.ts lists the same tables to say that they are not decoded.
    if matches!(id, 21 | 40 | 119) || bytes.is_empty() || u32be(bytes, 0) == 0 {
        return Ok(None);
    }
    let end = u32be(bytes, 0);
    let mut bindings = BTreeMap::<usize, Vec<u8>>::new();
    for row in bytes[end..].chunks_exact(8) {
        let off = u32be(row, 0);
        if off == 0 {
            break;
        }
        ensure!(off + 16 < end, "Invalid actor program");
        bindings.entry(off + 16).or_default().push(row[4]);
    }
    if bindings.is_empty() {
        return Ok(None);
    }
    let mut rows = vec![];
    for (start, selectors) in &bindings {
        let next = bindings
            .range(start + 1..)
            .next()
            .map_or(end, |(&next_start, _)| next_start);
        let mut position = *start;
        let last = bytes[position..next]
            .iter()
            .rposition(|byte| *byte != 0)
            .map_or(position, |index| position + index + 1);
        while position < last {
            let operation = bytes[position];
            let size = if operation >= 247 { 1 } else { 5 };
            ensure!(position + size <= next, "Truncated AI command");
            rows.push((
                position,
                operation,
                &bytes[position + 1..position + size],
                selectors,
            ));
            position += size;
        }
        ensure!(
            (position - start)
                .div_ceil(5)
                .checked_mul(5)
                .unwrap()
                .next_multiple_of(4)
                == next - start,
            "Unknown actor program alignment"
        );
    }
    let file = format!("behavior-{id}.json");
    out.files.insert(file.clone(), serde_json::to_vec(&rows)?);
    Ok(Some(
        json!({"kind":"behavior","native":id,"file":file,"count":rows.len(),"programs":bindings.len()}),
    ))
}

/// The sequences that a scene starts with (music_start_level, 150000B0), with
/// their volumes and a bit for each channel that is off.
fn scene_music(header: &[u8]) -> Vec<[usize; 3]> {
    const FIRST_ONLY: u8 = 4;
    // These start only when a saved game opens in the scene.
    const AFTER_LOADING: [u8; 2] = [1, 3];
    let Some(music) = header.get(0x2c..0x39) else {
        return vec![];
    };
    let count = match music[12] {
        FIRST_ONLY => 1,
        mode if AFTER_LOADING.contains(&mode) => 0,
        _ => 2,
    };
    (music.chunks_exact(6).take(count))
        .map(|tune| [word(tune, 0), word(tune, 2), word(tune, 4)])
        .filter(|tune| tune[0] > 0)
        .collect()
}

/// How a scene draws its sky, which pictures it takes for that, and its color
/// (sky_init_level, 15000AD0).
fn scene_sky(header: &[u8]) -> Option<[u8; 5]> {
    let &[red, green, blue, mode, selection] = header.get(5..10)? else {
        return None;
    };
    Some([mode, selection, red, green, blue])
}

/// The events that have to be complete before an event starts, and those that
/// completing it completes as well.
fn event_links(data: &[u8], id: usize) -> [Vec<usize>; 2] {
    let list = |field: usize| {
        let start = u32be(data, EVENTS - DATA + id * 20 + field) - DATA;
        (data[start..].chunks_exact(2))
            .map(|event| word(event, 0))
            .take_while(|&event| event != 0xffff)
            .collect()
    };
    [list(12), list(16)]
}

pub(super) fn decode(
    rom: &[u8],
    data: &[u8],
    out: &mut Studio,
    issues: &mut Vec<String>,
) -> Result<Vec<Value>> {
    let mut logic = vec![];
    let mut scenes = BTreeMap::<usize, Vec<usize>>::new();
    for scene in 0..69 {
        let event_list = asset(rom, 0x15, scene)?;
        let mut music = vec![];
        let mut sky = None;
        if !event_list.is_empty() {
            music = scene_music(segment(&event_list, 0));
            sky = scene_sky(segment(&event_list, 0));
            let ids = segment(&event_list, 1);
            ensure!(
                ids.len() == usize::from(segment(&event_list, 0)[18]) * 2,
                "Invalid event list"
            );
            for pair in ids.chunks_exact(2) {
                scenes.entry(word(pair, 0)).or_default().push(scene)
            }
        }
        let scripts = asset(rom, 6, scene)?;
        if scripts.is_empty() {
            continue;
        }
        for slot in 0..u32be(&scripts, 0) / 8 {
            let stream = segment(&scripts, slot);
            if stream.is_empty() {
                continue;
            }
            match inflate(stream).and_then(|data| cutscenes::record(&data, scene, slot, out)) {
                Ok(mut script) => {
                    script["music"] = json!(music);
                    script["sky"] = json!(sky);
                    logic.push(script)
                }
                Err(error) => issues.push(format!("Scene {scene} script {slot}: {error}")),
            }
        }
    }
    for id in 0..204 {
        let program = asset(rom, 0x14, id)?;
        if program.is_empty() {
            continue;
        }
        match event_program(&program, id, out) {
            Ok(mut row) => {
                row["scenes"] = json!(scenes.remove(&id).unwrap_or_default());
                [row["needs"], row["completes"]] = event_links(data, id).map(|ids| json!(ids));
                logic.push(row)
            }
            Err(error) => issues.push(format!("Program {id}: {error}")),
        }
    }
    for table in 0..187 {
        match behavior(&asset(rom, 15, table)?, table, out) {
            Ok(Some(row)) => logic.push(row),
            Ok(None) => {}
            Err(error) => issues.push(format!("Actor table {table}: {error}")),
        }
    }
    Ok(logic)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scene_starts_the_music_its_mode_allows() {
        let mut header = vec![0; 0x4c];
        for (at, value) in [(0x2c, 6), (0x2e, 18000), (0x30, 7), (0x32, 9), (0x34, 500)] {
            header[at..at + 2].copy_from_slice(&u16::to_be_bytes(value));
        }
        assert_eq!(scene_music(&header), [[6, 18000, 7], [9, 500, 0]]);
        for (mode, count) in [(4, 1), (1, 0), (3, 0), (2, 2)] {
            header[0x38] = mode;
            assert_eq!(scene_music(&header).len(), count);
        }
        header[0x2c..0x2e].fill(0);
        assert_eq!(scene_music(&header), [[9, 500, 0]]);
        assert!(scene_music(&header[..0x30]).is_empty());
    }

    #[test]
    fn a_scene_has_a_sky() {
        let header = [0, 0, 0, 0, 255, 200, 217, 230, 4, 1];
        assert_eq!(scene_sky(&header), Some([4, 1, 200, 217, 230]));
        assert_eq!(scene_sky(&header[..9]), None);
    }

    #[test]
    fn a_script_call_can_name_another_scene() {
        // The last argument is pushed first.
        let requests = |calls: &[&[i32]]| {
            let mut rows: Commands = vec![(32, 27, false, vec![(4, 0)])];
            for args in calls {
                for &value in args.iter().rev() {
                    rows.push((32 + rows.len() * 2, 24, false, vec![(4, value)]));
                }
                rows.push((32 + rows.len() * 2, 25, false, vec![(6, 6)]));
            }
            rows.push((32 + rows.len() * 2, 28, false, vec![]));
            script_requests(&rows, &[32])
                .into_iter()
                .map(|(_, slot, scene)| (slot, scene))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            requests(&[
                &[0x1003, 1],
                &[0x1004, 2, 7],
                // An actor to play it for, not a scene.
                &[0x1005, 1, 0x2001],
                &[0x1006, 3, 1, 2, 9],
                &[0x1007, 5],
                &[0x1008, 1, 1, 2, 3, 4],
            ]),
            [
                (3, None),
                (4, Some(7)),
                (5, None),
                (6, Some(9)),
                (7, Some(SHARED_CUTSCENES)),
                (8, None),
            ]
        );
        // Another command, class or count of arguments says nothing.
        assert!(requests(&[&[0x1003, 6], &[0x3003, 1], &[0x1003, 1, 2, 3]]).is_empty());
    }

    #[test]
    fn an_event_lists_what_it_needs_and_completes() {
        let mut data = vec![0; EVENTS - DATA + 60];
        for (field, at, events) in [(12, 0x20, [1, 9]), (16, 0x30, [4, 0xffff])] {
            let start = EVENTS - DATA + 40 + field;
            data[start..start + 4].copy_from_slice(&((DATA + at) as u32).to_be_bytes());
            for (i, event) in events.into_iter().chain([0xffff]).enumerate() {
                data[at + i * 2..at + i * 2 + 2].copy_from_slice(&u16::to_be_bytes(event));
            }
        }
        assert_eq!(event_links(&data, 2), [vec![1, 9], vec![4]]);
    }
}
