use super::*;
use image::ImageDecoder;
use std::io::{Cursor, Seek, SeekFrom};
#[cfg(not(unix))]
use std::sync::Mutex;
// Each ZIP worker has its own cursor. Unix positional reads avoid a shared seek.
// Decompression and image transforms proceed independently.
#[derive(Clone)]
struct ArchiveReader<'a> {
    file: &'a fs::File,
    at: u64,
}
impl Read for ArchiveReader<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        #[cfg(unix)]
        let count = std::os::unix::fs::FileExt::read_at(self.file, buf, self.at)?;
        #[cfg(not(unix))]
        let count = {
            static LOCK: Mutex<()> = Mutex::new(());
            let _lock = LOCK.lock().unwrap();
            let mut file = self.file;
            file.seek(SeekFrom::Start(self.at))?;
            file.read(buf)?
        };
        self.at += count as u64;
        Ok(count)
    }
}
impl Seek for ArchiveReader<'_> {
    fn seek(&mut self, pos: SeekFrom) -> std::io::Result<u64> {
        self.at = match pos {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.at.checked_add_signed(n),
            SeekFrom::End(n) => self.file.metadata()?.len().checked_add_signed(n),
        }
        .ok_or(std::io::ErrorKind::InvalidInput)?;
        Ok(self.at)
    }
}

use zip::ZipArchive;
const LIMIT: u64 = 67108864;
const INDEXES: [&str; 2] = ["selected.json", "matches.json"];
fn files(dir: &Path, list: &mut Vec<std::path::PathBuf>) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_dir() {
            files(&entry.path(), list)?
        } else if kind.is_file()
            && entry.path().extension().is_some_and(|extension| {
                extension.eq_ignore_ascii_case("png") || extension.eq_ignore_ascii_case("json")
            })
        {
            list.push(entry.path())
        }
    }
    Ok(())
}
enum Source<'a> {
    Folder(&'a Path),
    Archive(ZipArchive<ArchiveReader<'a>>, String),
}
fn archive_source(file: &fs::File) -> Result<Source<'_>> {
    let zip = ZipArchive::new(ArchiveReader { file, at: 0 })?;
    // Packs may have a wrapper directory. Prefer the shortest manifest path.
    let mut prefix: Option<String> = None;
    for name in zip.file_names() {
        let name = name?;
        let Some(candidate) = name.strip_suffix("rt64.json") else {
            continue;
        };

        if (candidate.is_empty() || candidate.ends_with('/'))
            && prefix
                .as_ref()
                .is_none_or(|old| candidate.len() < old.len())
        {
            prefix = Some(candidate.to_owned());
        }
    }

    let prefix = prefix.ok_or_else(|| anyhow::anyhow!("Missing rt64.json"))?;
    Ok(Source::Archive(zip, prefix))
}

impl Source<'_> {
    fn read(&self, name: &str) -> Result<Vec<u8>> {
        let mut bytes = vec![];
        match self {
            Self::Folder(root) => {
                let path = root.join(name).canonicalize()?;
                ensure!(
                    path.starts_with(root) && path.is_file(),
                    "Invalid pack path"
                );
                fs::File::open(path)?
                    .take(LIMIT + 1)
                    .read_to_end(&mut bytes)?;
            }
            Self::Archive(zip, prefix) => {
                let mut zip = zip.clone();
                let mut entry = zip.by_name(&format!("{prefix}{name}"))?;
                ensure!(entry.size() <= LIMIT, "Oversized pack image");
                bytes.reserve_exact(entry.size() as usize + 1);
                entry.by_ref().take(LIMIT + 1).read_to_end(&mut bytes)?;
            }
        }
        ensure!(bytes.len() as u64 <= LIMIT, "Oversized pack file");
        Ok(bytes)
    }
}
// Reuse the content digest only on filesystems exposing subsecond Unix
// change times. ctime also catches edits that restore the old mtime.
#[cfg(unix)]
fn identity(meta: &fs::Metadata) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    if !meta.is_file() || meta.ctime_nsec() == 0 {
        return None;
    }
    Some(format!(
        "{}:{}:{}:{}:{}:{}:{}",
        meta.dev(),
        meta.ino(),
        meta.len(),
        meta.mtime(),
        meta.mtime_nsec(),
        meta.ctime(),
        meta.ctime_nsec()
    ))
}
#[cfg(not(unix))]
fn identity(_: &fs::Metadata) -> Option<String> {
    None
}

