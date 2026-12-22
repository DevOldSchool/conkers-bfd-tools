// All offsets below are for the SHA-1 checked US image. Keep sound payloads
// separate from the searchable index. Sampling is on demand.
use super::*;
use serde_json::{json, Value};
fn real(b: &[u8], at: usize) -> f32 {
    f32::from_bits(u32be(b, at) as u32)
}
fn xyz(b: &[u8], at: usize) -> [i16; 3] {
    std::array::from_fn(|i| word(b, at + i * 2) as i16)
}
fn vector(b: &[u8], at: usize) -> [f32; 3] {
    std::array::from_fn(|i| real(b, at + i * 4))
}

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
                    && chunks.remainder().iter().all(|x| *x == 0)),
            "Partial {kind} record"
        );
        for (i, b) in chunks.by_ref().enumerate() {
            let mut row = json!({"kind":kind,"scene":scene,"index":i,"bank":if child==0 {11}else{12},"child":child,"offset":i*stride,"stride":stride});
            if child != 4 && child != 10 {
                row["position"] = if child == 3 {
                    json!(vector(b, 0))
                } else {
                    json!(xyz(b, 0))
                };
            }
            match child {
                0 | 2 => {
                    let slot = u32be(b, 16);
                    let model = if child == 0 {
                        format!("04-{scene:04}-{slot:02}")
                    } else {
                        format!("03-{slot:04}-00")
                    };
                    row["model"] = json!(model);
                    row["rotation"] = json!(xyz(b, 6));
                    row["scale"] = json!(vector(b, 32));
                    row["dispatch"] = json!(u32be(b, 12));
                    row["handler"] = json!(format!("0x{:08X}", u32be(b, 20)));
                    let selector = u32be(b, 20);
                    if selector < 65535 {
                        let addr = 0x6170 + selector * 12;
                        row["callbacks"] = json!((0..3)
                            .map(|j| format!("0x{:08X}", u32be(table, addr + 4 * j)))
                            .collect::<Vec<_>>());
                    } else {
                        row["callbacks"] = json!([format!("0x{selector:08X}")]);
                    }
                    // 150039E0 copies placement +0x18 to object +0x3c.
                    // Interpret it only for callbacks with known layouts.
                    if child == 0 {
                        let packed = u32be(b, 24);
                        match row["callbacks"][0].as_str() {
                            Some("0x15116110" | "0x1511A6FC") if packed != 0 => {
                                row["tileScroll"] = json!({
                                    "texture": packed & 0x7fff,
                                    "s": b[24] as i8, "t": b[25] as i8
                                });
                            }
                            Some("0x1511D7BC") => {
                                row["tileOrbit"] = json!({
                                    "rate": b[24], "s": packed & 0xfff, "t": (packed >> 12) & 0xfff
                                });
                            }
                            Some("0x151150BC" | "0x1511515C" | "0x151151FC") => {
                                row["spinRate"] = json!(word(b, 24) as i16);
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
                                        .map(|i| u32be(table, start + 4 * i))
                                        .collect();
                                    row["textureSequence"] =
                                        json!({"frames":frames,"period":seq[7],"bounce":seq[8]!=0});
                                }
                                break;
                            }
                        }
                    }
                    if child == 0 && selector == 34 {
                        row["rippleRadius"] = json!(b[27]);
                    }
                    row["transformFlags"] = json!(b[60]);
                    row["selector"] = json!(b[51]);
                    row["initialState"] = json!(b[52]);
                    row["collisionFlags"] = json!(b[50]);
                    // func_150039E0 builds runtime +0x4F from the object
                    // defaults for bank 03, or the scenery placement itself.
                    // func_15112A80 requires bit zero for draw submission.
                    let flags = if child == 2 {
                        table[0x800a26c0 - 0x80082b20 + slot * 12 + 8]
                    } else {
                        b[50]
                    };
                    row["drawEnabled"] = json!(flags & 1 != 0);
                    row["collisionIncluded"] = json!(flags & 0x60 != 0x20);
                }
                3 => {
                    row["radius"] = json!(real(b, 12));
                    row["response"] = json!(real(b, 16));
                    row["activation"] = json!(real(b, 20));
                }
                4 => {
                    row["members"] = json!((0..word(b, 2).min(8))
                        .map(|j| {
                            let k = word(b, 8 + j * 2);
                            [k >> 12, k & 4095]
                        })
                        .collect::<Vec<_>>());
                }
                5 => {
                    row["dimensions"] = json!(xyz(b, 6));
                    row["angles"] = json!([real(b, 12), real(b, 16)]);
                    row["disabled"] = json!(b[20] != 0);
                    row["shape"] = json!(b[21] & 3);
                    row["type"] = json!(b[21] >> 2);
                    row["flags"] = json!(b[22]);
                    row["mode"] = json!(b[23]);
                    row["action"] = json!(u32be(b, 24) as i32);
                    row["parameter"] = json!(u32be(b, 28));
                    row["initialState"] = json!(u32be(b, 32) as i32);
                }
                8 => {
                    row["parameters"] = json!(vector(b, 12));
                }
                10 => {
                    row["sprite"] = json!(word(b, 0));
                    row["flags"] = json!(word(b, 2));
                }
                _ => {
                    row["viewSelector"] = json!(b[6]);
                    row["option"] = json!(b[20]);
                    row["transition"] = json!(b[21] as i8);
                    row["alternate"] = json!(b[22] as i8);
                    row["heading"] = json!(b[7]);
                    row["view"] = json!(vector(b, 8));
                }
            }
            // Only expose editable rows whose typed fields round-trip. Leave
            // all other bytes (including selector state and padding) untouched.
            if matches!(child, 0 | 2 | 5) {
                let mut rebuilt = b.to_vec();
                for (key, at) in [("position", 0), ("rotation", 6), ("dimensions", 6)] {
                    if let Some(numbers) = row[key].as_array() {
                        for (i, n) in numbers.iter().enumerate() {
                            let off = at + 2 * i;
                            rebuilt[off..off + 2]
                                .copy_from_slice(&(n.as_i64().unwrap() as i16).to_be_bytes());
                        }
                    }
                }
                if let Some(scale) = row["scale"].as_array() {
                    for (i, n) in scale.iter().enumerate() {
                        let off = 32 + 4 * i;
                        rebuilt[off..off + 4]
                            .copy_from_slice(&(n.as_f64().unwrap() as f32).to_be_bytes());
                    }
                }
                ensure!(b == rebuilt, "Failed {kind} round trip");
                row["verified"] = json!(true);
            }
            records.push(row);
        }
    }
    Ok(records)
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
    #[serde(flatten)]
    materials: SceneMaterials,
    audio: Vec<Value>,
    textures: Vec<Texture>,
    pictures: Vec<Value>,
    logic: Vec<Value>,
    attachments: Value,
    pub(super) issues: Vec<String>,
}

