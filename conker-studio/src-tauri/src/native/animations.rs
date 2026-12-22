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
    for frame in stream
        .chunks_exact(descriptor[5] as usize)
        .take(clip.frames)
    {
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
            descriptor[axis * 2] as i8 as f64 * 4. + read(widths[axis] as usize) as f64 / 1024.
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
    dir.json(name, result)
}
