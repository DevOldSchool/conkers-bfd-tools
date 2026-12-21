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
    for (_, op, _, args) in rows {
        for &(mode, dest) in args {
            if mode == 3 {
                targets.insert(dest as usize);
                if *op == 25 {
                    pending.push_back((dest as usize, 0));
                }
            }
        }
    }
    let mut counts = vec![None; rows.len()];
    while let Some((at, count)) = pending.pop_front() {
        let Ok(i) = rows.binary_search_by_key(&at, |r| r.0) else {
            continue;
        };
        let count = match counts[i] {
            None => count,
            Some(old) if old == count || old == usize::MAX => continue,
            _ => usize::MAX,
        };
        counts[i] = Some(count);
        let (_, op, _, args) = &rows[i];
        let after = match op {
            24 => count.saturating_add(1),
            25 => 0,
            _ => count,
        };
        if matches!(op, 15..=17) {
            if let Some(&(3, dest)) = args.last() {
                pending.push_back((dest as usize, after));
            }
        }
        if !matches!(op, 15 | 26 | 28) && i + 1 < rows.len() {
            pending.push_back((rows[i + 1].0, after));
        }
    }
    let mut requests = vec![];
    for i in 2..rows.len() {
        let (at, op, _, args) = &rows[i];
        if *op != 25
            || args.as_slice() != [(6, 6)]
            || counts[i] != Some(2)
            || targets.contains(at)
            || targets.contains(&rows[i - 1].0)
            || rows[i - 2].1 != 24
            || rows[i - 2].3.as_slice() != [(4, 1)]
            || rows[i - 1].1 != 24
        {
            continue;
        }
        if let [(4, selector @ 0x1000..=0x1fff)] = rows[i - 1].3.as_slice() {
            requests.push((*at, (*selector as usize) & 0xfff));
        }
    }
    requests
}

fn event_program(b: &[u8], id: usize, out: &mut Studio) -> Result<Value> {
    let end = match word(b, 8) {
        0 => b.len(),
        n => n,
    };
    ensure!(
        word(b, 4) == b.len() && end <= b.len() && end >= 34,
        "Invalid program header"
    );
    let mut rows = Commands::new();
    let mut at = 32;
    let mut constants = BTreeMap::new();
    while at < end {
        let offset = at;
        let h = word(b, at);
        at += 2;
        let op = h & 63;
        ensure!((1..ARITY.len()).contains(&op), "Invalid operation");
        let mut wide = h & 64 != 0;
        let mut args = Vec::with_capacity(ARITY[op]);
        for i in 0..ARITY[op] {
            let mode = (h >> (13 - 3 * i)) & 7;
            ensure!(mode < 7, "Unknown operand mode");
            let n = if wide && matches!(mode, 3 | 4 | 6) {
                wide = false;
                at += 4;
                u32be(b, at - 4) as i32
            } else {
                at += 2;
                word(b, at - 2) as i16 as i32
            };
            if mode == 2 {
                let text = b
                    .get(end + n as usize..)
                    .ok_or_else(|| anyhow::anyhow!("Unknown constant"))?;
                let text = text.split(|v| *v == 0).next().unwrap();
                constants.insert(n, std::str::from_utf8(text)?);
            }
            args.push((mode, n));
        }
        ensure!(at <= end && !wide, "Truncated operation");
        rows.push((offset, op, h & 64 != 0, args));
    }
    for (_, _, _, args) in &rows {
        for (mode, target) in args {
            if *mode == 3 {
                ensure!(
                    rows.binary_search_by_key(&(*target as usize), |r| r.0)
                        .is_ok(),
                    "Invalid event target"
                )
            }
        }
    }
    let entries = [32, word(b, 14), word(b, 16), word(b, 18), word(b, 20)];
    let requests = script_requests(&rows, &entries);
    let file = format!("program-{id}.json");
    out.files.insert(
        file.clone(),
        serde_json::to_vec(&(rows.as_slice(), constants))?,
    );
    Ok(
        json!({"kind":"program","native":id,"file":file,"count":rows.len(),"flags":word(b,0),"entrypoints":entries,"scriptRequests":requests}),
    )
}

