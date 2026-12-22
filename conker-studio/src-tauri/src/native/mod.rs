// US display list and bank formats follow the pinned MIT decomp scripts.
// Only enter the fixed-offset readers after verifying the entire normalized ROM.
use anyhow::{ensure, Context, Result};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    io::Read,
    path::Path,
};
mod animations;
mod output;
mod pack;
mod routes;
pub use output::Memory;
use output::Output;
pub(super) use routes::shared_table;
mod logic;
mod pictures;
mod studio;
mod textures;
use animations::*;
pub use studio::Studio;
use textures::*;
pub type Progress<'a> = dyn Fn(usize, String) -> Result<()> + Sync + 'a;
const US: &str = "4cbadd3c4e0729dec46af64ad018050eada4f47a";
const INDEXES: [&str; 3] = ["imageHashes.json", "textures.json", "names.json"];
fn u32be(b: &[u8], i: usize) -> usize {
    u32::from_be_bytes(b[i..i + 4].try_into().unwrap()) as usize
}
fn word(b: &[u8], i: usize) -> usize {
    u16::from_be_bytes([b[i], b[i + 1]]) as usize
}
fn signed(b: &[u8], i: usize) -> f64 {
    word(b, i) as i16 as f64
}
fn inflate(b: &[u8]) -> Result<Vec<u8>> {
    let mut data = Vec::with_capacity(u32be(b, 0));
    flate2::read::DeflateDecoder::new(&b[4..]).read_to_end(&mut data)?;
    ensure!(data.len() == u32be(b, 0), "Invalid RZIP length");
    Ok(data)
}
fn asset(rom: &[u8], bank: usize, id: usize) -> Result<Vec<u8>> {
    const TABLE: usize = 11213136;
    let base = TABLE + u32be(rom, TABLE + 8 * bank);
    let i = base + 8 * id;
    let start = base + u32be(rom, i);
    let flags = u32be(rom, i + 4);
    let b = &rom[start..start + (flags & 0xfffffff)];
    if flags & 0x10000000 != 0 {
        inflate(b)
    } else {
        Ok(b.to_vec())
    }
}
fn segment(b: &[u8], n: usize) -> &[u8] {
    let i = u32be(b, n * 8);
    &b[i..i + (u32be(b, n * 8 + 4) & 0xfffffff)]
}
#[derive(Deserialize)]
struct Layout {
    bank: usize,
    entry: usize,
    segment: usize,
    start: usize,
    size: usize,
    shared: Option<usize>,
    runs: Vec<(usize, Option<[f64; 8]>)>,
    parts: Vec<Span>,
    clips: Vec<Clip>,
}
#[derive(Deserialize)]
struct Span(usize, bool, Option<usize>, [usize; 2], i32);
type Vertex = (f64, f64, f64, f64, f64, u8, u8, u8, usize);
#[derive(Serialize)]
struct Part<'a> {
    vertices: Vec<Vertex>,
    indices: Vec<usize>,
    image: &'a str,
    wrap: [usize; 2],
    texture: i32,
}
#[derive(Serialize)]
struct Mesh<'a> {
    parts: Vec<Part<'a>>,
    joints: Vec<(i8, Point, Point)>,
    clips: Vec<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shared: Option<routes::Shared>,
}
fn save(path: impl AsRef<Path>, value: impl Serialize) -> Result<()> {
    fs::write(path, serde_json::to_vec(&value)?)?;
    Ok(())
}
fn has_files(dir: &Path, names: &[&str]) -> bool {
    names.iter().all(|name| dir.join(name).is_file())
}
// Move a finished folder into the cache. `ready` must be inside a temporary
// folder in the cache, which also disposes of the stale folder set aside here.
fn publish_folder(ready: &Path, cache: &Path, name: &str, indexes: &[&str]) -> Result<()> {
    let target = cache.join(name);
    // The desktop app and MCP reader can import into one cache at once. Without
    // lock support the check after a failed rename still accepts the winner.
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(cache.join("publish.lock"))?;
    let _ = lock.lock();
    if has_files(&target, indexes) {
        return Ok(());
    }
    // A system cleaner may have removed only some of the files.
    if target.symlink_metadata().is_ok() {
        fs::rename(&target, ready.with_extension("stale"))
            .context("Could not replace the damaged cache. Close other Studio windows and retry")?;
    }
    if let Err(error) = fs::rename(ready, &target) {
        ensure!(has_files(&target, indexes), error);
    }
    Ok(())
}
#[test]
fn publishing_replaces_stale_folders_and_accepts_a_winner() {
    let cache = tempfile::tempdir().unwrap();
    let publish = |content: &str| {
        let temp = tempfile::tempdir_in(cache.path()).unwrap();
        let ready = temp.path().join("models");
        fs::create_dir(&ready).unwrap();
        for name in INDEXES {
            fs::write(ready.join(name), content).unwrap();
        }
        publish_folder(&ready, cache.path(), "rom", &INDEXES)
    };
    let target = cache.path().join("rom");
    let content = || fs::read_to_string(target.join("names.json")).unwrap();
    publish("first").unwrap();
    // Another import finished first, so its folder stays.
    publish("second").unwrap();
    assert_eq!(content(), "first");

    for name in INDEXES {
        fs::write(target.join("leftover.png"), []).unwrap();
        fs::remove_file(target.join(name)).unwrap();
        publish(name).unwrap();
        assert_eq!(content(), name);
        assert!(!target.join("leftover.png").exists());
    }

    fs::remove_dir_all(&target).unwrap();
    std::thread::scope(|scope| {
        let jobs: Vec<_> = (0..8).map(|_| scope.spawn(|| publish("race"))).collect();
        for job in jobs {
            job.join().unwrap().unwrap();
        }
    });
    assert_eq!(content(), "race");
    // Only the published folder and the lock remain.
    assert_eq!(fs::read_dir(cache.path()).unwrap().count(), 2);

    let missing = cache.path().join("missing/models");
    assert!(publish_folder(&missing, cache.path(), "other", &INDEXES).is_err());
}
fn point(data: &[u8], i: usize) -> Point {
    std::array::from_fn(|k| signed(data, i + 2 * k))
}
#[derive(Clone, Copy, Default)]
struct FaceMode {
    cull: bool,
    // The standalone viewer has no caller supplying inherited geometry
    // state. Track both F3DEX2 cull bits independently of the level pass.
    geometry: usize,
    known: usize,
    blend: bool,
    decal: bool,
    combine: u64,
}
impl FaceMode {
    fn model_side(self) -> char {
        match (self.known & 0x600, self.geometry & 0x600) {
            (0x600, 0x400) => 'B',
            (0x600, 0) => 'D',
            _ => '?',
        }
    }
    fn blend_shade(self) -> bool {
        // Only use vertex opacity for observed combiners with SHADE in
        // their alpha equation. Dynamic environment alpha defaults to one.
        self.blend
            && matches!(
                self.combine,
                0xfcfffffffffe793c
                    | 0xfc457e8a55fdf8fc
                    | 0xfc1218245531feff
                    | 0xfc121824ff33ffff
                    | 0xfc1219ffff17fe3f
                    | 0xfc26a004151092ff
                    | 0xfc26a0041f1093ff
                    | 0xfc26a0041f9493ff
            )
    }
}
fn faces(
    data: &[u8],
    commands: &[u8],
    bank: usize,
    base: usize,
    start: usize,
    mut triangle: impl FnMut([(usize, usize, usize); 3], FaceMode),
) {
    let has_normals = commands
        .chunks_exact(8)
        .any(|c| c[0] == 0xdc && u32be(c, 4) <= data.len());
    let mut cache = [(0, 0, 0); 128];
    let mut matrix = 0;
    let mut normal = 0;
    let secondary = if bank == 1 && u32be(data, 40) != 0 {
        let start = u32be(data, 40);
        (start..start + u32be(data, 44))
            .step_by(4)
            .map(|i| u32be(data, i))
            .collect::<BTreeSet<_>>()
    } else {
        BTreeSet::new()
    };
    const CULL_BACK: usize = 0x400;
    let mut mode = FaceMode {
        cull: true,
        ..FaceMode::default()
    };
    let mut skip = false;
    // Only draw the primary table. Secondary lists represent another renderer mode.
    for (i, cmd) in commands.chunks_exact(8).enumerate() {
        if secondary.contains(&(start + 8 * i)) {
            skip = true
        }
        if skip {
            skip = cmd[0] != 0xdf;
            continue;
        }
        let a = u32be(cmd, 0);
        let b = u32be(cmd, 4);
        let addr = b & 0xffffff;
        let mut emit = |slots: &[usize]| {
            for tri in slots.chunks_exact(3) {
                let corners = [cache[tri[0]], cache[tri[1]], cache[tri[2]]];
                let [p, q, r] = corners.map(|v| point(data, v.0));
                // Coincident local points on different matrices may separate in motion.
                if corners[0].1 == corners[1].1
                    && corners[1].1 == corners[2].1
                    && (0..3).all(|i| {
                        let j = (i + 1) % 3;
                        (q[i] - p[i]) * (r[j] - p[j]) == (q[j] - p[j]) * (r[i] - p[i])
                    })
                {
                    continue;
                }
                triangle(corners, mode);
            }
        };
        match cmd[0] {
            0xd9 => {
                mode.cull = (mode.cull && a & CULL_BACK != 0) || b & CULL_BACK != 0;
                mode.geometry = (mode.geometry & a) | b;
                mode.known |= !a | b;
            }
            // External display list or end of an independently callable list.
            0xde | 0xdf => mode.known = 0,
            0xef => {
                mode.blend = b & 0x4000 != 0;
                // RDP ZMODE_DEC and Z_CMP. Ordinary translucent surfaces
                // also blend but must keep their normal depth test.
                mode.decal = b & 0x0c10 == 0x0c10;
            }
            0xfc => mode.combine = u64::from_be_bytes(cmd.try_into().unwrap()),
            0xda => matrix = addr / 64,
            0xdc => normal = addr,
            1 => {
                let n = (a >> 12) & 255;
                let end = (a >> 1) & 127;
                let start = addr
                    + if bank == 1 || (bank == 9 && b >> 24 == 0) {
                        0
                    } else {
                        base
                    };
                for k in 0..n {
                    let slot = end - n + k;
                    let v = start + k * 16;
                    let key = if has_normals {
                        let i = normal + slot * 2;
                        if i + 2 <= data.len() {
                            word(data, i) * 256 + data[v + 7] as usize
                        } else {
                            0
                        }
                    } else {
                        1
                    };
                    cache[slot] = (v, matrix, key);
                }
            }
            5 | 6 => {
                let mut slots = [0; 6];
                for (i, j) in [1, 2, 3, 5, 6, 7].into_iter().enumerate() {
                    slots[i] = cmd[j] as usize / 2
                }
                emit(&slots[..if cmd[0] == 5 { 3 } else { 6 }])
            }
            16..=31 => emit(
                &[
                    b >> 25,
                    b >> 20,
                    b >> 15,
                    b >> 10,
                    b >> 5,
                    b,
                    a >> 10,
                    a >> 5,
                    a,
                    a >> 23,
                    a >> 18,
                    (b >> 30) | ((a >> 15) << 2),
                ]
                .map(|x| x & 31),
            ),
            _ => {}
        }
    }
}
#[test]
fn model_culling_requires_both_bits_and_resets_at_list_boundaries() {
    let mut data = [0u8; 48];
    data[17] = 1;
    data[35] = 1;
    let mut commands = 0x0100300600000000u64.to_be_bytes().to_vec();
    for command in [
        0xd9ffffff00000400u64, // back set, front unknown
        0xd9fffdff00000000,    // clear front
        0xd9fffbff00000000,    // clear back
        0xde00000008000000,    // external list
        0xd9fff9ff00000400,    // explicit back only
        0xdf00000000000000,    // end list
    ] {
        commands.extend(command.to_be_bytes());
        commands.extend(0x0600020400000000u64.to_be_bytes()); // one valid triangle
    }
    let mut sides = String::new();
    faces(&data, &commands, 4, 0, 0, |_, mode| {
        sides.push(mode.model_side())
    });
    assert_eq!(sides, "?BD?B?");
}

