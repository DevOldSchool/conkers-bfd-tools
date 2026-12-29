// Unrelocated US event VM, scene script and actor control records. These are
// distinct instruction sets. Keep source offsets and selectors even where the
// meaning of a particular call is unknown. Nothing here executes game code.
use super::*;
use serde_json::{json, Value};
const ARITY: [usize; 31] = [
    0, 3, 3, 3, 3, 3, 2, 2, 2, 3, 3, 3, 3, 3, 2, 1, 2, 2, 3, 3, 3, 3, 3, 3, 1, 1, 1, 1, 0, 3, 3,
];
const DATA: usize = 0x80082b20;
type Commands = Vec<(usize, usize, bool, Vec<(usize, i32)>)>;

// Native 6, class 1, operation 1 requests a script in the current scene
// (1509C440). Only accept two adjacent literal pushes, in reverse order,
// with no branch into the packet and an unambiguous pending argument count.
fn script_requests(rows: &Commands, entries: &[usize]) -> Vec<(usize, usize)> {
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
        if *operation != 25
            || args.as_slice() != [(6, 6)]
            || counts[i] != Some(2)
            || targets.contains(offset)
            || targets.contains(&rows[i - 1].0)
            || rows[i - 2].1 != 24
            || rows[i - 2].3.as_slice() != [(4, 1)]
            || rows[i - 1].1 != 24
        {
            continue;
        }
        if let [(4, selector @ 0x1000..=0x1fff)] = rows[i - 1].3.as_slice() {
            requests.push((*offset, (*selector as usize) & 0xfff));
        }
    }
    requests
}

// The script loader computes the same sum in the game before it applies an edit.
fn program_sum(bytes: &[u8]) -> u32 {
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
        json!({"kind":"program","native":id,"file":file,"count":rows.len(),"flags":word(bytes,0),"stateBytes":word(bytes,6),"sum":program_sum(bytes),"entrypoints":entries,"scriptRequests":requests}),
    )
}

fn scene_script(script: &[u8], scene: usize, slot: usize, out: &mut Studio) -> Result<Value> {
    let head = segment(script, 0);
    let count = word(head, 0);
    let first = 1 + 2 * count + word(head, 2);
    let tracks = word(head, 4);
    let mut selectors = BTreeSet::new();
    let mut bindings = vec![];
    for index in 0..count {
        let binding = segment(script, 1 + count + index);
        if word(binding, 0) == 3 && !segment(script, 1 + index).is_empty() {
            selectors.insert(binding[2]);
        }
        bindings.push((
            word(binding, 0),
            binding[2],
            binding[3] as i8,
            word(binding, 4) as i16,
        ));
    }
    let texts = (0..word(head, 6))
        .map(|index| {
            let bytes = segment(script, first + tracks + index);
            bytes
                .iter()
                .take_while(|&&byte| byte != 0)
                .map(|&byte| char::from(byte))
                .collect::<String>()
        })
        .collect::<Vec<_>>();
    let mut events = vec![];
    let mut rows = vec![];
    for track in 0..tracks {
        let data = segment(script, first + track);
        ensure!(data.len().is_multiple_of(8), "Partial command");
        // Header time and op 0 are absolute. A command's delay precedes
        // the next command, including page advances in speech tracks.
        let mut tick = 0;
        for (position, command) in data.chunks_exact(8).enumerate() {
            if position == 0 || (position >= 4 && command[0] == 0) {
                tick = word(command, 2) as i16 as i32;
            } else if position >= 4 {
                if matches!(command[0], 7 | 8 | 11) {
                    events.push(json!({"track":track,"position":position,"tick":tick,"op":command[0],"target":word(command,2),"action":command[4]}));
                }
                tick += i32::from(command[1]);
            }
            rows.push((
                track,
                position,
                command[0] as i8,
                command[1],
                word(command, 2) as i16,
                command[4] as i8,
                command[5] as i8,
                word(command, 6) as i16,
            ));
        }
    }
    let file = format!("script-{scene}-{slot}.json");
    out.files.insert(
        file.clone(),
        serde_json::to_vec(&(rows.as_slice(), bindings))?,
    );
    Ok(
        json!({"kind":"script","native":slot,"scene":scene,"file":file,"count":rows.len(),"tracks":tracks,"selectors":selectors,"textCount":texts.len(),"texts":texts,"eventsAudio":events}),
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

pub(super) fn decode(rom: &[u8], out: &mut Studio, issues: &mut Vec<String>) -> Result<Vec<Value>> {
    let mut logic = vec![];
    let mut scenes = BTreeMap::<usize, Vec<usize>>::new();
    for scene in 0..69 {
        let event_list = asset(rom, 0x15, scene)?;
        if !event_list.is_empty() {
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
            match inflate(stream).and_then(|data| scene_script(&data, scene, slot, out)) {
                Ok(script) => logic.push(script),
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

pub(super) fn attachments(data: &[u8], ids: &BTreeSet<usize>) -> Result<Value> {
    let mut actions = BTreeMap::new();
    for &id in ids {
        if id == 0 {
            continue;
        }
        let header = 0x80086cc4 - DATA + (id - 1) * 8;
        let pointer = u32be(data, header);
        let mut parts = vec![];
        for index in 0..usize::from(data[header + 4]) {
            let offset = pointer
                .checked_sub(DATA)
                .ok_or_else(|| anyhow::anyhow!("Invalid attachment table"))?
                + index * 16;
            let record = &data[offset..offset + 16];
            ensure!(record[3] <= 2, "Unknown attachment kind");
            parts.push([record[3], record[0], record[2]]);
        }
        actions.insert(id, parts);
    }
    Ok(json!(actions))
}