fn scene_script(b: &[u8], scene: usize, slot: usize, out: &mut Studio) -> Result<Value> {
    let head = segment(b, 0);
    let n = word(head, 0);
    let first = 1 + 2 * n + word(head, 2);
    let tracks = word(head, 4);
    let mut selectors = BTreeSet::new();
    let mut bindings = vec![];
    for i in 0..n {
        let r = segment(b, 1 + n + i);
        if word(r, 0) == 3 && !segment(b, 1 + i).is_empty() {
            selectors.insert(r[2]);
        }
        bindings.push((word(r, 0), r[2], r[3] as i8, word(r, 4) as i16));
    }
    let texts = (0..word(head, 6))
        .map(|i| {
            let bytes = segment(b, first + tracks + i);
            bytes
                .iter()
                .take_while(|&&v| v != 0)
                .map(|&v| char::from(v))
                .collect::<String>()
        })
        .collect::<Vec<_>>();
    let mut events = vec![];
    let mut rows = vec![];
    for track in 0..tracks {
        let data = segment(b, first + track);
        ensure!(data.len().is_multiple_of(8), "Partial command");
        // Header time and op 0 are absolute. A command's delay precedes
        // the next command, including page advances in speech tracks.
        let mut tick = 0;
        for (i, r) in data.chunks_exact(8).enumerate() {
            if i == 0 || (i >= 4 && r[0] == 0) {
                tick = word(r, 2) as i16 as i32;
            } else if i >= 4 {
                if matches!(r[0], 7 | 8 | 11) {
                    events.push(json!({"track":track,"position":i,"tick":tick,"op":r[0],"target":word(r,2),"action":r[4]}));
                }
                tick += i32::from(r[1]);
            }
            rows.push((
                track,
                i,
                r[0] as i8,
                r[1],
                word(r, 2) as i16,
                r[4] as i8,
                r[5] as i8,
                word(r, 6) as i16,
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

fn behavior(b: &[u8], id: usize, out: &mut Studio) -> Result<Option<Value>> {
    // As in the animation label generator, leave tables outside the reviewed
    // program grammar unsupported. Their timed motion events are independent.
    if matches!(id, 21 | 40 | 119) || b.is_empty() || u32be(b, 0) == 0 {
        return Ok(None);
    }
    let end = u32be(b, 0);
    let mut bindings = BTreeMap::<usize, Vec<u8>>::new();
    for row in b[end..].chunks_exact(8) {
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
        let next = bindings.range(start + 1..).next().map_or(end, |(&k, _)| k);
        let mut at = *start;
        let last = b[at..next]
            .iter()
            .rposition(|n| *n != 0)
            .map_or(at, |i| at + i + 1);
        while at < last {
            let op = b[at];
            let size = if op >= 247 { 1 } else { 5 };
            ensure!(at + size <= next, "Truncated AI command");
            rows.push((at, op, &b[at + 1..at + size], selectors));
            at += size;
        }
        ensure!(
            (at - start)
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
        let b = asset(rom, 0x15, scene)?;
        if !b.is_empty() {
            let ids = segment(&b, 1);
            ensure!(
                ids.len() == usize::from(segment(&b, 0)[18]) * 2,
                "Invalid event list"
            );
            for pair in ids.chunks_exact(2) {
                scenes.entry(word(pair, 0)).or_default().push(scene)
            }
        }
        let b = asset(rom, 6, scene)?;
        if b.is_empty() {
            continue;
        }
        for slot in 0..u32be(&b, 0) / 8 {
            let stream = segment(&b, slot);
            if stream.is_empty() {
                continue;
            }
            match inflate(stream).and_then(|data| scene_script(&data, scene, slot, out)) {
                Ok(v) => logic.push(v),
                Err(e) => issues.push(format!("Scene {scene} script {slot}: {e}")),
            }
        }
    }
    for i in 0..204 {
        let b = asset(rom, 0x14, i)?;
        if b.is_empty() {
            continue;
        }
        match event_program(&b, i, out) {
            Ok(mut row) => {
                row["scenes"] = json!(scenes.remove(&i).unwrap_or_default());
                logic.push(row)
            }
            Err(e) => issues.push(format!("Program {i}: {e}")),
        }
    }
    for i in 0..187 {
        match behavior(&asset(rom, 15, i)?, i, out) {
            Ok(Some(row)) => logic.push(row),
            Ok(None) => {}
            Err(e) => issues.push(format!("Actor table {i}: {e}")),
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
        let p = u32be(data, header);
        let mut parts = vec![];
        for i in 0..usize::from(data[header + 4]) {
            let at = p
                .checked_sub(DATA)
                .ok_or_else(|| anyhow::anyhow!("Invalid attachment table"))?
                + i * 16;
            let b = &data[at..at + 16];
            ensure!(b[3] <= 2, "Unknown attachment kind");
            parts.push([b[3], b[0], b[2]]);
        }
        actions.insert(id, parts);
    }
    Ok(json!(actions))
}
