// The cutscenes a scene stores in bank 06. Each track has a path to move along,
// values that change over time and a list of events. What the reader finds is
// rebuilt and compared, so that no stored byte goes unnoticed.
use super::logic::script_sum;
use super::studio::real;
use super::*;
use serde_json::{json, Value};

const RECORD: usize = 8;
const CAMERA: usize = 1;
const ACTOR: u16 = 2;
const ANIMATION: i8 = 2;
const FIRST_ANIMATION: usize = 0;
/// Commands come after the four records that describe an event track.
const FIRST_COMMAND: usize = 4;
/// The length record of a script that leaves its length to the other tracks.
const NO_LENGTH: i16 = -9999;
/// The event that says how far in a cutscene starts.
const START: (i8, i16) = (5, 0x77);
/// The command that plays another script of the scene next (1502460C).
const NEXT: (i8, i16) = (5, 0x1e);
const SOUND: i8 = 6;
const LOOP: i8 = 10;
const ATTACH: i8 = 13;

/// X, Y, Z and whether the path runs straight from here (0 is a curve).
type Point = (i16, i16, i16, u16);
/// Kind, index, target and height. The kind says what the index counts.
type Binding = (u16, u8, i8, i16);
/// Time, channel, value and whether it changes evenly (0 is a curve).
type Key = (i16, u8, f32, u8);
/// Kind, delay before the next event, value and three arguments.
type Event = (i8, u8, i16, i8, i8, i16);

#[derive(Debug, PartialEq)]
struct Cutscene<'a> {
    paths: Vec<Vec<Point>>,
    bindings: Vec<Binding>,
    keys: Vec<Vec<Key>>,
    events: Vec<Vec<Event>>,
    texts: Vec<&'a [u8]>,
}

fn records<T>(bytes: &[u8], read: impl Fn(&[u8]) -> T) -> Result<Vec<T>> {
    ensure!(bytes.len().is_multiple_of(RECORD), "Partial record");
    Ok(bytes.chunks_exact(RECORD).map(read).collect())
}

fn read(script: &[u8]) -> Result<Cutscene<'_>> {
    let head = segment(script, 0);
    ensure!(head.len() == RECORD, "Unknown cutscene header");
    let (tracks, keys) = (word(head, 0), word(head, 2));
    let (events, texts) = (word(head, 4), word(head, 6));
    let segments =
        |first: usize, count: usize| (first..first + count).map(|index| segment(script, index));
    let first_key = 1 + 2 * tracks;
    let cutscene = Cutscene {
        paths: segments(1, tracks)
            .map(|bytes| {
                records(bytes, |point| {
                    (
                        word(point, 0) as i16,
                        word(point, 2) as i16,
                        word(point, 4) as i16,
                        word(point, 6) as u16,
                    )
                })
            })
            .collect::<Result<_>>()?,
        bindings: segments(1 + tracks, tracks)
            .map(|bytes| {
                ensure!(bytes.len() == RECORD, "Unknown track binding");
                Ok((
                    word(bytes, 0) as u16,
                    bytes[2],
                    bytes[3] as i8,
                    word(bytes, 4) as i16,
                ))
            })
            .collect::<Result<_>>()?,
        keys: segments(first_key, keys)
            .map(|bytes| {
                records(bytes, |key| {
                    (word(key, 6) as i16, key[5], real(key, 0), key[4])
                })
            })
            .collect::<Result<_>>()?,
        events: segments(first_key + keys, events)
            .map(|bytes| {
                records(bytes, |event| {
                    (
                        event[0] as i8,
                        event[1],
                        word(event, 2) as i16,
                        event[4] as i8,
                        event[5] as i8,
                        word(event, 6) as i16,
                    )
                })
            })
            .collect::<Result<_>>()?,
        texts: segments(first_key + keys + events, texts).collect(),
    };
    ensure!(cutscene.bytes() == script, "Failed cutscene round trip");
    Ok(cutscene)
}

