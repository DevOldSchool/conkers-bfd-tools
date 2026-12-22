use super::*;
use image::{
    codecs::png::{CompressionType, FilterType, PngEncoder},
    ImageEncoder,
};
#[derive(Deserialize, Serialize)]
pub struct Texture {
    pub name: String,
    id: usize,
    fmt: usize,
    size: usize,
    w: usize,
    h: usize,
    start: usize,
    palette: Option<usize>,
    loads: Vec<(usize, usize, usize, usize)>,
    opaque: bool,
}
pub fn png(dir: &Output, name: &str, w: usize, h: usize, rgba: &[u8]) -> Result<()> {
    let raw_size = rgba.len() + h + rgba.len() / 1000 + 256;
    let mut bytes = Vec::with_capacity(raw_size);
    // Compression only costs time while a session stays in memory. Output past
    // the budget goes to the temporary disk, where raw images from a large pack
    // take many gigabytes. The fast encoder needs row filters to shrink them.
    let (compression, filter) = match dir.ram {
        None => (CompressionType::Fast, FilterType::NoFilter),
        Some(ram) if ram.has_room(raw_size) => {
            (CompressionType::Uncompressed, FilterType::NoFilter)
        }
        Some(_) => (CompressionType::Fast, FilterType::Adaptive),
    };
    PngEncoder::new_with_quality(&mut bytes, compression, filter).write_image(
        rgba,
        w as u32,
        h as u32,
        image::ExtendedColorType::Rgba8,
    )?;
    dir.write(name, bytes)?;
    Ok(())
}
pub fn originals(rom: &[u8], images: &[Texture], dir: &Output) -> Result<Vec<Vec<String>>> {
    let game = &rom[271440..];
    let table = inflate(&game[u32be(game, 0)..])?;
    let mut at = 1718240;
    let ranges: Vec<_> = (0..7762)
        .map(|i| {
            let start = at;
            at += word(&table, 61952 + 2 * i);
            &rom[start..at]
        })
        .collect();
    images
        .par_iter()
        .map(|t| {
            let raw = inflate(ranges[t.id])?;
            let mut mem = [0; 2048];
            for &(id, dst, n, bits) in &t.loads {
                let src = inflate(ranges[id])?;
                if bits == 32 {
                    for (k, px) in src[..n].chunks_exact(4).enumerate() {
                        mem[dst + 2 * k..dst + 2 * k + 2].copy_from_slice(&px[..2])
                    }
                } else {
                    mem[dst..dst + n].copy_from_slice(&src[..n])
                }
            }
            let data = if t.loads.is_empty() {
                &raw[t.start..]
            } else {
                &mem[..]
            };
            t.decode(data, &raw, dir)
        })
        .collect()
}
pub(super) fn rgba(v: usize) -> [u8; 4] {
    let expand = |v: usize| ((v & 31) * 255 / 31) as u8;
    [
        expand(v >> 11),
        expand(v >> 6),
        expand(v >> 1),
        (v & 1) as u8 * 255,
    ]
}
pub(super) fn gray(i: u8, a: u8) -> [u8; 4] {
    [i, i, i, a]
}
impl Texture {
    fn decode(&self, data: &[u8], raw: &[u8], dir: &Output) -> Result<Vec<String>> {
        let (w, h) = (self.w, self.h);
        let stride = (w << self.size).div_ceil(16) * 8;
        let mut pixels = Vec::with_capacity(w * h);
        let mut indices = vec![];
        for y in 0..h {
            for x in 0..w {
                let i = y * stride
                    + (((x << self.size) / 2)
                        ^ if y % 2 == 0 {
                            0
                        } else if self.size == 3 {
                            8
                        } else {
                            4
                        });
                // Default CI8 tiles wrap in lower TMEM before the TLUT.
                let i = if self.fmt == 2 && self.name.starts_with("us-rom-default-") {
                    i & 2047
                } else {
                    i
                };
                let b = data[i];
                let n = if x % 2 == 0 { b >> 4 } else { b & 15 };
                let p = match (self.fmt, self.size) {
                    (2, _) => {
                        let index = if self.size == 0 { n } else { b };
                        indices.push(index);
                        rgba(word(raw, self.palette.unwrap() + index as usize * 2))
                    }
                    (0, 3) => data[i..i + 4].try_into().unwrap(),
                    (0, 2) => rgba(word(data, i)),
                    (3, 2) => gray(b, data[i + 1]),
                    (3, 1) => gray((b >> 4) * 17, (b & 15) * 17),
                    (3, 0) => gray(
                        [0, 36, 73, 109, 146, 182, 219, 255][(n >> 1) as usize],
                        (n & 1) * 255,
                    ),
                    (4, 0) => [n * 17; 4],
                    _ => [b; 4],
                };
                pixels.push(if self.opaque { gray(p[0], 255) } else { p });
            }
        }
        let out = pixels
            .chunks_exact(w)
            .rev()
            .flat_map(|r| r.iter().flatten().copied())
            .collect::<Vec<_>>();
        png(dir, &self.name, w, h, &out)?;
        if let Some(pal) = self.palette {
            let odd = self.size == 0 && w % 2 == 1;
            let bytes = if odd {
                let width = w / 2;
                let mut v = vec![];
                for y in 0..h {
                    let row = &data[y * stride..][..stride];
                    if y % 2 == 1 && width % 8 != 0 {
                        let n = width / 8 * 8;
                        v.extend_from_slice(&row[..n + (width % 8).saturating_sub(4)]);
                        v.extend_from_slice(&row[n + 4..n + 8]);
                        v.truncate((y + 1) * width)
                    } else {
                        v.extend_from_slice(&row[..width])
                    }
                }
                indices = v.iter().flat_map(|&x| [x >> 4, x & 15]).collect();
                v
            } else if self.size == 0 {
                indices.chunks_exact(2).map(|v| v[0] * 16 + v[1]).collect()
            } else {
                indices.clone()
            };
            let mut lut = vec![];
            for i in indices.into_iter().collect::<BTreeSet<_>>() {
                let a = pal + 2 * i as usize;
                lut.extend(raw[a..a + 2].repeat(4))
            }
            let mut keys = vec![];
            for fmt in [0, 2] {
                self.add(&mut keys, self.size, fmt, [&bytes, &[]], &lut, odd)
            }
            return Ok(keys);
        }
        Ok(self.keys(&pixels))
    }
    // RT64 v5 hashes only visible bytes, followed by used TLUT words and tile fields.
    fn add(
        &self,
        keys: &mut Vec<String>,
        size: usize,
        fmt: u8,
        [raw, second]: [&[u8]; 2],
        lut: &[u8],
        odd: bool,
    ) {
        if raw.len()
            > if second.is_empty() && lut.is_empty() {
                4096
            } else {
                2048
            }
        {
            return;
        }
        let stride = raw.len() / self.h;
        let mut bytes = Vec::with_capacity(raw.len() + second.len() + lut.len() + 12);
        for plane in [raw, second] {
            for (i, row) in plane.chunks(stride).enumerate() {
                if i % 2 == 0 || odd {
                    bytes.extend(row)
                } else {
                    for block in row.chunks(8) {
                        let (a, b) = block.split_at(block.len().min(4));
                        bytes.extend(b);
                        bytes.extend(a)
                    }
                }
            }
        }
        bytes.extend(lut);
        for x in [
            self.w,
            self.h,
            if lut.is_empty() { 0 } else { 32768 },
            0,
            stride.div_ceil(8),
        ] {
            bytes.extend((x as u16).to_le_bytes())
        }
        bytes.extend([size as u8, fmt]);
        keys.push(format!("{:016x}", xxhash_rust::xxh3::xxh3_64(&bytes)));
    }
    fn keys(&self, p: &[[u8; 4]]) -> Vec<String> {
        let mut out = vec![];
        let mut add = |size, fmt, bytes: Vec<u8>, second: Vec<u8>| {
            self.add(&mut out, size, fmt, [&bytes, &second], &[], false)
        };
        if p.iter().all(|v| matches!(v[3], 0 | 255)) {
            add(
                2,
                0,
                p.iter()
                    .flat_map(|&[r, g, b, a]| {
                        [
                            (r & 248) | (g >> 5),
                            ((g & 24) << 3) | ((b >> 3) << 1) | (a >> 7),
                        ]
                    })
                    .collect(),
                vec![],
            )
        }
        add(
            3,
            0,
            p.iter().flat_map(|v| [v[0], v[1]]).collect(),
            p.iter().flat_map(|v| [v[2], v[3]]).collect(),
        );
        if p.iter().all(|v| v[0] == v[1] && v[0] == v[2]) {
            add(2, 3, p.iter().flat_map(|v| [v[0], v[3]]).collect(), vec![]);
            add(
                1,
                3,
                p.iter().map(|v| (v[0] & 240) | (v[3] >> 4)).collect(),
                vec![],
            );
            let ia = |v: [u8; 4]| (v[0] >> 5) * 2 + (v[3] >> 7);
            if self.w.is_multiple_of(2) {
                add(
                    0,
                    3,
                    p.chunks_exact(2)
                        .map(|v| ia(v[0]) * 16 + ia(v[1]))
                        .collect(),
                    vec![],
                )
            }
            if p.iter().all(|v| v[0] == v[3]) {
                for f in [4, 0] {
                    add(1, f, p.iter().map(|v| v[0]).collect(), vec![])
                }
                add(
                    0,
                    4,
                    p.chunks_exact(2)
                        .map(|v| (v[0][0] & 240) | (v[1][0] >> 4))
                        .collect(),
                    vec![],
                )
            }
        }
        out
    }
}
