use super::*;
pub type Point = [f64; 3];
// Preserve the exact binary32 values expanded by the old glTF reader.
pub fn float(value: f64) -> f64 {
    value as f32 as f64
}
pub struct Joint {
    pub parent: i8,
    pub local: Point,
    pub global: Point,
    pub(super) channel: usize,
}
pub fn rig(data: &[u8], at: usize) -> Vec<Joint> {
    let start = u32be(data, at);
    let mut rows = data[start..start + u32be(data, at + 4)]
        .chunks_exact(16)
        .collect::<Vec<_>>();
    rows.sort_by_key(|row| row[1]);
    let mut out = rows
        .iter()
        .map(|row| Joint {
            parent: row[0] as i8,
            channel: row[2] as usize,
            local: std::array::from_fn(|axis| {
                f32::from_bits(u32be(row, 4 + axis * 4) as u32) as f64
            }),
            global: [0.; 3],
        })
        .collect::<Vec<_>>();
    fn pivot(joints: &[Joint], index: usize) -> Point {
        let joint = &joints[index];
        if joint.parent < 0 {
            return joint.local;
        }
        let parent = pivot(joints, joint.parent as usize);
        std::array::from_fn(|axis| joint.local[axis] + parent[axis])
    }
    for i in 0..out.len() {
        out[i].global = pivot(&out, i)
    }
    out
}
#[derive(Deserialize)]
pub struct Clip {
    pub(super) pair: usize,
    frames: usize,
    step: usize,
    duration: Option<usize>,
    pub name: String,
}
fn rotation(angles: [usize; 3]) -> [f64; 4] {
    let [(sin_x, cos_x), (sin_y, cos_y), (sin_z, cos_z)] =
        angles.map(|angle| ((angle as i16 as f64) * (std::f64::consts::PI / 65536.)).sin_cos());
    let quaternion = [
        sin_x * cos_y * cos_z - cos_x * sin_y * sin_z,
        cos_x * sin_y * cos_z + sin_x * cos_y * sin_z,
        cos_x * cos_y * sin_z - sin_x * sin_y * cos_z,
        cos_x * cos_y * cos_z + sin_x * sin_y * sin_z,
    ];
    let length = quaternion
        .iter()
        .map(|component| component * component)
        .sum::<f64>()
        .sqrt();
    quaternion.map(|component| component / length)
}
#[derive(Default)]
struct Channel {
    rot: Vec<[f64; 4]>,
    scale: Vec<Point>,
    delta: Vec<Point>,
}
pub fn clip(data: &[u8], clip: &Clip, joints: &[Joint], dir: &Output, name: &str) -> Result<()> {
    dir.write(name, tracks(data, clip, joints, true)?)
}
/// How a pair plays, from its descriptor (animation_start, 1505E130).
#[derive(Debug, PartialEq)]
pub(super) struct Playback {
    /// In animation frames, of which the game plays 30 a second.
    pub(super) duration: usize,
    /// It starts again at its last frame, even when told to stop there.
    pub(super) repeats: bool,
    /// Its root moves forward. The game reports that and draws it in place.
    pub(super) travels: bool,
}
/// Whether an archive has a pair, and something in it.
pub(super) fn has_clip(data: &[u8], pair: usize) -> bool {
    !data.is_empty() && pair * 16 < u32be(data, 0) && !segment(data, pair * 2).is_empty()
}
pub(super) fn playback(data: &[u8], pair: usize) -> Playback {
    let descriptor = segment(data, pair * 2);
    let flags = descriptor[7];
    Playback {
        duration: descriptor[3].into(),
        repeats: flags & 0x20 != 0 && descriptor.get(11).is_some_and(|&end| end != 0),
        travels: flags & 0x40 != 0 && flags & 15 != 0,
    }
}
/// A whole pair as the game draws it, for clips the model cache does not hold.
pub(super) fn in_place(
    data: &[u8],
    pair: usize,
    duration: usize,
    joints: &[Joint],
) -> Result<Vec<u8>> {
    let descriptor = segment(data, pair * 2);
    let step = usize::from(descriptor[8]) + 1;
    let whole = Clip {
        pair,
        frames: if descriptor[5] == 0 {
            1
        } else {
            duration.saturating_sub(1).div_ceil(step) + 1
        },
        step,
        duration: Some(duration),
        name: String::new(),
    };
    tracks(data, &whole, joints, false)
}
/// The first frame of a pair, as a clip that never moves.
pub(super) fn pose(data: &[u8], pair: usize, joints: &[Joint]) -> Result<Vec<u8>> {
    let first = Clip {
        pair,
        frames: 1,
        step: 1,
        duration: None,
        name: String::new(),
    };
    tracks(data, &first, joints, false)
}
/// `travel` keeps the distance a moving root covers, which models are viewed with.
fn tracks(data: &[u8], clip: &Clip, joints: &[Joint], travel: bool) -> Result<Vec<u8>> {
    let mut descriptor = segment(data, clip.pair * 2).to_vec();
    descriptor.extend([0; 15]);
    let stream = segment(data, clip.pair * 2 + 1);
    let channel_count = descriptor[1] as usize - 1;
    let mut offset = 10 + 2 * (descriptor[7] & 96).count_ones() as usize;
    let mut mask = vec![false; channel_count];
    if descriptor[7] & 128 != 0 {
        for index in 0..channel_count {
            mask[index] = descriptor[offset + index / 8] & (128 >> (index % 8)) != 0
        }
        offset += 2 * channel_count.div_ceil(16)
    }
    let channels = (0..channel_count)
        .map(|_| {
            std::array::from_fn::<_, 3, _>(|_| {
                let angle = word(&descriptor, offset);
                offset += 2;
                let scale = if angle & 16 != 0 {
                    offset += 2;
                    Some(word(&descriptor, offset - 2))
                } else {
                    None
                };
                (angle, scale)
            })
        })
        .collect::<Vec<_>>();
    let mut tracks: Vec<Channel> = (0..channel_count).map(|_| Channel::default()).collect();
    let mut roots = vec![];
    let still_root = !travel && descriptor[7] & 0x40 != 0 && descriptor[7] & 15 != 0;
    let stride = descriptor[5] as usize;
    // A still pose has no frames, because its descriptor holds all of it.
    let frames = if stride == 0 {
        vec![&stream[..0]]
    } else {
        stream.chunks_exact(stride).take(clip.frames).collect()
    };
    for frame in frames {
        let mut bit = 0;
        for (index, present) in mask.iter().enumerate() {
            if *present {
                tracks[index].delta.push(point(frame, bit / 8));
                bit += 48
            }
        }
        let mut read = |descriptor: usize| {
            let mut value = 0;
            for _ in 0..descriptor & 15 {
                value = value * 2 + ((frame[bit / 8] >> (7 - bit % 8)) & 1) as usize;
                bit += 1
            }
            value << 5
        };
        let widths = [descriptor[6] >> 4, descriptor[6], descriptor[7]];
        roots.push(std::array::from_fn::<_, 3, _>(|axis| {
            let moved =
                descriptor[axis * 2] as i8 as f64 * 4. + read(widths[axis] as usize) as f64 / 1024.;
            if axis == 2 && still_root {
                0.
            } else {
                moved
            }
        }));
        for (track, axes) in tracks.iter_mut().zip(&channels) {
            let mut scales = [1.; 3];
            let mut scaled = false;
            let angles = std::array::from_fn(|axis| {
                let (angle, scale) = axes[axis];
                let value = (angle & 0xffe0) + read(angle);
                if let Some(scale_word) = scale {
                    scaled = true;
                    let value = ((scale_word & 0xfff0) + read(scale_word)) & 65535;
                    if value != 0 {
                        scales[axis] = value as f64 / 16384.
                    }
                }
                value
            });
            if scaled {
                track.scale.push(scales)
            }
            let mut quaternion = rotation(angles);
            if let Some(previous) = track.rot.last() {
                if previous
                    .iter()
                    .zip(quaternion)
                    .map(|(left, right)| left * right)
                    .sum::<f64>()
                    < 0.
                {
                    quaternion = quaternion.map(|component| -component)
                }
            }
            track.rot.push(quaternion);
        }
    }
    ensure!(roots.len() == clip.frames, "Incomplete clip");
    let times = (0..clip.frames)
        .map(|frame| {
            let mut tick = frame * clip.step;
            if frame + 1 == clip.frames {
                if let Some(duration) = clip.duration {
                    tick = tick.min(duration - 1)
                }
            }
            float(tick as f64 / 30.)
        })
        .collect::<Vec<_>>();
    // Each track shares the clip clock. Format the identical time array once.
    let times = serde_json::value::to_raw_value(&times)?;
    let mut result = vec![];
    #[derive(Serialize)]
    #[serde(untagged)]
    enum Values<'a> {
        Rotation(Vec<[f64; 4]>),
        Scale(&'a [Point]),
        Translation(Vec<Point>),
    }
    for (index, joint) in joints.iter().enumerate() {
        let track = &tracks[joint.channel];
        result.push((
            index,
            "rotation",
            &times,
            Values::Rotation(
                track
                    .rot
                    .iter()
                    .map(|quaternion| quaternion.map(float))
                    .collect(),
            ),
        ));
        if !track.scale.is_empty() {
            result.push((index, "scale", &times, Values::Scale(&track.scale)))
        }
        if !track.delta.is_empty()
            || (joint.parent < 0 && roots.iter().any(|root| *root != [0.; 3]))
        {
            let values = roots
                .iter()
                .enumerate()
                .map(|(frame, root)| {
                    std::array::from_fn(|axis| {
                        float(
                            joint.local[axis]
                                + track.delta.get(frame).map_or(0., |delta| delta[axis] / 16.)
                                + if joint.parent < 0 { root[axis] } else { 0. },
                        )
                    })
                })
                .collect();
            result.push((index, "translation", &times, Values::Translation(values)))
        }
    }
    Ok(serde_json::to_vec(&result)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    /// One pair with a root and one joint, which turns about X.
    fn archive(descriptor: &[u8], stream: &[u8]) -> Vec<u8> {
        let mut data = vec![];
        for (start, size) in [
            (16, descriptor.len()),
            (16 + descriptor.len(), stream.len()),
        ] {
            data.extend((start as u32).to_be_bytes());
            data.extend((size as u32).to_be_bytes());
        }
        data.extend(descriptor);
        data.extend(stream);
        data
    }

    fn joint() -> Joint {
        Joint {
            parent: -1,
            local: [1., 2., 3.],
            global: [1., 2., 3.],
            channel: 0,
        }
    }

    #[test]
    fn reads_a_still_pose_from_its_descriptor() -> Result<()> {
        let still = [0, 2, 1, 11, 0, 0, 0, 0, 3, 0, 0x40, 0, 0, 0, 0, 0];
        let tracks: Value = serde_json::from_slice(&pose(&archive(&still, &[]), 0, &[joint()])?)?;
        let turn = (std::f64::consts::PI / 4.).sin() as f32;
        assert_eq!(tracks[0][1], "rotation");
        assert_eq!(tracks[0][3][0][0].as_f64().unwrap() as f32, turn);
        assert_eq!(
            tracks[1],
            json!([0, "translation", [0.0], [[1.0, 6.0, 3.0]]])
        );
        Ok(())
    }

    #[test]
    fn a_pose_is_the_first_stored_frame() -> Result<()> {
        // Eight bits for the turn about X in each of two frames.
        let moving = [0, 2, 0, 11, 0, 1, 0, 0, 3, 0, 0, 8, 0, 0, 0, 0];
        let read = |stream| -> Result<Value> {
            let bytes = pose(&archive(&moving, stream), 0, &[joint()])?;
            Ok(serde_json::from_slice(&bytes)?)
        };
        let first = read(&[128, 7])?;
        assert_eq!(first[0][3].as_array().unwrap().len(), 1);
        assert_eq!(first, read(&[128, 200])?);
        assert_ne!(first, read(&[7, 128])?);
        Ok(())
    }
}