impl Cutscene<'_> {
    fn bytes(&self) -> Vec<u8> {
        let mut segments = vec![[&self.paths.len(), &self.keys.len()]
            .into_iter()
            .chain([&self.events.len(), &self.texts.len()])
            .flat_map(|count| (*count as u16).to_be_bytes())
            .collect::<Vec<u8>>()];
        segments.extend(self.paths.iter().map(|path| {
            path.iter()
                .flat_map(|&(x, y, z, straight)| {
                    [x as u16, y as u16, z as u16, straight].map(u16::to_be_bytes)
                })
                .flatten()
                .collect()
        }));
        segments.extend(self.bindings.iter().map(|&(kind, index, target, height)| {
            let mut out = kind.to_be_bytes().to_vec();
            out.extend([index, target as u8]);
            out.extend(height.to_be_bytes());
            out.extend([0; 2]);
            out
        }));
        segments.extend(self.keys.iter().map(|keys| {
            keys.iter()
                .flat_map(|&(time, channel, value, even)| {
                    let mut out = value.to_be_bytes().to_vec();
                    out.extend([even, channel]);
                    out.extend(time.to_be_bytes());
                    out
                })
                .collect()
        }));
        segments.extend(self.events.iter().map(|events| {
            events
                .iter()
                .flat_map(|&(kind, delay, value, a, b, c)| {
                    let mut out = vec![kind as u8, delay];
                    out.extend(value.to_be_bytes());
                    out.extend([a as u8, b as u8]);
                    out.extend(c.to_be_bytes());
                    out
                })
                .collect()
        }));
        segments.extend(self.texts.iter().map(|text| text.to_vec()));

        let directory = segments.len() * 8;
        let mut out = vec![0; directory];
        for (index, segment) in segments.iter().enumerate() {
            out.resize(out.len().next_multiple_of(8), 0);
            let last = u32::from(index + 1 == segments.len()) << 31;
            let entry = [out.len() as u32, segment.len() as u32 | last];
            out[index * 8..][..8].copy_from_slice(&entry.map(u32::to_be_bytes).concat());
            out.extend(segment);
        }
        out.resize(out.len().next_multiple_of(8), 0);
        out
    }

    /// How long it runs in 1/60 s, as 1501CE54 works it out.
    fn length(&self) -> i16 {
        if let Some(first) = self.events.first() {
            if first.len() >= FIRST_COMMAND && first[2].2 != NO_LENGTH {
                return first[2].2;
            }
        }
        let moving = |track: &usize| self.paths.get(*track).is_some_and(|path| !path.is_empty());
        let of_events = (0..self.events.len())
            .filter(moving)
            .filter_map(|track| self.events[track].get(1).map(|event| event.2))
            .fold(0, i16::max);
        if of_events > 0 {
            return of_events;
        }
        (0..self.keys.len())
            .filter(moving)
            .filter_map(|track| self.keys[track].last().map(|key| key.0))
            .fold(0, i16::max)
    }

    /// Each command of a track with its time. A command's delay precedes the
    /// next one, including page advances in speech tracks.
    fn commands(&self, track: usize) -> Vec<(usize, i32, Event)> {
        let mut tick = self.events[track].first().map_or(0, |event| event.2.into());
        let mut commands = vec![];
        for (position, &event) in self.events[track].iter().enumerate().skip(FIRST_COMMAND) {
            if event.0 == 0 {
                tick = event.2.into();
                continue;
            }
            commands.push((position, tick, event));
            tick += i32::from(event.1);
        }
        commands
    }

    /// When it starts. Each track can say so and the last one counts.
    fn start(&self) -> i32 {
        (0..self.events.len())
            .filter_map(|track| {
                let mut commands = self.commands(track).into_iter();
                commands.find(|(_, _, event)| (event.0, event.2) == START)
            })
            .last()
            .map_or(0, |(_, tick, _)| tick)
    }

    /// Cameras the game places. It skips a track without a path or values.
    fn cameras(&self) -> usize {
        (0..self.bindings.len())
            .filter(|&track| {
                usize::from(self.bindings[track].0) == CAMERA
                    && !self.paths[track].is_empty()
                    && self.keys.get(track).is_some_and(|keys| !keys.is_empty())
            })
            .count()
    }
}

