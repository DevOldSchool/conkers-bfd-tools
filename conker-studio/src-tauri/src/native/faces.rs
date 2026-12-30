// What the game changes in a face: a picture for each eye, shapes for a mouth
// and the joint of a jaw. Kept apart from the cached meshes, as culling is.
use super::studio::{xyz, Studio};
use super::*;
use serde_json::{json, Value};

/// The segments that hold the pictures of eye 1, eye 2 and two more
/// (150318A0). A display list loads each picture through one of them.
const SLOTS: [u8; 4] = [6, 7, 10, 11];
/// The bank 01 models with shapes, in the order of bank 13.
const SHAPED: [usize; 2] = [0, 58];
const SHAPES: usize = 0x13;
const DEFAULTS: usize = 0x11;
/// Bytes of a stored expression and of a row in a model's list of pictures.
const EXPRESSION: usize = 10;
const PICTURE: usize = 12;
const NO_JAW: u8 = 255;
/// Where the vertices of a bank 01 model start, and the bytes of each.
const VERTICES: usize = 56;
const VERTEX: usize = 16;

/// The size of a header field without the mark of the last one.
fn size(bytes: &[u8], offset: usize) -> usize {
    u32be(bytes, offset) & 0xfffffff
}

/// A mouth record of a speech stream (150AD6B0): the sample it applies at, the
/// expression, where 0 is the usual face and 1 holds the last, and its ticks.
pub(super) fn mouth(sample: usize, record: &[u8]) -> (usize, usize, usize) {
    const UNITS_PER_TICK: usize = 367;
    let units = record[4..8]
        .iter()
        .fold(0, |units, &byte| units << 7 | byte as usize & 127);
    let ticks = match units / UNITS_PER_TICK {
        0 => 20,
        ticks => ticks.min(20),
    };
    (sample, (record[3] as usize).saturating_sub(1), ticks)
}

/// The entries of an entry that is a table itself.
fn table(bytes: &[u8]) -> Vec<&[u8]> {
    let mut entries = vec![];
    loop {
        entries.push(segment(bytes, entries.len()));
        if u32be(bytes, entries.len() * 8 - 4) & 0x80000000 != 0 {
            return entries;
        }
    }
}

/// The vertices that shapes move, by their number in the model, and where each
/// shape puts them.
#[derive(Default)]
struct Shapes {
    vertices: Vec<usize>,
    places: Vec<Vec<[i16; 3]>>,
}
fn shapes(data: &[u8], group: &[u8]) -> Result<Shapes> {
    let starts = &data[u32be(data, 0)..];
    let mut shapes = Shapes::default();
    for (range, stored) in table(group).into_iter().enumerate() {
        let start = u32be(starts, range * 4);
        let places = table(stored)
            .into_iter()
            .map(|bytes| {
                Ok(inflate(bytes)?
                    .chunks_exact(6)
                    .map(|bytes| xyz(bytes, 0))
                    .collect())
            })
            .collect::<Result<Vec<Vec<_>>>>()?;
        // The first shape is the model's own, padded to a multiple of 16 bytes.
        let count = places[0]
            .iter()
            .enumerate()
            .take_while(|&(index, place)| *place == xyz(data, VERTICES + (start + index) * VERTEX))
            .count();
        ensure!(
            places[0].len() - count < 3 && places.iter().all(|place| place.len() >= count),
            "Mouth shapes do not fit their model"
        );
        shapes.vertices.extend(start..start + count);
        shapes.places.resize(places.len(), vec![]);
        for (all, place) in shapes.places.iter_mut().zip(places) {
            all.extend_from_slice(&place[..count]);
        }
    }
    Ok(shapes)
}

