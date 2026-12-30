// All offsets below are for the SHA-1 checked US image. Keep sound payloads
// separate from the searchable index. Sampling is on demand.
use super::characters::{body, characters, MULTIPLAYER, STRIDE};
use super::motions::{motions, Motions};
use super::*;
use serde_json::{json, Value};
pub(super) fn real(bytes: &[u8], offset: usize) -> f32 {
    f32::from_bits(u32be(bytes, offset) as u32)
}
pub(super) fn xyz(bytes: &[u8], offset: usize) -> [i16; 3] {
    std::array::from_fn(|axis| word(bytes, offset + axis * 2) as i16)
}
fn vector(bytes: &[u8], offset: usize) -> [f32; 3] {
    std::array::from_fn(|axis| real(bytes, offset + axis * 4))
}

/// The volume and flags of each sequence (gMusicTuneInfo, 8002B074).
const TUNES: usize = 0x2b074;

fn scene(rom: &[u8], scene: usize, table: &[u8]) -> Result<Vec<Value>> {
    let bundle = asset(rom, 12, scene)?;
    let scenery = asset(rom, 11, scene)?;
    let mut records = Vec::new();
    for (child, kind, stride) in [
        (0, "scenery", 68),
        (2, "placement", 68),
        (3, "sphere", 24),
        (5, "trigger", 52),
        (6, "spawn", 24),
        (4, "group", 24),
        (8, "camera", 24),
        (10, "spriteSlot", 4),
    ] {
        let data = if child == 0 {
            &scenery[..]
        } else if bundle.is_empty() {
            continue;
        } else {
            segment(&bundle, child)
        };
        let mut chunks = data.chunks_exact(stride);
        ensure!(
            chunks.remainder().is_empty()
                || (child == 0
                    && chunks.remainder().len() < 16
                    && chunks.remainder().iter().all(|byte| *byte == 0)),
            "Partial {kind} record"
        );
        for (i, record) in chunks.by_ref().enumerate() {
            let mut row = json!({"kind":kind,"scene":scene,"index":i,"bank":if child==0 {11}else{12},"child":child,"offset":i*stride,"stride":stride});
            if child != 4 && child != 10 {
                row["position"] = if child == 3 {
                    json!(vector(record, 0))
                } else {
                    json!(xyz(record, 0))
                };
            }
            match child {
                0 | 2 => {
                    let slot = u32be(record, 16);
                    let model = if child == 0 {
                        format!("04-{scene:04}-{slot:02}")
                    } else {
                        format!("03-{slot:04}-00")
                    };
                    row["model"] = json!(model);
                    row["rotation"] = json!(xyz(record, 6));
                    row["scale"] = json!(vector(record, 32));
                    row["dispatch"] = json!(u32be(record, 12));
                    row["handler"] = json!(format!("0x{:08X}", u32be(record, 20)));
                    let selector = u32be(record, 20);
                    if selector < 65535 {
                        let addr = 0x6170 + selector * 12;
                        row["callbacks"] = json!((0..3)
                            .map(|index| format!("0x{:08X}", u32be(table, addr + 4 * index)))
                            .collect::<Vec<_>>());
                    } else {
                        row["callbacks"] = json!([format!("0x{selector:08X}")]);
                    }
                    // 150039E0 copies placement +0x18 to object +0x3c.
                    // Interpret it only for callbacks with known layouts.
                    if child == 0 {
                        let packed = u32be(record, 24);
                        match row["callbacks"][0].as_str() {
                            Some("0x15116110" | "0x1511A6FC") if packed != 0 => {
                                row["tileScroll"] = json!({
                                    "texture": packed & 0x7fff,
                                    "s": record[24] as i8, "t": record[25] as i8
                                });
                            }
                            Some("0x1511D7BC") => {
                                row["tileOrbit"] = json!({
                                    "rate": record[24], "s": packed & 0xfff, "t": (packed >> 12) & 0xfff
                                });
                            }
                            Some("0x151150BC" | "0x1511515C" | "0x151151FC") => {
                                row["spinRate"] = json!(word(record, 24) as i16);
                            }
                            _ => {}
                        }
                    }
                    // US 1511A494 selects the first matching sequence, including
                    // the scene 23 wildcard after its specific slot 9 entry.
                    if child == 0 && matches!(selector, 21 | 25 | 41) {
                        for seq in table[0x6804..0x6924].chunks_exact(12) {
                            if seq[6] as usize == scene
                                && (seq[5] == 255 || seq[5] as usize == slot)
                            {
                                let pointer = u32be(seq, 0);
                                if matches!(pointer, 0x8009177c | 0x800917d8 | 0x80090338) {
                                    let start = pointer - 0x80082b20;
                                    let frames: Vec<_> = (0..seq[4] as usize)
                                        .map(|index| u32be(table, start + 4 * index))
                                        .collect();
                                    row["textureSequence"] =
                                        json!({"frames":frames,"period":seq[7],"bounce":seq[8]!=0});
                                }
                                break;
                            }
                        }
                    }
                    if child == 0 && selector == 34 {
                        row["rippleRadius"] = json!(record[27]);
                    }
                    row["transformFlags"] = json!(record[60]);
                    row["selector"] = json!(record[51]);
                    row["initialState"] = json!(record[52]);
                    row["collisionFlags"] = json!(record[50]);
                    // func_150039E0 builds runtime +0x4F from the object
                    // defaults for bank 03, or the scenery placement itself.
                    // func_15112A80 requires bit zero for draw submission.
                    let flags = if child == 2 {
                        table[0x800a26c0 - 0x80082b20 + slot * 12 + 8]
                    } else {
                        record[50]
                    };
                    row["drawEnabled"] = json!(flags & 1 != 0);
                    row["collisionIncluded"] = json!(flags & 0x60 != 0x20);
                }
                3 => {
                    row["radius"] = json!(real(record, 12));
                    row["response"] = json!(real(record, 16));
                    row["activation"] = json!(real(record, 20));
                }
                4 => {
                    row["members"] = json!((0..word(record, 2).min(8))
                        .map(|index| {
                            let member = word(record, 8 + index * 2);
                            [member >> 12, member & 4095]
                        })
                        .collect::<Vec<_>>());
                }
                5 => {
                    row["dimensions"] = json!(xyz(record, 6));
                    row["angles"] = json!([real(record, 12), real(record, 16)]);
                    row["disabled"] = json!(record[20] != 0);
                    row["shape"] = json!(record[21] & 3);
                    row["type"] = json!(record[21] >> 2);
                    row["flags"] = json!(record[22]);
                    row["mode"] = json!(record[23]);
                    row["action"] = json!(u32be(record, 24) as i32);
                    row["parameter"] = json!(u32be(record, 28));
                    row["initialState"] = json!(u32be(record, 32) as i32);
                }
                8 => {
                    row["parameters"] = json!(vector(record, 12));
                }
                10 => {
                    row["sprite"] = json!(word(record, 0));
                    row["flags"] = json!(word(record, 2));
                }
                _ => {
                    row["viewSelector"] = json!(record[6]);
                    row["option"] = json!(record[20]);
                    row["transition"] = json!(record[21] as i8);
                    row["alternate"] = json!(record[22] as i8);
                    row["heading"] = json!(record[7]);
                    row["view"] = json!(vector(record, 8));
                }
            }
            // Only expose editable rows whose typed fields round-trip. Leave
            // all other bytes (including selector state and padding) untouched.
            if matches!(child, 0 | 2 | 5) {
                let mut rebuilt = record.to_vec();
                for (key, field) in [("position", 0), ("rotation", 6), ("dimensions", 6)] {
                    if let Some(numbers) = row[key].as_array() {
                        for (axis, number) in numbers.iter().enumerate() {
                            let off = field + 2 * axis;
                            rebuilt[off..off + 2]
                                .copy_from_slice(&(number.as_i64().unwrap() as i16).to_be_bytes());
                        }
                    }
                }
                if let Some(scale) = row["scale"].as_array() {
                    for (axis, number) in scale.iter().enumerate() {
                        let off = 32 + 4 * axis;
                        rebuilt[off..off + 4]
                            .copy_from_slice(&(number.as_f64().unwrap() as f32).to_be_bytes());
                    }
                }
                ensure!(record == rebuilt, "Failed {kind} round trip");
                row["verified"] = json!(true);
            }
            records.push(row);
        }
    }
    Ok(records)
}

