// Additional reviewed storage planes. Keep compressed flat streams in memory,
// and expand just the requested frame. These are not RT64 material identities.
use super::*;
use image::{
    codecs::png::{CompressionType, FilterType, PngEncoder},
    ImageEncoder,
};
use serde_json::{json, Value};
use std::sync::Arc;

type Group = (
    String,
    String,
    usize,
    usize,
    usize,
    usize,
    bool,
    bool,
    usize,
    Vec<usize>,
);

pub(super) struct Picture {
    data: Arc<[u8]>,
    format: String,
    width: usize,
    height: usize,
    offset: usize,
    palette: usize,
    swap: bool,
    bottom: bool,
    sprite: bool,
}
#[derive(Default)]
pub(super) struct Pictures(HashMap<String, Picture>);

impl Pictures {
    pub(super) fn index(&mut self, rom: &[u8], table: &[u8]) -> Result<Vec<Value>> {
        let (groups, sprites): (Vec<Group>, Vec<usize>) =
            serde_json::from_str(include_str!("pictures.json"))?;
        let mut end = 1718240;
        let ranges: Vec<_> = (0..7762)
            .map(|id| {
                let start = end;
                end += word(table, 61952 + id * 2);
                &rom[start..end]
            })
            .collect();
        let mut streams = HashMap::<usize, Arc<[u8]>>::new();
        let mut images = vec![];
        for (family, format, width, height, offset, palette, swap, bottom, level, ids) in groups {
            for id in ids {
                let image = format!("flat-{id}-{level}.png");
                let data = streams
                    .entry(id)
                    .or_insert_with(|| Arc::from(ranges[id]))
                    .clone();
                images.push(json!({"image":image,"native":id,"level":level,"family":family,"format":format,"w":width,"h":height,"bottom":bottom}));
                self.0.insert(
                    image,
                    Picture {
                        data,
                        format: format.clone(),
                        width,
                        height,
                        offset,
                        palette,
                        swap,
                        bottom,
                        sprite: false,
                    },
                );
            }
        }
        // Sprite bank 00 is uploaded by LoadBlock as RGBA16 + I4 for each
        // frame. The two render tiles do not have the same stride.
        for id in sprites {
            let descriptor = &table[78272 + 10 * id..];
            let frames = usize::from(descriptor[1]);
            let size = word(descriptor, 2);
            let width = usize::from(descriptor[8]);
            let height = size * 2 / (width * 5);
            let data: Arc<[u8]> = asset(rom, 0, id)?.into();
            ensure!(
                width * height * 5 == size * 2 && data.len() == frames * size,
                "Invalid sprite layout"
            );
            for frame in 0..frames {
                for format in ["RGBA16", "I4"] {
                    let image = format!("sprite-{id}-{frame}-{format}.png");
                    let picture =
                        Picture::sprite(data.clone(), width, height, frame * size, format);
                    images.push(json!({
                        "image": image, "native": id, "family": "sprite", "format": format,
                        "w": width, "h": height, "frames": frames, "frame": frame,
                        "bottom": picture.bottom
                    }));
                    self.0.insert(image, picture);
                }
            }
        }
        end = 266000;
        for code in 0x30..0x30 + 95 {
            let (width, height) = (rom[end] as usize, rom[end + 1] as usize);
            let next = end + u32be(rom, end + 4);
            let data: Vec<u8> = rom[end + 8..next]
                .iter()
                .flat_map(|&run| std::iter::repeat_n(run & 240, (1 + run % 16) as usize))
                .collect();
            ensure!(data.len() == width * height, "Invalid font RLE");
            let image = format!("glyph-{code}.png");
            images.push(json!({"image":image,"native":code,"family":"font","format":"RLE4","w":width,"h":height,"bearing":[rom[end + 2], rom[end + 3]]}));
            self.0.insert(
                image,
                Picture {
                    data: data.into(),
                    format: "RLE4".into(),
                    width,
                    height,
                    offset: 0,
                    palette: 0,
                    swap: false,
                    bottom: false,
                    sprite: false,
                },
            );
            end = next;
        }
        Ok(images)
    }

    /// Whether a picture has this format, width, height, start and palette.
    pub(super) fn reads(&self, key: &str, format: &str, layout: [usize; 4]) -> bool {
        self.0.get(key).is_some_and(|picture| {
            let Picture {
                width,
                height,
                offset,
                palette,
                ..
            } = *picture;
            picture.format == format && [width, height, offset, palette] == layout
        })
    }