pub struct Prepared {
    path: std::path::PathBuf,
    file: Option<fs::File>,
    key: String,
    stamp: Option<String>,
    reused: bool,
}
fn remembered(cache: &Path, stamp: &str) -> Option<String> {
    let (prior, key): (String, String) =
        serde_json::from_slice(&fs::read(cache.join("archive.json")).ok()?).ok()?;
    (prior == stamp
        && key.len() == 64
        && key.bytes().all(|byte| byte.is_ascii_hexdigit())
        && has_files(&cache.join(&key), &INDEXES))
    .then_some(key)
}
pub fn prepare(path: &Path, cache: &Path) -> Result<Prepared> {
    let path = path.canonicalize()?;
    let mut stamp = None;
    let mut hash = Sha256::new();
    let file = if path.is_dir() {
        let mut list = vec![];
        files(&path, &mut list)?;
        list.sort();
        // Folder identity travels with the files, even after a move or unpack.
        hash.update(b"folder-v1");
        let mut buffer = vec![0; 1024 * 1024];
        for file in list {
            let relative = file
                .strip_prefix(&path)?
                .to_str()
                .ok_or_else(|| anyhow::anyhow!("Invalid pack filename"))?
                .replace(std::path::MAIN_SEPARATOR, "/");
            let mut input = fs::File::open(&file)?;
            let meta = input.metadata()?;
            hash.update((relative.len() as u64).to_le_bytes());
            hash.update(relative.as_bytes());
            hash.update(meta.len().to_le_bytes());
            loop {
                let count = input.read(&mut buffer)?;
                if count == 0 {
                    break;
                }
                hash.update(&buffer[..count]);
            }
            ensure!(
                identity(&input.metadata()?) == identity(&meta),
                "Pack changed during verification"
            );
        }
        None
    } else {
        let mut input = fs::File::open(&path)?;
        stamp = identity(&input.metadata()?);
        if let Some(key) = stamp.as_deref().and_then(|id| remembered(cache, id)) {
            return Ok(Prepared {
                path,
                file: Some(input),
                key,
                stamp,
                reused: true,
            });
        }
        let mut buffer = vec![0; 1024 * 1024];
        loop {
            let count = input.read(&mut buffer)?;
            if count == 0 {
                break;
            }
            hash.update(&buffer[..count]);
        }
        ensure!(
            identity(&input.metadata()?) == stamp,
            "Pack changed during verification"
        );
        Some(input)
    };
    let key = hash
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Ok(Prepared {
        path,
        file,
        key,
        stamp,
        reused: false,
    })
}
pub struct Loaded {
    pub key: String,
    // Distinct pack images that matched the game but could not be used.
    pub unusable: usize,
}
impl Loaded {
    // Caches written before this count existed have no record of it.
    fn cached(cache: &Path, key: String) -> Self {
        let unusable = fs::read(cache.join(&key).join("unusable.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or(0);
        Self { key, unusable }
    }
}
fn replacement(source: &Source, path: &str) -> Result<image::RgbaImage> {
    let data = source.read(path)?;
    let decoder = image::ImageReader::with_format(Cursor::new(&data), image::ImageFormat::Png)
        .into_decoder()?;
    let (width, height) = decoder.dimensions();
    ensure!(
        width as u64 * height as u64 <= 16777216,
        "Oversized pack image"
    );
    Ok(image::DynamicImage::from_decoder(decoder)?.into_rgba8())
}
pub fn load(
    prepared: Prepared,
    base: &Output,
    cache: &Path,
    tmp: &Path,
    progress: &Progress,
) -> Result<Loaded> {
    let Prepared {
        path,
        file,
        key,
        stamp,
        reused,
    } = prepared;
    if reused {
        progress(60, "Using verified HD cache".into())?;
        return Ok(Loaded::cached(cache, key));
    }
    let remember = || {
        if base.ram.is_some() {
            return;
        }
        if let Some(stamp) = &stamp {
            // Optional hint. A missing or malformed hint just costs a full hash.
            let temp = tmp.join("archive.json");
            if save(&temp, (stamp, &key)).is_ok() {
                let _ = fs::rename(temp, cache.join("archive.json"));
            }
        }
    };
    if has_files(&cache.join(&key), &INDEXES) {
        remember();
        return Ok(Loaded::cached(cache, key));
    }
    progress(55, "Checking HD texture pack".into())?;
    let source = if let Some(file) = &file {
        archive_source(file)?
    } else {
        Source::Folder(&path)
    };
    let database: serde_json::Value = serde_json::from_slice(&source.read("rt64.json")?)?;
    ensure!(
        database["configuration"]["hashVersion"]
            .as_u64()
            .unwrap_or(5)
            == 5,
        "Select an RT64 v5 pack"
    );
    let mut lookup = HashMap::new();
    for (priority, row) in database["textures"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Missing pack textures"))?
        .iter()
        .enumerate()
    {
        let Some(hash) = row["hashes"]["rt64"].as_str() else {
            continue;
        };
        let hash = hash.to_ascii_lowercase();
        if hash.len() != 16 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            continue;
        }
        let name = row["path"]
            .as_str()
            .filter(|path| !path.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("{hash}.png"));
        if name.to_ascii_lowercase().ends_with(".png") {
            let entry = lookup.entry(hash).or_insert((priority, String::new()));
            entry.1 = name;
        }
    }
    let mapping: BTreeMap<String, Vec<String>> =
        serde_json::from_slice(&base.read("imageHashes.json")?)?;
    let out = tmp.join("hd");
    fs::create_dir(&out)?;
    let target = Output {
        dir: &out,
        ram: base.ram,
        prefix: "hd/",
    };
    let mut selected = BTreeMap::new();
    let mut matches = BTreeMap::new();
    let mut unusable = BTreeSet::new();
    let mut items = mapping.iter().collect::<Vec<_>>();
    // Keep neighboring reads near each other in the archive, preserving
    // manifest priority within each image and sorted output indexes.
    if let Source::Archive(zip, prefix) = &source {
        items.sort_by_cached_key(|(_, keys)| {
            keys.iter()
                .filter_map(|key| lookup.get(key))
                .max_by_key(|(priority, _)| *priority)
                .and_then(|(_, path)| zip.index_for_name(&format!("{prefix}{path}")))
                .unwrap_or(usize::MAX)
        });
    }
    for (batch, chunk) in items.chunks(1024).enumerate() {
        progress(
            62 + batch * 1024 * 35 / items.len(),
            format!("Matching HD textures · {} of {}", batch * 1024, items.len()),
        )?;
        let results = chunk
            .par_iter()
            .map(|&(name, keys)| -> Result<_> {
                ensure!(
                    Path::new(name).file_name() == Some(name.as_ref()) && name.ends_with(".png"),
                    "Invalid image name"
                );
                let candidates: Vec<_> = keys
                    .iter()
                    .filter(|key| lookup.contains_key(*key))
                    .collect();
                let mut order = candidates.clone();
                order.sort_by_key(|key| lookup[*key].0);
                let mut skipped = vec![];
                for key in order.into_iter().rev() {
                    let path = lookup[key].1.as_str();
                    let Ok(mut rgba) = replacement(&source, path) else {
                        skipped.push(path);
                        continue;
                    };
                    let (width, height) = rgba.dimensions();
                    image::imageops::flip_vertical_in_place(&mut rgba);
                    png(&target, name, width as usize, height as usize, &rgba)?;
                    return Ok((Some((name, key, candidates)), skipped));
                }
                Ok((None, skipped))
            })
            .collect::<Result<Vec<_>>>()?;
        for (found, skipped) in results {
            unusable.extend(skipped);
            if let Some((name, key, keys)) = found {
                selected.insert(name, key);
                matches.insert(name, keys);
            }
        }
    }
    let unusable = unusable.len();
    ensure!(
        !selected.is_empty() || unusable == 0,
        "None of the {unusable} matching pack images could be read"
    );
    ensure!(!selected.is_empty(), "No matching RT64 v5 PNG replacements");
    target.json("unusable.json", unusable)?;
    target.json("selected.json", selected)?;
    target.json("matches.json", matches)?;
    if let Some(file) = file {
        ensure!(
            identity(&file.metadata()?) == stamp,
            "Pack changed during import"
        );
    }
    publish_folder(&out, cache, &key, &INDEXES)?;
    remember();
    Ok(Loaded { key, unusable })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archive_selects_the_shortest_manifest_path() -> Result<()> {
        use std::io::Write;
        use zip::write::SimpleFileOptions;
        for paths in [
            &["other-rt64.json"][..],
            &["outer/inner/rt64.json", "outer/rt64.json"],
            &["outer/rt64.json", "rt64.json"],
        ] {
            let mut writer = zip::ZipWriter::new(tempfile::tempfile()?);
            for path in paths {
                writer.start_file(*path, SimpleFileOptions::default())?;
                writer.write_all(path.as_bytes())?;
            }

            let file = writer.finish()?;
            if paths.len() == 1 {
                assert!(archive_source(&file).is_err());
            } else {
                assert_eq!(
                    archive_source(&file)?.read("rt64.json")?,
                    paths[1].as_bytes()
                );
            }
        }

        Ok(())
    }

    // A folder pack whose manifest maps each hash to one image path.
    fn write_pack(dir: &Path, images: &[(&str, &str)]) {
        let rows: Vec<_> = images
            .iter()
            .map(|(hash, path)| serde_json::json!({"hashes":{"rt64":hash},"path":path}))
            .collect();
        save(
            dir.join("rt64.json"),
            serde_json::json!({"configuration":{"hashVersion":5},"textures":rows}),
        )
        .unwrap();
    }

    #[test]
    fn unusable_images_are_counted_and_remembered() {
        let root = tempfile::tempdir().unwrap();
        let [pack, cache, base] = ["pack", "cache", "base"].map(|name| {
            let dir = root.path().join(name);
            fs::create_dir(&dir).unwrap();
            dir
        });
        let [good, broken, missing] = ["0000000000000001", "0000000000000002", "0000000000000003"];
        image::RgbaImage::new(2, 2)
            .save(pack.join("good.png"))
            .unwrap();
        fs::write(pack.join("broken.png"), b"not a PNG").unwrap();
        let images = [
            (good, "good.png"),
            (broken, "broken.png"),
            (missing, "missing.png"),
        ];
        write_pack(&pack, &images);
        // The broken image is preferred for a.png and is the only one for b.png.
        save(
            base.join("imageHashes.json"),
            serde_json::json!({"a.png":[good, broken],"b.png":[broken],"c.png":[missing]}),
        )
        .unwrap();
        let load_pack = || {
            let temp = tempfile::tempdir_in(&cache).unwrap();
            let base = Output {
                dir: &base,
                ram: None,
                prefix: "",
            };
            load(
                prepare(&pack, &cache).unwrap(),
                &base,
                &cache,
                temp.path(),
                &|_, _| Ok(()),
            )
        };
        let first = load_pack().unwrap();
        assert_eq!(first.unusable, 2);
        let folder = cache.join(&first.key);
        assert!(folder.join("a.png").is_file());
        assert!(!folder.join("b.png").exists());
        assert_eq!(load_pack().unwrap().unusable, 2);

        // A cache folder without its indexes is rebuilt in place.
        fs::remove_file(folder.join("matches.json")).unwrap();
        assert_eq!(load_pack().unwrap().unusable, 2);
        assert!(has_files(&folder, &INDEXES));

        // Older caches have no count.
        fs::remove_file(folder.join("unusable.json")).unwrap();
        assert_eq!(load_pack().unwrap().unusable, 0);

        write_pack(&pack, &images[1..]);
        let error = load_pack().err().unwrap().to_string();
        assert_eq!(error, "None of the 2 matching pack images could be read");
    }

    #[test]
    fn archive_digest_detects_changes() {
        let temporary = tempfile::tempdir().unwrap();
        let dir = temporary.path();
        let pack = dir.join("pack.rtz");
        fs::write(&pack, b"first").unwrap();
        let original = prepare(&pack, dir).unwrap();
        assert!(!original.reused);
        let folder = dir.join(&original.key);
        fs::create_dir(&folder).unwrap();
        for name in INDEXES {
            fs::write(folder.join(name), b"{}").unwrap();
        }
        let hint = dir.join("archive.json");
        if let Some(stamp) = original.stamp.as_ref() {
            save(&hint, (stamp, &original.key)).unwrap();
            assert!(prepare(&pack, dir).unwrap().reused);
            save(&hint, (stamp, "../outside")).unwrap();
            assert!(!prepare(&pack, dir).unwrap().reused);
            save(&hint, (stamp, &original.key)).unwrap();
        }
        let modified = pack.metadata().unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(&pack, b"other").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(&pack)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        let changed = prepare(&pack, dir).unwrap();
        assert!(!changed.reused);
        assert_ne!(changed.key, original.key);
        fs::write(hint, b"bad").unwrap();
        assert_eq!(prepare(&pack, dir).unwrap().key, changed.key);
    }
}

#[cfg(test)]
mod identity_tests {
    use super::*;
    #[test]
    fn moved_folder_preserves_identity_and_changes_are_detected() -> Result<()> {
        let root = tempfile::tempdir()?;
        let original = root.path().join("one");
        let moved = root.path().join("two");
        fs::create_dir(&original)?;
        fs::write(original.join("sample.png"), [1, 2, 3])?;
        let key = prepare(&original, root.path())?.key;
        fs::rename(&original, &moved)?;
        assert_eq!(key, prepare(&moved, root.path())?.key);
        fs::write(moved.join("sample.png"), [3, 2, 1])?;
        assert_ne!(key, prepare(&moved, root.path())?.key);
        Ok(())
    }
}