// Each scene's spawn list is a shared list followed by the scene's own records.
// A script's actor number is a position in it, as func_150169A0 builds it.
fn actors(rom: &[u8], scene: usize) -> Result<Vec<Value>> {
    let (shared, players) = if MULTIPLAYER.contains(&scene) {
        (&rom[0x1a34e0..0x1a37e0], 16)
    } else {
        (&rom[0x1a33f0..0x1a34e0], 4)
    };
    let own = asset(rom, 14, scene)?;
    ensure!(own.len() % STRIDE == 0, "Partial actor record");
    shared
        .chunks_exact(STRIDE)
        .chain(own.chunks_exact(STRIDE))
        .enumerate()
        .map(|(index, record)| body(rom, scene, record, index < players))
        .collect()
}

fn routes(rom: &[u8], table: usize) -> Result<Vec<Value>> {
    let data = asset(rom, 15, table)?;
    let mut routes = Vec::new();
    if data.is_empty() {
        return Ok(routes);
    }
    for row in data[16..].chunks_exact(8) {
        let slot = word(row, 0);
        if slot == 999 {
            return Ok(routes);
        }
        let offset = u32be(row, 4);
        let mut events = Vec::new();
        if offset != 0 {
            let mut list = data
                .get(offset + 16..)
                .ok_or_else(|| anyhow::anyhow!("Invalid event offset"))?
                .chunks_exact(12);
            loop {
                let event = list
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("Unterminated events"))?;
                let time = real(event, 0);
                if time == 999.0 {
                    break;
                }
                events.push(json!([time, u32be(event, 4), u32be(event, 8)]));
            }
        }
        routes.push(json!([slot / 2, events]));
    }
    anyhow::bail!("Unterminated routes")
}

