// The animations of the characters in cutscenes. A cutscene stretches each one to
// the time until the next, so it needs their lengths before any clip is read.
use super::*;
use serde_json::{json, Value};

/// A length of 255 stands for one of these longer ones (1505E130).
const LONG: usize = 255;
/// The cache leaves these pairs of archive 0 out, because they never move.
const STILL_PAIRS: [usize; 2] = [508, 761];

fn duration(character: usize, animation: usize, stored: usize) -> usize {
    match (character, animation) {
        _ if stored != LONG => stored,
        (146, 20..=23) => [533, 270, 264, 585][animation - 20],
        (183..=185, _) => 641,
        _ => stored,
    }
}

/// By character and animation.
pub(super) type Motions = BTreeMap<usize, BTreeMap<usize, Value>>;

const ATTACH: u64 = 105;
const DETACH: u64 = 106;

/// All that each character can play, so that a cutscene can pick another. Each
/// holds the pair, its length in frames, whether it repeats when told to
/// stop, its file if the model's own clips lack it, and when it adds or removes
/// a set of parts: the frame, the set and whether it adds it.
pub(super) fn motions(
    rom: &[u8],
    layouts: &[Layout],
    tables: &BTreeMap<usize, Vec<Value>>,
    characters: &BTreeSet<usize>,
    out: &mut Studio,
) -> Result<Motions> {
    let mut motions = Motions::new();
    for &character in characters {
        let Some(table) = tables.get(&routes::table(character)) else {
            continue;
        };
        let archive = routes::archive(character);
        let data = asset(rom, 2, archive)?;
        let joints = rig(&asset(rom, 1, character)?, 16);
        let cached: BTreeSet<_> = layouts
            .iter()
            .filter(|layout| (layout.bank, layout.entry, layout.segment) == (1, archive, 0))
            .flat_map(|layout| layout.clips.iter().map(|clip| clip.pair))
            .filter(|pair| archive != 0 || !STILL_PAIRS.contains(pair))
            .collect();
        let mut rows = BTreeMap::new();
        for (animation, row) in table.iter().enumerate() {
            let pair = row[0].as_u64().unwrap() as usize;
            // The game does not play one without a clip (1505E130).
            if !animations::has_clip(&data, pair) {
                continue;
            }
            let playback = animations::playback(&data, pair);
            let duration = duration(character, animation, playback.duration);
            let file = if playback.travels || !cached.contains(&pair) {
                let file = format!("clip-{character}-{pair}.json");
                if !out.files.contains_key(&file) {
                    let clip = animations::in_place(&data, pair, duration, &joints)?;
                    out.files.insert(file.clone(), clip);
                }
                Some(file)
            } else {
                None
            };
            let parts: Vec<_> = (row[1].as_array().into_iter().flatten())
                .filter(|event| matches!(event[1].as_u64(), Some(ATTACH | DETACH)))
                .map(|event| json!([event[0], event[2], event[1] == ATTACH]))
                .collect();
            rows.insert(
                animation,
                json!([pair, duration, playback.repeats, file, parts]),
            );
        }
        motions.insert(character, rows);
    }
    Ok(motions)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_lengths_that_do_not_fit_a_byte() {
        assert_eq!(duration(146, 21, 255), 270);
        assert_eq!(duration(146, 24, 255), 255);
        assert_eq!(duration(184, 3, 255), 641);
        assert_eq!(duration(184, 3, 40), 40);
        assert_eq!(duration(124, 37, 255), 255);
    }
}