    pub(super) fn png(&self, key: &str) -> Option<Result<Vec<u8>>> {
        self.0.get(key).map(Picture::png)
    }
}

impl Picture {
    fn sprite(data: Arc<[u8]>, width: usize, height: usize, offset: usize, format: &str) -> Self {
        // Bank 00 starts both planes at the bottom of the sprite. Use the
        // storage row for the TMEM swaps, even when reading top-down for PNG.
        Self {
            data,
            format: format.into(),
            width,
            height,
            offset,
            palette: 0,
            swap: true,
            bottom: true,
            sprite: true,
        }
    }

    fn png(&self) -> Result<Vec<u8>> {
        let (width, height) = (self.width, self.height);
        let expanded;
        let source = if self.sprite || self.format == "RLE4" {
            &self.data[self.offset..]
        } else {
            expanded = inflate(&self.data)?;
            &expanded[..]
        };
        let bits = match self.format.as_str() {
            "I4" | "IA4" | "CI4" => 4,
            "I8" | "IA8" | "CI8" | "RLE4" => 8,
            "RGBA16" | "IA16" => 16,
            "RGBA32" => 32,
            _ => anyhow::bail!("Unknown image format"),
        };
        let stride = width * bits / 8;
        let mut rgba = Vec::with_capacity(width * height * 4);
        for row in 0..height {
            let source_row = if self.bottom { height - 1 - row } else { row };
            for x in 0..width {
                let relative = source_row * stride + x * bits / 8;
                let index = if self.sprite {
                    let address = relative + if bits == 4 { width * height * 2 } else { 0 };
                    let dxt = 2048usize.div_ceil(width / 4);
                    let upload_odd = (address / 8 * dxt) >> 11;
                    address ^ (((upload_odd ^ source_row) & 1) * 4)
                } else {
                    let mask = if self.swap && source_row % 2 == 1 {
                        if bits == 32 {
                            8
                        } else {
                            4
                        }
                    } else {
                        0
                    };
                    self.offset + (relative ^ mask)
                };
                let byte = source[index];
                let value = if bits != 4 {
                    byte
                } else if x % 2 == 0 {
                    byte >> 4
                } else {
                    byte & 15
                };
                let pixel = match self.format.as_str() {
                    "CI4" | "CI8" => {
                        textures::rgba(word(source, self.palette + 2 * value as usize))
                    }
                    "RGBA16" => textures::rgba(word(source, index)),
                    "RGBA32" => source[index..index + 4].try_into().unwrap(),
                    "IA4" => textures::gray(
                        [0, 36, 73, 109, 146, 182, 219, 255][(value >> 1) as usize],
                        (value & 1) * 255,
                    ),
                    "IA8" => textures::gray((value >> 4) * 17, (value & 15) * 17),
                    "IA16" => textures::gray(value, source[index + 1]),
                    "I4" => [value * 17; 4],
                    "I8" => [value; 4],
                    "RLE4" => textures::gray(value, 255),
                    _ => unreachable!(),
                };
                rgba.extend(pixel);
            }
        }
        let mut bytes = vec![];
        PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, FilterType::NoFilter)
            .write_image(
                &rgba,
                width as u32,
                height as u32,
                image::ExtendedColorType::Rgba8,
            )?;
        Ok(bytes)
    }
}

#[test]
fn sprite_planes_are_upright_and_aligned() {
    // Second 16x2 frame: red bottom, blue top. The I4 top row has its
    // two 32-bit halves swapped in storage, unlike the RGBA16 plane.
    let mut data = vec![0; 80];
    data.extend([0xf8, 0x01].repeat(16));
    data.extend([0x00, 0x3f].repeat(16));
    data.extend([0x11; 8]);
    data.extend([0x33; 4]);
    data.extend([0x22; 4]);
    let data: Arc<[u8]> = data.into();
    let decode = |format| {
        let picture = Picture::sprite(data.clone(), 16, 2, 80, format);
        image::load_from_memory(&picture.png().unwrap())
            .unwrap()
            .into_rgba8()
    };
    let color = decode("RGBA16");
    let intensity = decode("I4");
    for x in 0..16 {
        assert_eq!(color[(x, 0)].0, [0, 0, 255, 255]);
        assert_eq!(color[(x, 1)].0, [255, 0, 0, 255]);
        assert_eq!(intensity[(x, 0)].0, [if x < 8 { 0x22 } else { 0x33 }; 4]);
        assert_eq!(intensity[(x, 1)].0, [0x11; 4]);
    }
}