#[derive(Default)]
pub struct Studio {
    pictures: pictures::Pictures,
    pub index: Vec<u8>,
    pub model_culling: BTreeMap<String, String>,
    pub files: HashMap<String, Vec<u8>>,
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
        .filter(|r| r.get("rippleRadius").is_some())
        .filter_map(|r| r["model"].as_str())
        .collect();
    for group in layouts.chunk_by(|a, b| a.bank == b.bank && a.entry == b.entry) {
        let bank = group[0].bank;
        let payload = asset(rom, bank, group[0].entry)?;
        for l in group {
            let data = if bank == 4 {
                segment(&payload, l.segment)
            } else {
                &payload
            };
            let level = bank == 4 && l.segment < 4;
            let id = format!("{bank:02}-{:04}-{:02}", l.entry, l.segment);
            let deform = ripple.contains(id.as_str());
            let mut pinned = BTreeSet::new();
            let mut flags = Vec::new();
            let mut culling = String::new();
            model_faces(rom, data, l, |corners, mode| {
                culling.push(mode.model_side());
                if !matches!(bank, 3 | 4) {
                    return;
                }
                let alpha = mode
                    .blend_shade()
                    .then(|| corners.map(|(v, _, _)| data[v + 15]));
                if deform {
                    for (v, _, _) in corners {
                        if word(data, v + 6) & 0x4000 != 0 {
                            pinned.insert(xyz(data, v));
                        }
                    }
                }
                flags.push((mode.cull, alpha, mode.decal));
            })?;
            ensure!(
                culling.len() == l.parts.iter().map(|s| s.0).sum::<usize>(),
                "Model triangle count mismatch {id}"
            );
            model_culling.insert(id.clone(), culling);
            if !matches!(bank, 3 | 4) {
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
            for (index, part) in l.parts.iter().enumerate() {
                let end = offset + part.0;
                let span = &flags[offset..end];
                if level {
                    sides.push(span.iter().all(|x| x.0));
                    decals.push(!span.is_empty() && span.iter().all(|x| x.2));
                }
                if !span.is_empty() && span.iter().all(|x| x.1.is_some()) {
                    alpha.insert(index, span.iter().flat_map(|x| x.1.unwrap()).collect());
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
        for i in 0..69 {
            match scene(rom, i, &data) {
                Ok(rows) => scenes.extend(rows),
                Err(e) => issues.push(format!("Scene {i}: {e}")),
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
                Err(e) => issues.push(format!("Table {table}: {e}")),
            }
        }
        let (layouts, images): (Vec<Layout>, Vec<Texture>) =
            serde_json::from_str(include_str!("us.json"))?;
        let audio = out.audio(rom)?;
        let mut pictures = out.pictures.index(rom, &data)?;
        // The stable glyph ID is biased by 0x30. Its display character
        // comes from the HUD lookup table at D_80085930.
        for p in &mut pictures {
            if p["family"] == "font" {
                let index = p["native"].as_u64().unwrap() as usize - 0x30;
                p["character"] = json!(char::from(data[0x80085930 - 0x80082b20 + index]));
            }
        }
        let logic = logic::decode(rom, &mut out, &mut issues)?;
        let mut actions = BTreeSet::new();
        for rows in tables.values() {
            for row in rows {
                for event in row[1].as_array().unwrap() {
                    if matches!(event[1].as_u64(), Some(105 | 106)) {
                        actions.insert(event[2].as_u64().unwrap() as usize);
                    }
                }
            }
        }
        let attachments = logic::attachments(&data, &actions)?;
        let index = StudioIndex {
            source: US,
            tables,
            materials: scene_materials(rom, &layouts, &scenes, &mut out.model_culling)?,
            scenes,
            audio,
            textures: images,
            pictures,
            logic,
            attachments,
            issues,
        };
        Ok((out, index))
    }

    fn audio(&mut self, rom: &[u8]) -> Result<Vec<Value>> {
        let bank = &rom[0x29ae9e8..];
        let ctl = inflate(segment(bank, 0))?;
        let ext = segment(bank, 1);
        let waves = segment(bank, 2);
        let base = u32be(&ctl, 4);
        let rate = u32be(&ctl, base + 4);
        let external = |i: usize| (i >> 5) & !7;
        let mut audio = vec![];
        for instrument in 0..word(&ctl, base) {
            let p = u32be(&ctl, base + 12 + instrument * 4);
            let (src, start) = if instrument == 0 {
                (&ctl[..], p)
            } else {
                (ext, external(p))
            };
            for slot in 0..word(src, start + 14) {
                let pointer = u32be(src, start + 16 + slot * 4);
                let (sound, relative) = if instrument == 0 {
                    let s = external(pointer);
                    (s, s)
                } else {
                    (start + pointer, start)
                };
                let w = relative + u32be(ext, sound + 8);
                let offset = u32be(ext, w);
                let len = u32be(ext, w + 4);
                let codec = ext[w + 8];
                let lp = u32be(ext, w + 12);
                let sample = format!("wave-{offset}-{len}");
                let mut row = json!({"instrument":instrument,"slot":slot,"sample":sample,"rate":rate,"format":if codec==0{"VADPCM"}else{"PCM16"},"frames":if codec==0{len/9*16}else{len/2}});
                if instrument != 0 {
                    let key = relative + u32be(ext, sound + 4);
                    let env = relative + u32be(ext, sound);
                    row["keys"] = json!(&ext[key..key + 6]);
                    row["gain"] =
                        json!([src[start], src[start + 1], ext[sound + 13], ext[sound + 12]]);
                    row["envelope"] = json!([
                        u32be(ext, env),
                        u32be(ext, env + 4),
                        u32be(ext, env + 8),
                        ext[env + 12] as usize,
                        ext[env + 13] as usize
                    ]);
                }
                if lp != 0 {
                    let i = relative + lp;
                    row["loop"] = json!([u32be(ext, i), u32be(ext, i + 4), u32be(ext, i + 8)]);
                }
                if codec == 0 {
                    let at = relative + u32be(ext, w + 16);
                    let order = u32be(ext, at);
                    let predictors = u32be(ext, at + 4);
                    row["order"] = json!(order);
                    row["book"] = json!((0..order * predictors * 8)
                        .map(|i| word(ext, at + 8 + 2 * i) as i16)
                        .collect::<Vec<_>>());
                }
                self.files
                    .entry(sample)
                    .or_insert_with(|| waves[offset..offset + len].to_vec());
                audio.push(row);
            }
        }
        let seq = segment(bank, 3);
        self.files.insert("sequence-bank".into(), seq.to_vec());
        for i in 0..word(seq, 2) {
            let offset = u32be(seq, 4 + i * 8);
            let bytes = u32be(seq, 8 + i * 8);
            let sample = format!("sequence-{i}");
            self.files
                .insert(sample.clone(), seq[offset..offset + bytes].to_vec());
            audio.push(json!({"format":"Sequence","slot":i,"offset":offset,"bytes":bytes,"rate":rate,"channels":2,"sample":sample}));
        }
        let streams = &rom[0x1330478..];
        for i in 0..u32be(streams, 0) / 8 {
            let bytes = segment(streams, i);
            let sample = format!("stream-{i}");
            // MPEG-2 Layer III. The game consumes an extra callback record after
            // copyright-marked frames. Keep its sample time, never feed it to MPEG.
            let mut stream = Vec::with_capacity(bytes.len());
            let mut cues = Vec::new();
            let mut at = 0;
            let mut frames = 0;
            let mut channels = 1;
            while at + 4 <= bytes.len() && bytes[at] == 255 && bytes[at + 1] & 0xfe == 0xf2 {
                let header = &bytes[at..at + 4];
                let kbps = [
                    0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
                ][(header[2] >> 4) as usize];
                let size = 72000 * kbps / 22050 + usize::from((header[2] >> 1) & 1);
                ensure!(
                    kbps > 0 && header[2] & 12 == 0 && at + size <= bytes.len(),
                    "Invalid US MPEG frame"
                );
                channels = if header[3] >> 6 == 3 { 1 } else { 2 };
                stream.extend_from_slice(&bytes[at..at + size]);
                at += size;
                frames += 576;
                if header[3] & 8 != 0 {
                    ensure!(
                        bytes.get(at..at + 2) == Some(b"L:") && bytes.get(at + 8) == Some(&0),
                        "Invalid cue"
                    );
                    cues.push(frames);
                    at += 9;
                }
            }
            audio.push(json!({"format":"MP3","slot":i,"sample":sample,"bytes":stream.len(),"rate":22050,"channels":channels,"frames":frames,"cues":cues}));
            self.files.insert(sample, stream);
        }
        Ok(audio)
    }
}