// Serialize once. json! would recursively clone all of the scene,
// texture, audio and motion metadata before constructing the IPC bytes.
#[derive(Serialize)]
pub(super) struct StudioIndex {
    source: &'static str,
    tables: BTreeMap<usize, Vec<Value>>,
    scenes: Vec<Value>,
    actors: Vec<Vec<Value>>,
    motions: Motions,
    faces: BTreeMap<usize, Value>,
    #[serde(flatten)]
    materials: SceneMaterials,
    audio: Vec<Value>,
    textures: Vec<Texture>,
    pictures: Vec<Value>,
    logic: Vec<Value>,
    attachments: Value,
    part_motions: BTreeMap<u8, Vec<Option<usize>>>,
    pub(super) issues: Vec<String>,
}

#[derive(Default)]
pub struct Studio {
    pub(super) pictures: pictures::Pictures,
    pub index: Vec<u8>,
    pub model_culling: BTreeMap<String, String>,
    pub files: HashMap<String, Vec<u8>>,
    /// Scene, spawn ID and animation of what each cutscene plays.
    pub(super) played: BTreeSet<(usize, u8, usize)>,
    /// The sets of parts that cutscenes add.
    pub(super) worn: BTreeSet<usize>,
}

// Keep the live scene metadata independent of cached model files. Alpha
// follows the same nondegenerate triangle order as each part's indices.
#[derive(Default, Serialize)]
struct SceneMaterials {
    pinned: BTreeMap<String, Vec<[i16; 3]>>,
    level_decals: BTreeMap<String, Vec<bool>>,
    level_faces: BTreeMap<String, Vec<bool>>,
    scene_alpha: BTreeMap<String, BTreeMap<usize, Vec<u8>>>,
}