#[test]
fn geometry_mode_tracks_visible_triangles() {
    let mut data = [0u8; 48];
    data[17] = 1;
    data[35] = 1;
    let mut commands = Vec::new();
    for command in [
        0x0100300600000000u64, // load three vertices
        0x0500020400000000,
        0xfc1219ffff17fe3f, // texture times shade, including vertex alpha
        0xef182c3f0c184e50, // enable blending
        0xd9fffbff00000000, // clear backface culling
        0x0600020400000000, // second triangle is degenerate
        0xef182c3f00504a50, // translucent, no decal
        0x0500020400000000,
        0xef082c3f00552230, // return to opaque
        0xd9ffffff00000400, // restore culling
        0x0500020400000000,
    ] {
        commands.extend(command.to_be_bytes());
    }
    let mut modes = Vec::new();
    faces(&data, &commands, 4, 0, 0, |_, mode| {
        modes.push((mode.cull, mode.blend_shade(), mode.decal))
    });
    assert_eq!(
        modes,
        [
            (true, false, false),
            (false, true, true),
            (false, true, false),
            (true, false, false)
        ]
    );
}
// Decode the live culling stream and cached mesh in exactly the same
// triangle order, including shared bank 09 commands and skipped degenerates.
fn model_faces(
    rom: &[u8],
    data: &[u8],
    l: &Layout,
    emit: impl FnMut([(usize, usize, usize); 3], FaceMode),
) -> Result<usize> {
    let bank = l.bank;
    let other = l.shared.map(|e| asset(rom, 9, e)).transpose()?;
    let commands = &other.as_deref().unwrap_or(data)[l.start..l.start + l.size];
    let base = if l.shared.is_some() {
        u32be(data, 0)
    } else if bank == 9 && data[20] >> 4 == 8 {
        24
    } else {
        40
    };
    faces(data, commands, bank, base, l.start, emit);
    Ok(base)
}
fn model(
    rom: &[u8],
    payload: &[u8],
    layout: &Layout,
    layouts: &[Layout],
    images: &[Texture],
    dir: &Output,
) -> Result<String> {
    let l = layout;
    let bank = l.bank;
    let id = format!("{bank:02}-{:04}-{:02}", l.entry, l.segment);

    let data = if bank == 4 {
        segment(payload, l.segment)
    } else {
        payload
    };
    let mut corners = vec![];
    let base = model_faces(rom, data, l, |tri, _| corners.extend(tri))?;
    let joints = if bank == 1 {
        rig(data, 16)
    } else if base == 24 {
        rig(data, 8)
    } else {
        vec![]
    };
    let mut parts = vec![];
    let mut spans = l.parts.iter();
    let mut cursor = 0;
    for &(count, uv) in &l.runs {
        let end = cursor + count * 3;
        ensure!(end <= corners.len(), "face count {id}");
        let mut seen = HashMap::new();
        let mut vertices = vec![];
        let mut indices = vec![];
        for (i, &(v, m, n)) in corners[cursor..end].iter().enumerate() {
            let m = if joints.is_empty() { 0 } else { m };
            let normal = if n == 0 { 0x1000000 + i / 3 } else { n };
            indices.push(*seen.entry((v, m, normal)).or_insert_with(|| {
                let mut p = point(data, v);
                if !joints.is_empty() {
                    for (axis, offset) in p.iter_mut().zip(joints[m].global) {
                        *axis = float(*axis + offset)
                    }
                }
                let mut tex = [0.; 2];
                if let Some(u) = uv {
                    for k in 0..2 {
                        let shift = u[2 + k] as i32;
                        let scale = 2f64.powi(if shift > 10 { 16 - shift } else { -shift });
                        tex[k] = (signed(data, v + 8 + 2 * k) / 32. * u[k] * scale - u[4 + k] / 4.)
                            / u[6 + k];
                    }
                    tex[1] = 1. - tex[1]
                }
                vertices.push((
                    p[0],
                    p[1],
                    p[2],
                    float(tex[0]),
                    float(tex[1]),
                    data[v + 12],
                    data[v + 13],
                    data[v + 14],
                    m,
                ));
                vertices.len() - 1
            }));
        }
        let mut offset = 0;
        while offset < indices.len() {
            let &Span(n, color, image, wrap, texture) = spans.next().unwrap();
            let mut verts = vertices.clone();
            if !color {
                for v in &mut verts {
                    v.5 = 255;
                    v.6 = 255;
                    v.7 = 255
                }
            }
            parts.push(Part {
                vertices: verts,
                indices: indices[offset..offset + 3 * n].to_vec(),
                image: image.map_or("", |x| images[x].name.as_str()),
                wrap,
                texture,
            });
            offset += 3 * n;
        }
        cursor = end;
    }
    ensure!(
        cursor == corners.len() && spans.next().is_none(),
        "layout mismatch {id}"
    );
    let routed = if bank == 1 && l.segment == 0 && l.clips.is_empty() {
        routes::resolve(rom, l.entry, &joints, layouts)?
    } else {
        None
    };
    let (shared, names) = routed.unzip();
    if !l.clips.is_empty() {
        let anim = asset(rom, 2, l.entry)?;
        // A single character can have hundreds of clips and dominate a bank.
        l.clips
            .par_iter()
            .enumerate()
            .try_for_each(|(i, c)| clip(&anim, c, &joints, dir, &format!("{id}.{i}.json")))?;
    }
    dir.json(
        &format!("{id}.json"),
        Mesh {
            parts,
            joints: joints
                .iter()
                .map(|j| (j.parent, j.local, j.global.map(float)))
                .collect(),
            shared,
            clips: match &names {
                Some(names) => names.iter().map(String::as_str).collect(),
                None => l.clips.iter().map(|c| c.name.as_str()).collect(),
            },
        },
    )?;
    Ok(id)
}
fn decode(rom: &[u8], dir: &Output, progress: &Progress) -> Result<()> {
    let (models, images): (Vec<Layout>, Vec<Texture>) =
        serde_json::from_str(include_str!("us.json"))?;
    ensure!(
        models.len() == 1485 && images.len() == 3613,
        "Invalid layout"
    );
    progress(3, "Reading ROM textures".into())?;
    let keys = originals(rom, &images, dir)?;
    let mapping: BTreeMap<_, _> = images
        .iter()
        .zip(&keys)
        .map(|(t, k)| (&t.name, k))
        .collect();
    dir.json("imageHashes.json", mapping)?;
    let mut index: BTreeMap<&str, BTreeSet<String>> = BTreeMap::new();
    // Bank 04 stores many separate model segments in each compressed bundle.
    // Inflate each bundle once. Share the bytes across its segment workers.
    let done = std::sync::atomic::AtomicUsize::new(0);
    progress(15, "Decoding models".into())?;
    let ids = models
        .par_chunk_by(|a, b| a.bank == b.bank && a.entry == b.entry)
        .map(|group| -> Result<Vec<String>> {
            let payload = asset(rom, group[0].bank, group[0].entry)?;
            group
                .par_iter()
                .map(|layout| {
                    let id = model(rom, &payload, layout, &models, &images, dir)?;
                    let n = done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                    if n.is_multiple_of(160) {
                        progress(
                            15 + n * 39 / 1485,
                            format!("Decoding models · {n} of 1,485"),
                        )?
                    }
                    Ok(id)
                })
                .collect()
        })
        .collect::<Result<Vec<_>>>()?;
    for (id, l) in ids.into_iter().flatten().zip(&models) {
        for p in &l.parts {
            if let Some(i) = p.2 {
                for k in &keys[i] {
                    index.entry(k).or_default().insert(id.clone());
                }
            }
        }
    }
    dir.json("textures.json", index)?;
    dir.write("names.json", include_bytes!("names.json").to_vec())?;
    Ok(())
}
pub fn verified_rom(path: &Path) -> Result<Vec<u8>> {
    ensure!(
        path.metadata()?.len() == 67108864,
        "Choose an unmodified US retail ROM"
    );
    let mut rom = fs::read(path)?;
    let width = match rom.first() {
        Some(0x37) => 2,
        Some(0x40) => 4,
        _ => 1,
    };
    if width > 1 {
        for w in rom.chunks_exact_mut(width) {
            w.reverse()
        }
    }
    ensure!(
        sha1::Sha1::digest(&rom)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
            == US,
        "Choose an unmodified US retail ROM"
    );
    Ok(rom)
}
pub fn import(
    path: &Path,
    pack: Option<&Path>,
    cache: &Path,
    ram: Option<&Memory>,
    progress: &Progress,
) -> Result<(String, Option<String>, Studio)> {
    let rom = verified_rom(path)?;
    progress(1, "Source verified".into())?;
    fs::create_dir_all(cache)?;
    let tmp = tempfile::tempdir_in(cache)?;
    let base = cache.join(US);
    // Fresh and cached imports must yield identical, portable project keys.
    if ram.is_some() {
        ensure!(
            !base.exists() && !cache.join("archive.json").exists(),
            "Fresh session requires an empty directory"
        );
    }
    // The new indexes use only verified ROM bytes. Build them alongside
    // model decoding and archive verification, then wait for all three.
    progress(2, "Indexing scenes, events and audio".into())?;
    let ((models, pack), studio) = rayon::join(
        || {
            rayon::join(
                || -> Result<()> {
                    if !has_files(&base, &INDEXES) {
                        let dir = tmp.path().join("models");
                        fs::create_dir(&dir)?;
                        decode(
                            &rom,
                            &Output {
                                dir: &dir,
                                ram,
                                prefix: "",
                            },
                            progress,
                        )?;
                        publish_folder(&dir, cache, US, &INDEXES)?;
                    }
                    Ok(())
                },
                || pack.map(|path| pack::prepare(path, cache)).transpose(),
            )
        },
        || Studio::decode(&rom),
    );
    models?;
    progress(54, "Preparing texture layers".into())?;
    let (mut studio, mut index) = studio?;
    drop(rom);
    let loaded = pack?
        .map(|prepared| {
            pack::load(
                prepared,
                &Output {
                    dir: &base,
                    ram,
                    prefix: "",
                },
                cache,
                tmp.path(),
                progress,
            )
        })
        .transpose()?;
    if let Some(unusable) = loaded.as_ref().map(|p| p.unusable).filter(|n| *n > 0) {
        index.issues.push(format!(
            "HD texture pack: {unusable} matching images skipped (missing, damaged or too large)"
        ));
    }
    studio.index = serde_json::to_vec(&index)?;
    progress(98, "Opening models".into())?;
    Ok((US.into(), loaded.map(|p| p.key), studio))
}
#[test]
#[ignore = "requires a local US ROM and a disposable output folder"]
fn import_local() {
    let rom = std::env::var_os("TEST_ROM").unwrap();
    let pack = std::env::var_os("TEST_PACK");
    let dir = std::env::var_os("TEST_CACHE").unwrap();
    import(
        Path::new(&rom),
        pack.as_deref().map(Path::new),
        Path::new(&dir),
        None,
        &|_, s| {
            println!("{s}");
            Ok(())
        },
    )
    .unwrap();
}

pub fn additional_pack(
    path: &Path,
    cache: &Path,
    hashes: &[u8],
    progress: &Progress,
) -> Result<String> {
    fs::create_dir_all(cache)?;
    let temp = tempfile::tempdir_in(cache)?;
    let base = Output {
        dir: temp.path(),
        ram: None,
        prefix: "",
    };
    base.write("imageHashes.json", hashes.to_vec())?;
    let loaded = pack::load(
        pack::prepare(path, cache)?,
        &base,
        cache,
        temp.path(),
        progress,
    )?;
    Ok(loaded.key)
}