/// By the entry of bank 01.
pub(super) fn faces(
    rom: &[u8],
    tables: &[u8],
    layouts: &[Layout],
    images: &[Texture],
    out: &mut Studio,
) -> Result<BTreeMap<usize, Value>> {
    let bodies: Vec<_> = layouts
        .iter()
        .filter(|layout| (layout.bank, layout.segment) == (1, 0))
        .collect();
    let mut faces = BTreeMap::new();
    for (entry, face, shapes) in bodies
        .into_par_iter()
        .map(|layout| face(rom, tables, layout, images, &out.pictures))
        .collect::<Result<Vec<_>>>()?
    {
        if let Some(shapes) = shapes {
            out.files.insert(format!("shapes-{entry}.json"), shapes);
        }
        faces.insert(entry, face);
    }
    Ok(faces)
}

fn face(
    rom: &[u8],
    tables: &[u8],
    layout: &Layout,
    images: &[Texture],
    known: &pictures::Pictures,
) -> Result<(usize, Value, Option<Vec<u8>>)> {
    let entry = layout.entry;
    let data = asset(rom, 1, entry)?;
    let mut face = json!({});
    if size(&data, 52) != 0 && data[u32be(&data, 48)] != NO_JAW {
        face["jaw"] = json!(data[u32be(&data, 48)]);
    }
    let defaults = asset(rom, DEFAULTS, entry)?;
    let usual = &defaults[u32be(&defaults, 0)..];
    face["eyes"] = json!([usual[0x08], usual[0x0b]]);
    face["pictures"] = json!([usual[0x3b], usual[0x3c]]);
    let expressions = u32be(&defaults, 8);
    face["expressions"] = defaults[expressions..expressions + size(&defaults, 12)]
        .chunks_exact(EXPRESSION)
        .map(|row| {
            let worn = parts::expression_set(tables, entry, row[4]);
            json!([row[0], row[1], row[2], row[3], row[8], row[9], worn])
        })
        .collect();

    let shapes = SHAPED
        .iter()
        .position(|&shaped| shaped == entry)
        .map(|group| {
            const TABLE: usize = 11213136;
            let bank = &rom[TABLE + u32be(rom, TABLE + 8 * SHAPES)..];
            shapes(&data, segment(bank, group))
        })
        .transpose()?;
    let moved: HashMap<_, _> = shapes
        .iter()
        .flat_map(|shapes| shapes.vertices.iter().enumerate())
        .map(|(index, &vertex)| (VERTICES + vertex * VERTEX, index))
        .collect();
    let list = u32be(&data, 24);
    let pictures: Vec<_> = data[list..list + size(&data, 28)]
        .chunks_exact(PICTURE)
        .map(|row| u32be(row, 4))
        .collect();

    let mut corners = vec![];
    let mut segments = vec![];
    model_faces(rom, &data, layout, |triangle, mode| {
        corners.extend(triangle);
        segments.push(mode.picture);
    })?;
    let mut slots = BTreeMap::new();
    let mut parts = BTreeMap::new();
    let mut spans = layout.parts.iter().enumerate();
    let mut cursor = 0;
    for &(count, _) in &layout.runs {
        let run = &corners[cursor * 3..(cursor + count) * 3];
        // As numbered in the cached mesh. The parts of a run share them all.
        let shaped: Vec<_> = distinct(run, true)
            .0
            .into_iter()
            .enumerate()
            .filter_map(|(vertex, corner)| Some((vertex, *moved.get(&run[corner].0)?)))
            .collect();
        let end = cursor + count;
        while cursor < end {
            let (index, part) = spans.next().context("Model parts do not fit")?;
            if !shaped.is_empty() {
                parts.insert(index, shaped.clone());
            }
            let slot = SLOTS.iter().position(|&slot| slot == segments[cursor]);
            if let (Some(slot), Some(image)) = (slot, part.2) {
                let shown: BTreeMap<_, _> = pictures
                    .iter()
                    .enumerate()
                    .filter_map(|(index, &id)| {
                        Some((index, images[image].variant(id, images, known)?))
                    })
                    .collect();
                slots.insert(index, (slot, shown));
            }
            cursor += part.0;
        }
    }
    face["slots"] = json!(slots);
    let file = shapes
        .map(|Shapes { places, .. }| serde_json::to_vec(&json!({"parts": parts, "shapes": places})))
        .transpose()?;
    if file.is_some() {
        face["shapes"] = json!(format!("shapes-{entry}.json"));
    }
    Ok((entry, face, file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_mouth_records() {
        let record = |action, units: usize| {
            let [a, b, c, d] = [21, 14, 7, 0].map(|shift| (units >> shift) as u8 & 127);
            [b'L', b':', 1, action, a, b, c, d, 0]
        };
        assert_eq!(mouth(576, &record(1, 367 * 7)), (576, 0, 7));
        assert_eq!(mouth(0, &record(9, 367 * 3 - 1)), (0, 8, 2));
        // Anything under a tick, or over 20, lasts 20.
        assert_eq!(mouth(0, &record(2, 366)), (0, 1, 20));
        assert_eq!(mouth(0, &record(2, 367 * 900)), (0, 1, 20));
    }

    #[test]
    fn follows_the_segment_of_each_loaded_picture() {
        let mut data = [0u8; 48];
        data[17] = 1;
        data[35] = 1;
        let commands: Vec<_> = [
            0x0100300600000000u64, // load three vertices
            0x0500020400000000,
            0xfd10000006000000, // the picture of eye 1
            0x0500020400000000,
            0xf300000007000000, // is loaded
            0x0500020400000000,
            0xfd10000007000000, // a palette
            0xf000000006000000, // is no picture
            0x0500020400000000,
        ]
        .into_iter()
        .flat_map(u64::to_be_bytes)
        .collect();
        let mut pictures = vec![];
        super::super::faces(&data, &commands, 4, 0, 0, |_, mode| {
            pictures.push(mode.picture)
        });
        assert_eq!(pictures, [0, 0, 6, 6]);
    }

    #[test]
    fn reads_the_vertices_that_shapes_move() {
        use std::io::Write;
        let entries = |entries: &[Vec<u8>], last: usize| {
            let mut offset = entries.len() * 8;
            let mut bytes = vec![];
            for (index, entry) in entries.iter().enumerate() {
                let mark = if index + 1 == entries.len() { last } else { 0 };
                bytes.extend((offset as u32).to_be_bytes());
                bytes.extend(((entry.len() | mark) as u32).to_be_bytes());
                offset += entry.len();
            }
            bytes.extend(entries.concat());
            bytes
        };
        // One vertex and the padding after it.
        let shape = |x: u8| {
            let mut bytes = vec![0, 0, 0, 16];
            let mut encoder = flate2::write::DeflateEncoder::new(vec![], Default::default());
            let mut place = [0; 16];
            place[1] = x;
            encoder.write_all(&place).unwrap();
            bytes.extend(encoder.finish().unwrap());
            bytes
        };
        const LAST: usize = 0x80000000;
        let group = entries(&[entries(&[shape(5), shape(9)], LAST)], LAST);
        // The header points to the first vertex of the range, which is 1.
        let mut data = vec![0; VERTICES + 4 * VERTEX];
        data[3] = (VERTICES + 3 * VERTEX) as u8;
        data[VERTICES + 3 * VERTEX + 3] = 1;
        data[VERTICES + VERTEX + 1] = 5;
        data[VERTICES + 2 * VERTEX + 1] = 7;
        let read = shapes(&data, &group).unwrap();
        assert_eq!(read.vertices, [1]);
        assert_eq!(read.places, [[[5, 0, 0]], [[9, 0, 0]]]);
    }

    #[test]
    fn numbers_vertices_as_the_cached_mesh_does() {
        let corners = [
            (56, 1, 5),
            (72, 1, 5),
            (56, 2, 5),
            (72, 1, 5),
            (56, 1, 0),
            (56, 1, 0),
        ];
        assert_eq!(
            distinct(&corners, true),
            (vec![0, 1, 2, 4], vec![0, 1, 2, 1, 3, 3])
        );
        assert_eq!(distinct(&corners[..3], false).1, [0, 1, 0]);
    }
}