fn scene_materials(
    rom: &[u8],
    layouts: &[Layout],
    scenes: &[Value],
    model_culling: &mut BTreeMap<String, String>,
) -> Result<SceneMaterials> {
    let mut result = SceneMaterials::default();
    let ripple: BTreeSet<_> = scenes
        .iter()
        .filter(|row| row.get("rippleRadius").is_some())
        .filter_map(|row| row["model"].as_str())
        .collect();
    for group in layouts.chunk_by(|a, b| a.bank == b.bank && a.entry == b.entry) {
        let bank = group[0].bank;
        let payload = asset(rom, bank, group[0].entry)?;
        for layout in group {
            let data = if bank == 4 {
                segment(&payload, layout.segment)
            } else {
                &payload
            };
            let level = bank == 4 && layout.segment < 4;
            // Scenery, levels and the parts that characters wear.
            let placed = matches!(bank, 3 | 4 | 9);
            let id = format!("{bank:02}-{:04}-{:02}", layout.entry, layout.segment);
            let deform = ripple.contains(id.as_str());
            let mut pinned = BTreeSet::new();
            let mut flags = Vec::new();
            let mut culling = String::new();
            model_faces(rom, data, layout, |corners, mode| {
                culling.push(mode.model_side());
                if !placed {
                    return;
                }
                let alpha = mode
                    .blend_shade()
                    .then(|| corners.map(|(vertex, _, _)| data[vertex + 15]));
                if deform {
                    for (vertex, _, _) in corners {
                        if word(data, vertex + 6) & 0x4000 != 0 {
                            pinned.insert(xyz(data, vertex));
                        }
                    }
                }
                flags.push((mode.cull, alpha, mode.decal));
            })?;
            ensure!(
                culling.len() == layout.parts.iter().map(|part| part.0).sum::<usize>(),
                "Model triangle count mismatch {id}"
            );
            model_culling.insert(id.clone(), culling);
            if !placed {
                continue;
            }
            if deform {
                result
                    .pinned
                    .insert(id.clone(), pinned.into_iter().collect());
            }
            let mut sides = Vec::new();
            let mut decals = Vec::new();
            let mut alpha = BTreeMap::new();
            let mut offset = 0;
            for (index, part) in layout.parts.iter().enumerate() {
                let end = offset + part.0;
                let span = &flags[offset..end];
                if level {
                    sides.push(span.iter().all(|face| face.0));
                    decals.push(!span.is_empty() && span.iter().all(|face| face.2));
                }
                if !span.is_empty() && span.iter().all(|face| face.1.is_some()) {
                    let values: Vec<u8> = span.iter().flat_map(|face| face.1.unwrap()).collect();
                    // Worn parts blend only to fade, such as the beam of a lamp.
                    if bank != 9 || values.iter().any(|value| *value != values[0]) {
                        alpha.insert(index, values);
                    }
                }
                offset = end;
            }
            if level {
                result.level_faces.insert(id.clone(), sides);
                if decals.contains(&true) {
                    result.level_decals.insert(id.clone(), decals);
                }
            }
            if !alpha.is_empty() {
                result.scene_alpha.insert(id, alpha);
            }
        }
    }
    Ok(result)
}

