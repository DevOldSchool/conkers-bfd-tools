use super::*;
pub type Point = [f64; 3];
// Preserve the exact binary32 values expanded by the old glTF reader.
pub fn float(x: f64) -> f64 {
    x as f32 as f64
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
    rows.sort_by_key(|r| r[1]);
    let mut out = rows
        .iter()
        .map(|r| Joint {
            parent: r[0] as i8,
            channel: r[2] as usize,
            local: std::array::from_fn(|k| f32::from_bits(u32be(r, 4 + k * 4) as u32) as f64),
            global: [0.; 3],
        })
        .collect::<Vec<_>>();
    fn pivot(j: &[Joint], i: usize) -> Point {
        let p = &j[i];
        if p.parent < 0 {
            return p.local;
        }
        let parent = pivot(j, p.parent as usize);
        std::array::from_fn(|k| p.local[k] + parent[k])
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
    let [(x, a), (y, b), (z, c)] =
        angles.map(|v| ((v as i16 as f64) * (std::f64::consts::PI / 65536.)).sin_cos());
    let q = [
        x * b * c - a * y * z,
        a * y * c + x * b * z,
        a * b * z - x * y * c,
        a * b * c + x * y * z,
    ];
    let length = q.iter().map(|v| v * v).sum::<f64>().sqrt();
    q.map(|v| v / length)
}
#[derive(Default)]
struct Channel {
    rot: Vec<[f64; 4]>,
    scale: Vec<Point>,
    delta: Vec<Point>,
}
pub fn clip(data: &[u8], c: &Clip, joints: &[Joint], dir: &Output, name: &str) -> Result<()> {
    let mut d = segment(data, c.pair * 2).to_vec();
    d.extend([0; 15]);
    let stream = segment(data, c.pair * 2 + 1);
    let n = d[1] as usize - 1;
    let mut offset = 10 + 2 * (d[7] & 96).count_ones() as usize;
    let mut mask = vec![false; n];
    if d[7] & 128 != 0 {
        for i in 0..n {
            mask[i] = d[offset + i / 8] & (128 >> (i % 8)) != 0
        }
        offset += 2 * n.div_ceil(16)
    }
    let channels = (0..n)
        .map(|_| {
            std::array::from_fn::<_, 3, _>(|_| {
                let angle = word(&d, offset);
                offset += 2;
                let scale = if angle & 16 != 0 {
                    offset += 2;
                    Some(word(&d, offset - 2))
                } else {
                    None
                };
                (angle, scale)
            })
        })
        .collect::<Vec<_>>();
    let mut tracks: Vec<Channel> = (0..n).map(|_| Channel::default()).collect();
    let mut roots = vec![];
    for frame in stream.chunks_exact(d[5] as usize).take(c.frames) {
        let mut bit = 0;
        for (i, present) in mask.iter().enumerate() {
            if *present {
                tracks[i].delta.push(point(frame, bit / 8));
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
        let widths = [d[6] >> 4, d[6], d[7]];
        roots.push(std::array::from_fn::<_, 3, _>(|k| {
            d[k * 2] as i8 as f64 * 4. + read(widths[k] as usize) as f64 / 1024.
        }));
        for (track, axes) in tracks.iter_mut().zip(&channels) {
            let mut scales = [1.; 3];
            let mut scaled = false;
            let angles = std::array::from_fn(|k| {
                let (angle, scale) = axes[k];
                let a = (angle & 0xffe0) + read(angle);
                if let Some(s) = scale {
                    scaled = true;
                    let v = ((s & 0xfff0) + read(s)) & 65535;
                    if v != 0 {
                        scales[k] = v as f64 / 16384.
                    }
                }
                a
            });
            if scaled {
                track.scale.push(scales)
            }
            let mut q = rotation(angles);
            if let Some(prev) = track.rot.last() {
                if prev.iter().zip(q).map(|(x, y)| x * y).sum::<f64>() < 0. {
                    q = q.map(|x| -x)
                }
            }
            track.rot.push(q);
        }
    }
    ensure!(roots.len() == c.frames, "Incomplete clip");
    let times = (0..c.frames)
        .map(|i| {
            let mut tick = i * c.step;
            if i + 1 == c.frames {
                if let Some(d) = c.duration {
                    tick = tick.min(d - 1)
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
    for (i, j) in joints.iter().enumerate() {
        let t = &tracks[j.channel];
        result.push((
            i,
            "rotation",
            &times,
            Values::Rotation(t.rot.iter().map(|q| q.map(float)).collect()),
        ));
        if !t.scale.is_empty() {
            result.push((i, "scale", &times, Values::Scale(&t.scale)))
        }
        if !t.delta.is_empty() || (j.parent < 0 && roots.iter().any(|r| *r != [0.; 3])) {
            let values = roots
                .iter()
                .enumerate()
                .map(|(f, r)| {
                    std::array::from_fn(|k| {
                        float(
                            j.local[k]
                                + t.delta.get(f).map_or(0., |d| d[k] / 16.)
                                + if j.parent < 0 { r[k] } else { 0. },
                        )
                    })
                })
                .collect();
            result.push((i, "translation", &times, Values::Translation(values)))
        }
    }
    dir.json(name, result)
}
