#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod agents;
mod headless;
mod layers;
mod menus;
mod model_names;
mod native;
mod playtest;
mod projects;
mod sources;
mod texture_drafts;
mod windows;
use rayon::prelude::*;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    env, fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Instant,
};
use tauri::{ipc::Response, Manager, State};
#[derive(Default, Clone)]
struct Library(Arc<Mutex<Assets>>);
#[derive(Default)]
struct Assets {
    rom: Option<PathBuf>,
    inputs: HashSet<PathBuf>,
    studio: native::Studio,
    layers: HashMap<String, PathBuf>,
    catalogue: Vec<u8>,
    root: PathBuf,
    hd: Option<PathBuf>,
    allowed: HashSet<String>,
    memory: HashMap<String, Vec<u8>>,
}
#[derive(Deserialize)]
struct Model {
    parts: Vec<Part>,
    clips: Vec<String>,
    shared: Option<Shared>,
}
#[derive(Deserialize)]
struct Shared {
    archive: u8,
    slots: Vec<usize>,
}
#[derive(Deserialize)]
struct Part {
    #[serde(default)]
    vertices: Vec<serde::de::IgnoredAny>,
    image: Option<String>,
    texture: i64,
    indices: Vec<u32>,
}
fn stem(name: &str) -> bool {
    name.len() == 10
        && name.bytes().enumerate().all(|(index, byte)| {
            if index == 2 || index == 7 {
                byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        })
}
fn files(dir: &Path) -> impl Iterator<Item = String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
}
#[cfg(test)]
fn scan(root: PathBuf, state: Library) -> Result<Value, String> {
    let hd = root.join("hd");
    scan_with_hd(root, Some(hd), state, HashMap::new(), |_| {})
}
fn scan_with_hd(
    root: PathBuf,
    hd: Option<PathBuf>,
    state: Library,
    memory: HashMap<String, Vec<u8>>,
    update: impl Fn(usize),
) -> Result<Value, String> {
    let mut png: Vec<_> = memory
        .keys()
        .filter(|key| key.ends_with(".png"))
        .cloned()
        .collect();
    let mut allowed: HashSet<_> = png.iter().cloned().collect();
    for (prefix, base) in [("", Some(&root)), ("hd/", hd.as_ref())] {
        let Some(base) = base else { continue };
        if !prefix.is_empty() && root.join("hd").is_symlink() {
            continue;
        }
        for file in files(base).filter(|name| name.ends_with(".png")) {
            let key = format!("{prefix}{file}");
            allowed.insert(key.clone());
            png.push(key);
        }
    }
    let read = |name: &str| {
        memory
            .get(name)
            .cloned()
            .or_else(|| fs::read(root.join(name)).ok())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .unwrap_or(json!({}))
    };
    let names = read("names.json");
    let mut items = json!({});
    let mut problems = Vec::new();
    // Read mesh summaries concurrently. Keep directory order and merge on one thread.
    let mut model_names: Vec<_> = files(&root)
        .chain(memory.keys().cloned())
        .filter(|name| name.strip_suffix(".json").is_some_and(stem))
        .collect();
    model_names.sort_unstable();
    png.sort_unstable();
    let summaries: Vec<_> = model_names
        .par_iter()
        .map(|name| {
            if let Some(bytes) = memory.get(name) {
                return serde_json::from_slice::<Model>(bytes).ok();
            }
            let bytes = fs::read(root.join(name)).ok()?;
            serde_json::from_slice::<Model>(&bytes).ok()
        })
        .collect();
    for (name, summary) in model_names.into_iter().zip(summaries) {
        let Some(model) = summary else {
            problems.push(name);
            continue;
        };
        let id = &name[..10];
        if model.parts.is_empty() {
            continue;
        }
        if items.as_object().unwrap().len().is_multiple_of(25) {
            update(items.as_object().unwrap().len())
        }
        allowed.insert(name.clone());
        let table = model
            .shared
            .as_ref()
            .and_then(|shared| native::shared_table(id, shared.archive))
            .or_else(|| matches!(id, "01-0024-00" | "01-0030-00").then_some(21));
        let clips: Vec<_> = if let Some(shared) = model.shared {
            shared
                .slots
                .iter()
                .map(|slot| format!("01-{:04}-00.{slot}.json", shared.archive))
                .collect()
        } else {
            (0..model.clips.len())
                .map(|slot| format!("{id}.{slot}.json"))
                .collect()
        };
        allowed.extend(clips.iter().cloned());
        let images = model.parts.iter().filter_map(|part| part.image.as_ref());
        items[id] = json!({"name":names[id].as_str().unwrap_or("Unnamed"),"model":name,"total":clips.len(),"clips":clips,"linked":images.clone().count(),"hd":images.filter(|s|allowed.contains(&format!("hd/{s}"))).count(),"tris":model.parts.iter().map(|p|p.indices.len()/3).sum::<usize>(),"tex":model.parts.iter().map(|p|p.texture).collect::<BTreeSet<_>>()});
        items[id]["vertexCounts"] = json!(model
            .parts
            .iter()
            .map(|part| part.vertices.len())
            .collect::<Vec<_>>());
        items[id]["routes"] = json!(model.clips);
        items[id]["materials"] = json!(model
            .parts
            .iter()
            .map(|part| &part.image)
            .collect::<Vec<_>>());
        if let Some(table) = table {
            items[id]["routeTable"] = json!(table);
        }
    }
    if items.as_object().unwrap().is_empty() {
        return Err("No models were found in the local cache.".into());
    }
    model_names::apply(&mut items);
    let mut data = json!({"items":items,"png":png,"index":read("textures.json"),"imageHashes":{},"benchmark":env::var_os("VIEWER_BENCH").is_some()});
    if let Some(folder) = &hd {
        let hd_read = |key: &str| {
            memory
                .get(&format!("hd/{key}"))
                .cloned()
                .or_else(|| fs::read(folder.join(key)).ok())
        };
        if let Some(matches) = hd_read("matches.json") {
            data["imageHashes"] =
                serde_json::from_slice(&matches).map_err(|_| "Invalid pack index")?;
            data["selected"] =
                serde_json::from_slice(&hd_read("selected.json").unwrap_or_default())
                    .unwrap_or_default();
        } else {
            data["imageHashes"] = read("imageHashes.json");
        }
    }
    data["hashes"] = read("imageHashes.json");
    data["problems"] = json!(problems);
    data["sourceId"] = json!(root.file_name().and_then(|name| name.to_str()));
    data["packId"] = json!(hd.as_ref().and_then(|folder| folder.file_name()?.to_str()));
    *state.0.lock().unwrap() = Assets {
        rom: None,
        inputs: Default::default(),
        studio: Default::default(),
        layers: Default::default(),
        catalogue: Vec::new(),
        root,
        allowed,
        hd,
        memory,
    };
    Ok(data)
}
#[tauri::command]
async fn catalog(
    window: tauri::Window,
    fresh: bool,
    app: tauri::AppHandle,
    state: State<'_, Library>,
) -> Result<Response, String> {
    if window.label() != "main" {
        let loaded = state.0.lock().unwrap();
        if loaded.catalogue.is_empty() {
            return Err("Open a source in the main window".into());
        }
        return Ok(Response::new(loaded.catalogue.clone()));
    }
    if app.webview_windows().len() > 1 {
        return Err("Close the other views before switching source".into());
    }
    if env::var_os("VIEWER_FRESH").is_some() || env::var_os("VIEWER_BENCH").is_some() {
        println!(
            "{}ms WebView request",
            app.state::<Instant>().elapsed().as_millis()
        )
    }
    let lib = state.inner().clone();
    // Use the same binary IPC path as assets. Avoid embedding the entire
    // catalog in a JavaScript callback for the WebView to parse as code.
    tauri::async_runtime::spawn_blocking(move || {
        let data = sources::catalog(&app, lib, fresh)?;
        if env::var_os("VIEWER_FRESH").is_some() || env::var_os("VIEWER_BENCH").is_some() {
            println!(
                "{}ms Catalog ready",
                app.state::<Instant>().elapsed().as_millis()
            )
        }
        serde_json::to_vec(&data)
            .map(Response::new)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|_| "Import failed")?
}
#[tauri::command]
async fn asset(key: String, state: State<'_, Library>) -> Result<Response, String> {
    let path = {
        let guard = state.0.lock().unwrap();
        if key == "studio.json" {
            return Ok(Response::new(guard.studio.index.clone()));
        }
        if let Some(bytes) = guard.studio.files.get(&key) {
            return Ok(Response::new(bytes.clone()));
        }
        if let Some(png) = guard.studio.picture(&key) {
            return png.map(Response::new).map_err(|error| error.to_string());
        }
        if let Some(path) = guard.layers.get(&key) {
            path.clone()
        } else {
            if !guard.allowed.contains(&key) {
                return Err("Unknown asset".into());
            }
            if let Some(bytes) = guard.memory.get(&key) {
                return Ok(Response::new(bytes.clone()));
            }
            if let Some(name) = key.strip_prefix("hd/") {
                guard.hd.as_ref().ok_or("No HD pack")?.join(name)
            } else {
                guard.root.join(key)
            }
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        if path.canonicalize().ok().as_ref() != Some(&path) {
            return Err("Invalid library file".into());
        }
        fs::read(path)
            .map(Response::new)
            .map_err(|_| "Unable to read file".into())
    })
    .await
    .map_err(|_| "Read failed")?
}
#[tauri::command]
fn report(message: String, state: State<Instant>) -> f64 {
    if env::var_os("VIEWER_BENCH").is_some() || env::var_os("VIEWER_FRESH").is_some() {
        println!("{}ms {message}", state.elapsed().as_millis())
    }
    state.elapsed().as_secs_f64()
}
// Resolve the destination's parent too, so choosing an alias of a source
// folder in a save dialog cannot modify the selected pack.
impl Library {
    fn allow_output(&self, path: &Path) -> anyhow::Result<()> {
        use anyhow::{ensure, Context};
        ensure!(!path.is_symlink(), "Choose a regular destination");
        let target = if path.try_exists()? {
            path.canonicalize()?
        } else {
            path.parent()
                .context("Missing destination directory")?
                .canonicalize()?
                .join(path.file_name().context("Choose a file")?)
        };
        let assets = self.0.lock().unwrap();
        for source in assets.inputs.iter().chain(assets.rom.iter()) {
            ensure!(
                !target.starts_with(source),
                "Choose a location outside the source ROM and texture packs"
            );
        }
        Ok(())
    }
}
#[cfg(test)]
#[test]
fn protect_sources() -> anyhow::Result<()> {
    let dir = tempfile::tempdir()?;
    let root = dir.path().canonicalize()?;
    let lib = Library::default();
    let zip = root.join("source.zip");
    let pack = root.join("folder");
    fs::write(&zip, [])?;
    fs::create_dir(&pack)?;
    lib.0
        .lock()
        .unwrap()
        .inputs
        .extend([zip.clone(), pack.clone()]);
    assert!(lib.allow_output(&zip).is_err());
    assert!(lib.allow_output(&pack.join("preview.png")).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&pack, root.join("alias"))?;
        assert!(lib.allow_output(&root.join("alias/preview.png")).is_err());
    }
    lib.allow_output(&root.join("source.zip-copy.zip"))?;
    Ok(())
}
#[tauri::command]
async fn save_review(data: String, lib: State<'_, Library>) -> Result<(), String> {
    if let Some(file) = rfd::AsyncFileDialog::new()
        .set_file_name("model-name-proposals.json")
        .add_filter("JSON", &["json"])
        .save_file()
        .await
    {
        if file
            .path()
            .extension()
            .and_then(|extension| extension.to_str())
            != Some("json")
        {
            return Err("Choose a .json file".into());
        }
        lib.allow_output(file.path())
            .map_err(|error| error.to_string())?;
        projects::atomic(file.path(), data.as_bytes(), false).map_err(|error| error.to_string())?;
    }
    Ok(())
}
#[tauri::command]
async fn save_export(
    request: tauri::ipc::Request<'_>,
    lib: State<'_, Library>,
) -> Result<bool, String> {
    let filename = request
        .headers()
        .get("x-filename")
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing file name")?;
    if filename.len() > 128
        || !filename
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte))
    {
        return Err("Invalid file name".into());
    }
    let extension = filename.rsplit('.').next().unwrap_or_default();
    if !matches!(
        extension,
        "glb" | "zip" | "png" | "wav" | "rtz" | "nrm" | "json"
    ) {
        return Err("Invalid file type".into());
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Invalid export".into());
    };
    let Some(path) = rfd::AsyncFileDialog::new()
        .set_file_name(filename)
        .add_filter(extension, &[extension])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    if path
        .path()
        .extension()
        .and_then(|extension| extension.to_str())
        != Some(extension)
    {
        return Err(format!("Choose a .{extension} file"));
    }
    lib.allow_output(path.path())
        .map_err(|error| error.to_string())?;
    // Packages only go to new files, so a build never replaces an installed mod.
    let is_package = matches!(extension, "rtz" | "nrm");
    projects::atomic(path.path(), bytes, is_package).map_err(|error| error.to_string())?;
    if is_package && fs::read(path.path()).ok().as_ref() != Some(bytes) {
        return Err("Archive read-back failed".into());
    }
    Ok(true)
}
fn main() {
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--save-project")) {
        if let Err(error) = projects::headless_save() {
            eprintln!("{error}");
            std::process::exit(1)
        }
        return;
    }
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--catalogue")) {
        if let Err(error) = headless::run() {
            eprintln!("Catalogue unavailable: {error}");
            std::process::exit(1)
        }
        return;
    }
    let clock = Instant::now();
    let context = tauri::generate_context!();
    let lib = Library::default();
    let session = Arc::new(sources::Session::new(&context.config().identifier));
    #[cfg(not(target_os = "linux"))]
    sources::start(&session, lib.clone());
    tauri::Builder::default()
        .menu(menus::build)
        .on_menu_event(menus::dispatch)
        .manage(playtest::Playtest::default())
        .manage(agents::Agents::default())
        .manage(windows::Views::default())
        .manage(projects::Projects::default())
        .manage(texture_drafts::TextureDrafts::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                windows::closed(window)
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && windows::request_close(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .manage(clock)
        .manage(session)
        .manage(lib)
        .invoke_handler(tauri::generate_handler![
            layers::attach_pack,
            texture_drafts::texture_draft,
            texture_drafts::save_texture_draft,
            projects::project_file,
            projects::finish_close,
            playtest::choose_runtime,
            playtest::test_start,
            playtest::test_state,
            playtest::test_stop,
            agents::grant_agent,
            agents::agent_reply,
            windows::open_view,
            windows::set_title,
            windows::join_views,
            windows::post_view,
            windows::recover_views,
            sources::cancel_import,
            sources::sources,
            sources::package_folder,
            sources::progress,
            catalog,
            asset,
            report,
            save_export,
            save_review
        ])
        .build(context)
        .expect("Viewer startup failed")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                ref api,
                code: None,
                ..
            } = event
            {
                if windows::request_close(app) {
                    api.prevent_exit();
                }
            }
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<agents::Agents>().revoke();
                app.state::<playtest::Playtest>().stop();
                sources::close_temporary(app);
                texture_drafts::close(&app.state());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn model_ids_require_segment_and_exclude_tracks() {
        assert!(stem("04-0000-13"));
        for bad in ["04-0000", "01-0000-00.2", "01-0000-0a", "../0000-00"] {
            assert!(!stem(bad))
        }
    }
    #[test]
    fn shared_tracks_can_use_different_tables() {
        let dir = tempfile::tempdir().unwrap();
        for (id, archive) in [("01-0059-00", 0), ("01-0128-00", 0), ("01-0122-00", 90)] {
            let model = json!({
                "parts": [{"texture": 1, "indices": [0, 1, 2]}],
                "clips": ["example"],
                "shared": {"archive": archive, "slots": [3]}
            });
            fs::write(dir.path().join(format!("{id}.json")), model.to_string()).unwrap();
        }
        let data = scan(dir.path().to_owned(), Library::default()).unwrap();
        let items = &data["items"];
        assert_eq!(items["01-0059-00"]["clips"], items["01-0128-00"]["clips"]);
        assert_eq!(items["01-0059-00"]["routeTable"], 0);
        assert_eq!(items["01-0128-00"]["routeTable"], 128);
        assert!(items["01-0122-00"].get("routeTable").is_none());
    }
    #[test]
    fn catalog_keeps_track_indices_and_hd_coverage() {
        let dir = env::temp_dir().join(format!("viewer-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::create_dir(dir.join("hd")).unwrap();
        fs::write(dir.join("hd/a.png"), []).unwrap();
        fs::write(dir.join("01-0000-01.json"),r#"{"parts":[{"image":"a.png","texture":5,"indices":[0,1,2]},{"image":"b.png","texture":9,"indices":[0,1,2]}],"clips":["a","b"]}"#).unwrap();
        let state = Library::default();
        let data = scan(dir.clone(), state.clone()).unwrap();
        let item = &data["items"]["01-0000-01"];
        assert_eq!(item["hd"], 1);
        assert_eq!(item["linked"], 2);
        assert_eq!(item["tris"], 2);
        assert_eq!(item["clips"][1], "01-0000-01.1.json");
        assert!(!state
            .0
            .lock()
            .unwrap()
            .allowed
            .contains("01-0000-01.2.json"));
        fs::remove_dir_all(dir).unwrap();
    }
}

#[cfg(test)]
#[test]
#[ignore = "requires TEST_ROM and an empty TEST_CACHE for a full temporary import"]
fn fresh_library() {
    let dir = PathBuf::from(env::var_os("TEST_CACHE").unwrap());
    fs::create_dir(&dir).unwrap();
    let rom = PathBuf::from(env::var_os("TEST_ROM").unwrap());
    let pack = env::var_os("TEST_PACK").map(PathBuf::from);
    let ram = native::Memory::default();
    let (base, hd, _) =
        native::import(&rom, pack.as_deref(), &dir, Some(&ram), &|_, _| Ok(())).unwrap();
    let root = dir.join(base);
    let folder = hd.map(|name| dir.join(name));
    let state = Library::default();
    let data = scan_with_hd(
        root.clone(),
        folder.clone(),
        state.clone(),
        ram.finish(),
        |_| {},
    )
    .unwrap();
    let items = data["items"].as_object().unwrap();
    assert_eq!(items.len(), 1485);
    assert_eq!(
        items
            .values()
            .filter(|item| item["name"] != "Unnamed")
            .count(),
        812
    );
    assert_eq!(
        items
            .values()
            .filter(|item| item["galleryId"].is_string())
            .count(),
        584
    );
    assert_eq!(items["03-0086-00"]["name"], "Sniper Rifle");
    assert_eq!(items["03-0036-00"]["name"], "Unnamed");
    assert_eq!(items["03-0036-00"]["nameHint"], "Low square base");
    let assets = state.0.lock().unwrap();
    println!(
        "{} resident files, {} bytes",
        assets.memory.len(),
        assets.memory.values().map(Vec::len).sum::<usize>()
    );
    // Copy the completed bytes only after the in-memory catalog is ready.
    for (key, bytes) in &assets.memory {
        let path = if let Some(name) = key.strip_prefix("hd/") {
            folder.as_ref().unwrap().join(name)
        } else {
            root.join(key)
        };
        assert!(!path.exists());
        fs::write(path, bytes).unwrap();
    }
    let disk = Library::default();
    let scanned = scan_with_hd(root, folder, disk.clone(), HashMap::new(), |_| {}).unwrap();
    assert_eq!(data, scanned);
    assert_eq!(assets.allowed, disk.0.lock().unwrap().allowed);
}
