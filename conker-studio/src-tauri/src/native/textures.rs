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
pub fn png(dir: &Output, name: &str, width: usize, height: usize, rgba: &[u8]) -> Result<()> {
    let raw_size = rgba.len() + height + rgba.len() / 1000 + 256;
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
        width as u32,
        height as u32,
        image::ExtendedColorType::Rgba8,
    )?;
    dir.write(name, bytes)?;
    Ok(())
}
pub fn originals(rom: &[u8], images: &[Texture], dir: &Output) -> Result<Vec<Vec<String>>> {
    let game = &rom[271440..];
    let table = inflate(&game[u32be(game, 0)..])?;
    let mut end = 1718240;
    let ranges: Vec<_> = (0..7762)
        .map(|index| {
            let start = end;
            end += word(&table, 61952 + 2 * index);
            &rom[start..end]
        })
        .collect();
    images
        .par_iter()
        .map(|texture| {
            let raw = inflate(ranges[texture.id])?;
            let mut mem = [0; 2048];
            for &(id, destination, length, bits_per_pixel) in &texture.loads {
                let source = inflate(ranges[id])?;
                if bits_per_pixel == 32 {
                    for (index, pixel) in source[..length].chunks_exact(4).enumerate() {
                        mem[destination + 2 * index..destination + 2 * index + 2]
                            .copy_from_slice(&pixel[..2])
                    }
                } else {
                    mem[destination..destination + length].copy_from_slice(&source[..length])
                }
            }
            let data = if texture.loads.is_empty() {
                &raw[texture.start..]
            } else {
                &mem[..]
            };
            texture.decode(data, &raw, dir)
        })
        .collect()
}
pub(super) fn rgba(color: usize) -> [u8; 4] {
    let expand = |channel: usize| ((channel & 31) * 255 / 31) as u8;
    [
        expand(color >> 11),
        expand(color >> 6),
        expand(color >> 1),
        (color & 1) as u8 * 255,
    ]
}
pub(super) fn gray(intensity: u8, alpha: u8) -> [u8; 4] {
    [intensity, intensity, intensity, alpha]
}
impl Texture {
    /// The picture of another stream, read as this one is. None if the reader
    /// has none, such as for a stream with another layout.
    pub(super) fn variant(
        &self,
        id: usize,
        images: &[Self],
        pictures: &pictures::Pictures,
    ) -> Option<String> {
        if id == self.id {
            return Some(self.name.clone());
        }
        let format = match (self.fmt, self.size) {
            (0, 2) => "RGBA16",
            (0, 3) => "RGBA32",
            (2, 0) => "CI4",
            (2, 1) => "CI8",
            (3, 0) => "IA4",
            (3, 1) => "IA8",
            (3, 2) => "IA16",
            (4, 0) => "I4",
            (4, 1) => "I8",
            _ => return None,
        };
        let palette = self.palette.unwrap_or(0);
        let name = format!("flat-{id}-0.png");
        if pictures.reads(&name, format, [self.w, self.h, self.start, palette]) {
            return Some(name);
        }
        let layout = |image: &Self| {
            (
                (image.fmt, image.size, image.w, image.h),
                (image.start, image.palette),
            )
        };
        images
            .iter()
            .find(|image| image.id == id && image.loads.is_empty() && layout(image) == layout(self))
            .map(|image| image.name.clone())
    }
    fn decode(&self, data: &[u8], raw: &[u8], dir: &Output) -> Result<Vec<String>> {
        let (width, height) = (self.w, self.h);
        let stride = (width << self.size).div_ceil(16) * 8;
        let mut pixels = Vec::with_capacity(width * height);
        let mut indices = vec![];
        for y in 0..height {
            for x in 0..width {
                let offset = y * stride
                    + (((x << self.size) / 2)
                        ^ if y % 2 == 0 {
                            0
                        } else if self.size == 3 {
                            8
                        } else {
                            4
                        });
                // Default CI8 tiles wrap in lower TMEM before the TLUT.
                let offset = if self.fmt == 2 && self.name.starts_with("us-rom-default-") {
                    offset & 2047
                } else {
                    offset
                };
                let byte = data[offset];
                let nibble = if x % 2 == 0 { byte >> 4 } else { byte & 15 };
                let pixel = match (self.fmt, self.size) {
                    (2, _) => {
                        let index = if self.size == 0 { nibble } else { byte };
                        indices.push(index);
                        rgba(word(raw, self.palette.unwrap() + index as usize * 2))
                    }
                    (0, 3) => data[offset..offset + 4].try_into().unwrap(),
                    (0, 2) => rgba(word(data, offset)),
                    (3, 2) => gray(byte, data[offset + 1]),
                    (3, 1) => gray((byte >> 4) * 17, (byte & 15) * 17),
                    (3, 0) => gray(
                        [0, 36, 73, 109, 146, 182, 219, 255][(nibble >> 1) as usize],
                        (nibble & 1) * 255,
                    ),
                    (4, 0) => [nibble * 17; 4],
                    _ => [byte; 4],
                };
                pixels.push(if self.opaque {
                    gray(pixel[0], 255)
                } else {
                    pixel
                });
            }
        }
        let out = pixels
            .chunks_exact(width)
            .rev()
            .flat_map(|row| row.iter().flatten().copied())
            .collect::<Vec<_>>();
        png(dir, &self.name, width, height, &out)?;
        if let Some(palette) = self.palette {
            let odd = self.size == 0 && width % 2 == 1;
            let bytes = if odd {
                let row_bytes = width / 2;
                let mut packed = vec![];
                for y in 0..height {
                    let row = &data[y * stride..][..stride];
                    if y % 2 == 1 && row_bytes % 8 != 0 {
                        let aligned = row_bytes / 8 * 8;
                        packed
                            .extend_from_slice(&row[..aligned + (row_bytes % 8).saturating_sub(4)]);
                        packed.extend_from_slice(&row[aligned + 4..aligned + 8]);
                        packed.truncate((y + 1) * row_bytes)
                    } else {
                        packed.extend_from_slice(&row[..row_bytes])
                    }
                }
                indices = packed
                    .iter()
                    .flat_map(|&byte| [byte >> 4, byte & 15])
                    .collect();
                packed
            } else if self.size == 0 {
                indices
                    .chunks_exact(2)
                    .map(|pair| pair[0] * 16 + pair[1])
                    .collect()
            } else {
                indices.clone()
            };
            let mut lookup = vec![];
            for index in indices.into_iter().collect::<BTreeSet<_>>() {
                let offset = palette + 2 * index as usize;
                lookup.extend(raw[offset..offset + 2].repeat(4))
            }
            let mut keys = vec![];
            for fmt in [0, 2] {
                self.add(&mut keys, self.size, fmt, [&bytes, &[]], &lookup, odd)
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
            for (index, row) in plane.chunks(stride).enumerate() {
                if index % 2 == 0 || odd {
                    bytes.extend(row)
                } else {
                    for block in row.chunks(8) {
                        let (first, second) = block.split_at(block.len().min(4));
                        bytes.extend(second);
                        bytes.extend(first)
                    }
                }
            }
        }
        bytes.extend(lut);
        for field in [
            self.w,
            self.h,
            if lut.is_empty() { 0 } else { 32768 },
            0,
            stride.div_ceil(8),
        ] {
            bytes.extend((field as u16).to_le_bytes())
        }
        bytes.extend([size as u8, fmt]);
        keys.push(format!("{:016x}", xxhash_rust::xxh3::xxh3_64(&bytes)));
    }
    fn keys(&self, pixels: &[[u8; 4]]) -> Vec<String> {
        let mut out = vec![];
        let mut add = |size, fmt, bytes: Vec<u8>, second: Vec<u8>| {
            self.add(&mut out, size, fmt, [&bytes, &second], &[], false)
        };
        if pixels.iter().all(|pixel| matches!(pixel[3], 0 | 255)) {
            add(
                2,
                0,
                pixels
                    .iter()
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
            pixels
                .iter()
                .flat_map(|pixel| [pixel[0], pixel[1]])
                .collect(),
            pixels
                .iter()
                .flat_map(|pixel| [pixel[2], pixel[3]])
                .collect(),
        );
        if pixels
            .iter()
            .all(|pixel| pixel[0] == pixel[1] && pixel[0] == pixel[2])
        {
            add(
                2,
                3,
                pixels
                    .iter()
                    .flat_map(|pixel| [pixel[0], pixel[3]])
                    .collect(),
                vec![],
            );
            add(
                1,
                3,
                pixels
                    .iter()
                    .map(|pixel| (pixel[0] & 240) | (pixel[3] >> 4))
                    .collect(),
                vec![],
            );
            let pack_ia4 = |pixel: [u8; 4]| (pixel[0] >> 5) * 2 + (pixel[3] >> 7);
            if self.w.is_multiple_of(2) {
                add(
                    0,
                    3,
                    pixels
                        .chunks_exact(2)
                        .map(|pair| pack_ia4(pair[0]) * 16 + pack_ia4(pair[1]))
                        .collect(),
                    vec![],
                )
            }
            if pixels.iter().all(|pixel| pixel[0] == pixel[3]) {
                for format in [4, 0] {
                    add(
                        1,
                        format,
                        pixels.iter().map(|pixel| pixel[0]).collect(),
                        vec![],
                    )
                }
                add(
                    0,
                    4,
                    pixels
                        .chunks_exact(2)
                        .map(|pair| (pair[0][0] & 240) | (pair[1][0] >> 4))
                        .collect(),
                    vec![],
                )
            }
        }
        out
    }
}