impl Studio {
    pub fn picture(&self, key: &str) -> Option<Result<Vec<u8>>> {
        self.pictures.png(key)
    }
    // The caller serializes the index once every import issue is known.
    pub(super) fn decode(rom: &[u8]) -> Result<(Self, StudioIndex)> {
        let mut out = Self::default();
        let mut issues = vec![];
        let game = &rom[271440..];
        let data = inflate(&game[u32be(game, 0)..])?;
        let mut scenes = vec![];
        for index in 0..69 {
            match scene(rom, index, &data) {
                Ok(rows) => scenes.extend(rows),
                Err(error) => issues.push(format!("Scene {index}: {error}")),
            }
        }
        let mut spawns = vec![];
        for index in 0..69 {
            spawns.push(actors(rom, index).unwrap_or_else(|error| {
                issues.push(format!("Scene {index} actors: {error}"));
                vec![]
            }));
            match characters(rom, index, &mut out) {
                Ok(rows) => scenes.extend(rows),
                Err(error) => issues.push(format!("Scene {index} characters: {error}")),
            }
            match paths::nodes(rom, index) {
                Ok(rows) => scenes.extend(rows),
                Err(error) => issues.push(format!("Scene {index} navigation: {error}")),
            }
        }
        let mut tables = BTreeMap::new();
        for table in 0..187 {
            match routes(rom, table) {
                Ok(rows) => {
                    if !rows.is_empty() {
                        tables.insert(table, rows);
                    }
                }
                Err(error) => issues.push(format!("Table {table}: {error}")),
            }
        }
        let (layouts, images): (Vec<Layout>, Vec<Texture>) =
            serde_json::from_str(include_str!("us.json"))?;
        let audio = out.audio(rom)?;
        let mut pictures = out.pictures.index(rom, &data)?;
        // The stable glyph ID is biased by 0x30. Its display character
        // comes from the HUD lookup table at D_80085930.
        for picture in &mut pictures {
            if picture["family"] == "font" {
                let index = picture["native"].as_u64().unwrap() as usize - 0x30;
                picture["character"] = json!(char::from(data[0x80085930 - 0x80082b20 + index]));
            }
        }
        let logic = logic::decode(rom, &data, &mut out, &mut issues)?;
        let mut worn = std::mem::take(&mut out.worn);
        worn.extend(parts::expression_sets(&data));
        worn.extend(
            (spawns.iter().flatten())
                .filter_map(|actor| actor["attachmentSet"].as_u64())
                .map(|set| set as usize),
        );
        for rows in tables.values() {
            for row in rows {
                for event in row[1].as_array().unwrap() {
                    if matches!(event[1].as_u64(), Some(105 | 106)) {
                        worn.insert(event[2].as_u64().unwrap() as usize);
                    }
                }
            }
        }
        let attachments = parts::attachments(&data, &worn)?;
        let part_motions = parts::part_motions(rom, &data, &worn, &mut out)?;
        let mut played: BTreeMap<_, BTreeSet<_>> = BTreeMap::new();
        for &(scene, id, animation) in &out.played {
            // The game takes the first record with an ID, and 0 is none.
            let actor = spawns[scene].iter().find(|actor| actor["id"] == id);
            if let Some(body) = actor
                .filter(|_| id != 0)
                .and_then(|actor| actor["body"].as_u64())
            {
                played.entry(body as usize).or_default().insert(animation);
            }
        }
        let motions = motions(rom, &layouts, &tables, &played, &mut out)?;
        let faces = faces::faces(rom, &data, &layouts, &images, &mut out)?;
        let index = StudioIndex {
            source: US,
            tables,
            materials: scene_materials(rom, &layouts, &scenes, &mut out.model_culling)?,
            scenes,
            actors: spawns,
            motions,
            faces,
            audio,
            textures: images,
            pictures,
            logic,
            attachments,
            part_motions,
            issues,
        };
        Ok((out, index))
    }

