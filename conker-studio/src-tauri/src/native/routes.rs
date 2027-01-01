// US initial tables. func_15084D00 selects the bank 02 archive independently
// of func_1503D5F0's bank 0F routing groups (80087240 and 80084410).
use super::*;

fn sources(model: usize) -> Option<(usize, Option<usize>)> {
    Some(match model {
        1..=4
        | 59
        | 117
        | 130
        | 136
        | 144
        | 150
        | 152
        | 156
        | 157
        | 159
        | 160
        | 176..=178
        | 180 => (0, Some(0)),
        128 => (0, Some(model)),
        95 | 116 | 141 => (90, Some(90)),
        // The US route group repeats 116 and omits 122. Its own 0F entry is empty.
        122 => (90, None),
        61 => (58, Some(58)),
        154 | 155 => (80, Some(model)),
        56 => (16, Some(model)),
        165 => (83, Some(model)),
        173..=175 => (5, Some(5)),
        _ => return None,
    })
}

/// The bank 02 entry with a character's animations.
pub(super) fn archive(model: usize) -> usize {
    sources(model).map_or(model, |(archive, _)| archive)
}

/// The bank 0F table of a character's animations and behaviors.
pub(super) fn table(model: usize) -> usize {
    match model {
        24 | 30 => 21,
        _ => sources(model).and_then(|(_, table)| table).unwrap_or(model),
    }
}

// The v3 cache records the archive and physical slots, but the logical
// routes can belong to a different bank 0F table. Recover it from the
// same mapping the decoder used, without changing existing caches.
pub(crate) fn shared_table(id: &str, archive: u8) -> Option<usize> {
    let model = id.strip_prefix("01-")?.strip_suffix("-00")?.parse().ok()?;
    let (source, table) = sources(model)?;
    if source != usize::from(archive) {
        return None;
    }
    table
}

#[derive(Serialize)]
pub(super) struct Shared {
    archive: usize,
    slots: Vec<usize>,
    bind: Vec<Point>,
}

pub(super) fn resolve(
    rom: &[u8],
    model: usize,
    joints: &[Joint],
    layouts: &[Layout],
) -> Result<Option<(Shared, Vec<String>)>> {
    let Some((archive, table)) = sources(model) else {
        return Ok(None);
    };
    let source = rig(&asset(rom, 1, archive)?, 16);
    // Reuse fully decoded tracks only after checking the target's channel order.
    ensure!(
        source.len() == joints.len()
            && source
                .iter()
                .zip(joints)
                .all(
                    |(source_joint, target_joint)| (source_joint.parent, source_joint.channel)
                        == (target_joint.parent, target_joint.channel)
                ),
        "Incompatible rig {model}"
    );
    let clips = &layouts
        .iter()
        .find(|layout| layout.bank == 1 && layout.entry == archive && layout.segment == 0)
        .ok_or_else(|| anyhow::anyhow!("Missing animation archive {archive}"))?
        .clips;
    let mut slots = vec![];
    let mut names = vec![];
    if let Some(table) = table {
        let data = asset(rom, 15, table)?;
        let by_pair: HashMap<_, _> = clips
            .iter()
            .enumerate()
            .map(|(index, clip)| (clip.pair, index))
            .collect();
        let mut rows = data
            .get(16..)
            .unwrap_or_default()
            .chunks_exact(8)
            .enumerate();
        loop {
            let (logical, row) = rows
                .next()
                .ok_or_else(|| anyhow::anyhow!("Unterminated routes {table}"))?;
            let segment = word(row, 0);
            if segment == 999 {
                break;
            }
            ensure!(segment.is_multiple_of(2), "Odd route segment {segment}");
            let pair = segment / 2;
            // Both descriptors have zero frame stride. Keep subsequent IDs intact.
            if archive == 0 && matches!(pair, 508 | 761) {
                continue;
            }
            slots.push(
                *by_pair
                    .get(&pair)
                    .ok_or_else(|| anyhow::anyhow!("Missing pair {archive}/{pair}"))?,
            );
            names.push(format!(
                "bank02_entry_{archive:04}_pair_{pair:04}_anim_{logical:04}"
            ));
        }
    } else {
        ensure!(
            asset(rom, 15, model)?.is_empty(),
            "Unexpected route table {model}"
        );
        for (slot, clip) in clips.iter().enumerate() {
            slots.push(slot);
            names.push(format!(
                "bank02_entry_{archive:04}_pair_{:04}_preview",
                clip.pair
            ));
        }
    }
    Ok(Some((
        Shared {
            archive,
            slots,
            bind: source.iter().map(|joint| joint.local).collect(),
        },
        names,
    )))
}