pub(super) fn record(script: &[u8], scene: usize, slot: usize, out: &mut Studio) -> Result<Value> {
    let cutscene = read(script)?;
    let selectors: BTreeSet<_> = (cutscene.bindings.iter())
        .zip(&cutscene.paths)
        .filter(|(binding, path)| binding.0 == 3 && !path.is_empty())
        .map(|(binding, _)| binding.1)
        .collect();
    let actors: BTreeSet<_> = (cutscene.bindings.iter())
        .zip(&cutscene.paths)
        .filter(|(binding, path)| binding.0 == ACTOR && binding.1 != 0 && !path.is_empty())
        .map(|(binding, _)| binding.1)
        .collect();
    let mut next = None;
    let texts: Vec<String> = (cutscene.texts.iter())
        .map(|bytes| {
            let text = bytes.iter().take_while(|&&byte| byte != 0);
            text.map(|&byte| char::from(byte)).collect()
        })
        .collect();
    // An actor the cutscene adds stands on its first animation until told.
    out.played.extend(
        (cutscene.bindings.iter())
            .filter(|binding| binding.0 == ACTOR)
            .map(|binding| (scene, binding.1, FIRST_ANIMATION)),
    );
    let mut audio = vec![];
    let mut rows = vec![];
    for (track, events) in cutscene.events.iter().enumerate() {
        for (position, &(kind, delay, value, a, b, c)) in events.iter().enumerate() {
            rows.push((track, position, kind, delay, value, a, b, c));
        }
        for (position, tick, event) in cutscene.commands(track) {
            let subject = cutscene.bindings.get(track);
            if let Some(&(ACTOR, id, ..)) = subject.filter(|_| event.0 == ANIMATION) {
                if let Ok(animation) = usize::try_from(event.2) {
                    out.played.insert((scene, id, animation));
                }
            }
            // The numbers of sets start at 1 and those of events at 0.
            if (event.0, event.3) == (ATTACH, 0) {
                out.worn.insert(event.2 as usize + 1);
            }
            if (event.0, event.2) == NEXT {
                next = Some(event.3 as u8);
            }
            if matches!(event.0, SOUND | 7 | 8 | 11) || (event.0, event.3) == (LOOP, 0) {
                audio.push(json!({"track":track,"position":position,"tick":tick,"op":event.0,"target":event.2 as u16,"action":event.3 as u8}));
            }
        }
    }
    let file = format!("script-{scene}-{slot}.json");
    out.files.insert(
        file.clone(),
        serde_json::to_vec(&(&rows, &cutscene.bindings, &cutscene.paths, &cutscene.keys))?,
    );
    Ok(
        json!({"kind":"script","native":slot,"scene":scene,"file":file,"sum":script_sum(script),"count":rows.len(),"tracks":cutscene.events.len(),"selectors":selectors,"actors":actors,"next":next,"textCount":texts.len(),"texts":texts,"eventsAudio":audio,"length":cutscene.length(),"start":cutscene.start(),"cameras":cutscene.cameras()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(kind: i8, delay: u8, value: i16) -> Event {
        (kind, delay, value, 0, 0, 0)
    }

    fn sample() -> Cutscene<'static> {
        Cutscene {
            paths: vec![vec![(-1, 2, 3, 0), (4, 5, -6, 65535)], vec![]],
            bindings: vec![(1, 0, -1, 40), (2, 7, 0, -3)],
            keys: vec![vec![(0, 7, 90.5, 0), (120, 7, -4.25, 163)], vec![]],
            events: vec![
                vec![
                    event(0, 0, 10),
                    event(0, 0, 200),
                    event(0, 0, NO_LENGTH),
                    event(0, 0, 0),
                    event(3, 30, 0),
                    event(5, 0, 0x77),
                    event(0, 0, 90),
                    event(11, 0, 5),
                ],
                vec![],
            ],
            texts: vec![b"Oh dear\0"],
        }
    }

    #[test]
    fn rebuilds_a_cutscene_and_refuses_unread_bytes() -> Result<()> {
        let mut bytes = sample().bytes();
        assert_eq!(read(&bytes)?, sample());
        // Two bytes after a binding are always zero.
        let binding = u32be(&bytes, 3 * 8);
        bytes[binding + 7] = 1;
        assert!(read(&bytes).is_err());
        Ok(())
    }

    #[test]
    fn times_commands_from_their_delays() {
        let commands = sample().commands(0);
        let times: Vec<_> = commands.iter().map(|(at, tick, _)| (*at, *tick)).collect();
        assert_eq!(times, [(4, 10), (5, 40), (7, 90)]);
        assert_eq!(sample().start(), 40);
    }

    #[test]
    fn finds_the_length_where_the_game_does() {
        let mut cutscene = sample();
        assert_eq!(cutscene.length(), 200);
        cutscene.events[0][2].2 = 640;
        assert_eq!(cutscene.length(), 640);
        cutscene.events[0].clear();
        assert_eq!(cutscene.length(), 120);
        assert_eq!(cutscene.cameras(), 1);
        cutscene.keys[0].clear();
        assert_eq!((cutscene.length(), cutscene.cameras()), (0, 0));
    }
}