    fn audio(&mut self, rom: &[u8]) -> Result<Vec<Value>> {
        let bank = &rom[0x29ae9e8..];
        let control = inflate(segment(bank, 0))?;
        let external_data = segment(bank, 1);
        let waves = segment(bank, 2);
        let base = u32be(&control, 4);
        let rate = u32be(&control, base + 4);
        let external = |pointer: usize| (pointer >> 5) & !7;
        let mut audio = vec![];
        for instrument in 0..word(&control, base) {
            let pointer = u32be(&control, base + 12 + instrument * 4);
            let (src, start) = if instrument == 0 {
                (&control[..], pointer)
            } else {
                (external_data, external(pointer))
            };
            for slot in 0..word(src, start + 14) {
                let pointer = u32be(src, start + 16 + slot * 4);
                let (sound, relative) = if instrument == 0 {
                    let shared = external(pointer);
                    (shared, shared)
                } else {
                    (start + pointer, start)
                };
                let wave = relative + u32be(external_data, sound + 8);
                let offset = u32be(external_data, wave);
                let length = u32be(external_data, wave + 4);
                let codec = external_data[wave + 8];
                let loop_offset = u32be(external_data, wave + 12);
                let sample = format!("wave-{offset}-{length}");
                let mut row = json!({"instrument":instrument,"slot":slot,"sample":sample,"rate":rate,"format":if codec==0{"VADPCM"}else{"PCM16"},"frames":if codec==0{length/9*16}else{length/2}});
                let key = relative + u32be(external_data, sound + 4);
                let envelope = relative + u32be(external_data, sound);
                row["keys"] = json!(&external_data[key..key + 6]);
                row["gain"] = json!([
                    src[start],
                    src[start + 1],
                    external_data[sound + 13],
                    external_data[sound + 12]
                ]);
                row["bend"] = json!(word(src, start + 12));
                row["envelope"] = json!([
                    u32be(external_data, envelope),
                    u32be(external_data, envelope + 4),
                    u32be(external_data, envelope + 8),
                    external_data[envelope + 12] as usize,
                    external_data[envelope + 13] as usize
                ]);
                if loop_offset != 0 {
                    let loop_start = relative + loop_offset;
                    row["loop"] = json!([
                        u32be(external_data, loop_start),
                        u32be(external_data, loop_start + 4),
                        u32be(external_data, loop_start + 8)
                    ]);
                }
                if codec == 0 {
                    let book = relative + u32be(external_data, wave + 16);
                    let order = u32be(external_data, book);
                    let predictors = u32be(external_data, book + 4);
                    row["order"] = json!(order);
                    row["book"] = json!((0..order * predictors * 8)
                        .map(|index| word(external_data, book + 8 + 2 * index) as i16)
                        .collect::<Vec<_>>());
                }
                self.files
                    .entry(sample)
                    .or_insert_with(|| waves[offset..offset + length].to_vec());
                audio.push(row);
            }
        }
        let sequences = segment(bank, 3);
        self.files
            .insert("sequence-bank".into(), sequences.to_vec());
        for i in 0..word(sequences, 2) {
            let offset = u32be(sequences, 4 + i * 8);
            let bytes = u32be(sequences, 8 + i * 8);
            let sample = format!("sequence-{i}");
            self.files
                .insert(sample.clone(), sequences[offset..offset + bytes].to_vec());
            let tune = &rom[TUNES + i * 16..];
            audio.push(json!({"format":"Sequence","slot":i,"offset":offset,"bytes":bytes,"rate":rate,"channels":2,"sample":sample,"volume":word(tune, 0),"flags":u32be(tune, 4)}));
        }
        let streams = &rom[0x1330478..];
        for i in 0..u32be(streams, 0) / 8 {
            let bytes = segment(streams, i);
            let sample = format!("stream-{i}");
            // MPEG-2 Layer III. The game consumes an extra callback record after
            // copyright-marked frames. Keep its sample time, never feed it to MPEG.
            let mut stream = Vec::with_capacity(bytes.len());
            let mut cues = Vec::new();
            let mut mouth = Vec::new();
            let mut position = 0;
            let mut frames = 0;
            let mut channels = 1;
            while position + 4 <= bytes.len()
                && bytes[position] == 255
                && bytes[position + 1] & 0xfe == 0xf2
            {
                let header = &bytes[position..position + 4];
                let kbps = [
                    0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
                ][(header[2] >> 4) as usize];
                let size = 72000 * kbps / 22050 + usize::from((header[2] >> 1) & 1);
                ensure!(
                    kbps > 0 && header[2] & 12 == 0 && position + size <= bytes.len(),
                    "Invalid US MPEG frame"
                );
                channels = if header[3] >> 6 == 3 { 1 } else { 2 };
                stream.extend_from_slice(&bytes[position..position + size]);
                position += size;
                frames += 576;
                if header[3] & 8 != 0 {
                    ensure!(
                        bytes.get(position..position + 2) == Some(b"L:")
                            && bytes.get(position + 8) == Some(&0),
                        "Invalid cue"
                    );
                    cues.push(frames);
                    let record = &bytes[position..position + 9];
                    mouth.push(faces::mouth(frames - 576, record));
                    position += 9;
                }
            }
            audio.push(json!({"format":"MP3","slot":i,"sample":sample,"bytes":stream.len(),"rate":22050,"channels":channels,"frames":frames,"cues":cues,"mouth":mouth}));
            self.files.insert(sample, stream);
        }
        Ok(audio)
    }
}
