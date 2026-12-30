// The models that a character wears or holds, such as gloves. The game adds
// them in sets, each part to a joint, and some play animations of their own.
use super::logic::DATA;
use super::*;
use serde_json::{json, Value};

const SETS: usize = 0x80086cc4;
/// The sets that the expressions of the player's model add (1507E9FC).
const OF_EXPRESSIONS: usize = 0x8009d910;
const EXPRESSION_SETS: usize = 5;
const PLAYER: usize = 0;
const BANK: usize = 9;
const ANIMATIONS: usize = 10;
const ANIMATED: u8 = 2;

pub(super) fn expression_sets(data: &[u8]) -> impl Iterator<Item = usize> + '_ {
    let start = OF_EXPRESSIONS - DATA;
    data[start..start + EXPRESSION_SETS]
        .iter()
        .map(|&set| set.into())
}
/// The set that an expression adds, or 0.
pub(super) fn expression_set(data: &[u8], model: usize, action: u8) -> u8 {
    match usize::from(action) {
        action @ 1..=EXPRESSION_SETS if model == PLAYER => data[OF_EXPRESSIONS - DATA + action - 1],
        _ => 0,
    }
}

/// Everything that can add a part, by the number of its set. Each part holds
/// its kind, model, updater, joint, the set and joint of another part that it
/// is on instead, and the animations it lasts for, if only for some.
pub(super) fn attachments(data: &[u8], ids: &BTreeSet<usize>) -> Result<Value> {
    let mut sets = BTreeMap::new();
    for &id in ids {
        if id == 0 {
            continue;
        }
        let parts = records(data, id)?
            .chunks_exact(16)
            .map(|record| {
                ensure!(record[3] <= ANIMATED, "Unknown attachment kind");
                let during: Vec<_> = record[8..14]
                    .chunks_exact(2)
                    .map(|animation| word(animation, 0))
                    .filter(|&animation| animation != 0)
                    .collect();
                Ok(json!([
                    record[3], record[0], record[2], record[1], record[14], record[15], during
                ]))
            })
            .collect::<Result<Vec<_>>>()?;
        sets.insert(id, parts);
    }
    Ok(json!(sets))
}

fn records(data: &[u8], id: usize) -> Result<&[u8]> {
    let header = SETS - DATA + (id - 1) * 8;
    u32be(data, header)
        .checked_sub(DATA)
        .and_then(|start| data.get(start..start + usize::from(data[header + 4]) * 16))
        .context("Invalid attachment table")
}

/// The length in frames of each animation that a model of these sets has.
pub(super) fn part_motions(
    rom: &[u8],
    data: &[u8],
    ids: &BTreeSet<usize>,
    out: &mut Studio,
) -> Result<BTreeMap<u8, Vec<Option<usize>>>> {
    let mut models = BTreeMap::new();
    for &id in ids.iter().filter(|&&id| id != 0) {
        for record in records(data, id)?.chunks_exact(16) {
            if record[3] == ANIMATED {
                let known = models.insert(record[0], record[6]);
                ensure!(
                    known.is_none_or(|animations| animations == record[6]),
                    "A part has two sets of animations"
                );
            }
        }
    }
    let mut motions = BTreeMap::new();
    for (model, animations) in models {
        let joints = rig(&asset(rom, BANK, model.into())?, 8);
        let data = asset(rom, ANIMATIONS, animations.into())?;
        let count = u32be(&data, 0) / 16;
        let mut lengths = vec![];
        for pair in 0..count {
            let Some(&channels) = segment(&data, pair * 2).get(1) else {
                lengths.push(None);
                continue;
            };
            // A few move only the first joints.
            let moved = joints.len().min(usize::from(channels).saturating_sub(1));
            let duration = animations::playback(&data, pair).duration;
            out.files.insert(
                format!("part-{model}-{pair}.json"),
                animations::in_place(&data, pair, duration, &joints[..moved])?,
            );
            lengths.push(Some(duration));
        }
        motions.insert(model, lengths);
    }
    Ok(motions)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_set_lists_what_its_parts_are_on() {
        let mut data = vec![0; OF_EXPRESSIONS - DATA + EXPRESSION_SETS];
        let (table, parts) = (SETS - DATA + 8, 0x40);
        data[table..table + 4].copy_from_slice(&((DATA + parts) as u32).to_be_bytes());
        data[table + 4] = 2;
        // Model, joint, updater, kind, two bytes, the set of animations, then
        // what it lasts for, and the set and joint of the part that it is on.
        data[parts..parts + 16]
            .copy_from_slice(&[132, 12, 6, 2, 0, 0, 1, 0, 0, 7, 1, 2, 0, 0, 0, 0]);
        data[parts + 16..parts + 32]
            .copy_from_slice(&[40, 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2]);
        assert_eq!(
            attachments(&data, &BTreeSet::from([0, 2])).unwrap(),
            json!({"2": [[2, 132, 6, 12, 0, 0, [7, 258]], [1, 40, 0, 3, 5, 2, []]]})
        );
        data[parts + 3] = 3;
        assert!(attachments(&data, &BTreeSet::from([2])).is_err());
        assert!(attachments(&data, &BTreeSet::from([1])).is_err());
    }

    #[test]
    fn only_the_player_gets_parts_from_an_expression() {
        let start = OF_EXPRESSIONS - DATA;
        let mut data = vec![0; start + EXPRESSION_SETS];
        data[start + 4] = 5;
        let set = |model, action| expression_set(&data, model, action);
        assert_eq!([set(0, 5), set(0, 0), set(0, 6), set(1, 5)], [5, 0, 0, 0]);
    }
}
