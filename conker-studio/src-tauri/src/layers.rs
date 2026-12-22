// Pack paths are local preferences. Projects and headless requests identify
// enabled layers by content fingerprint in descending priority.
use super::*;
use anyhow::{ensure, Context, Result};
use std::collections::BTreeMap;

pub fn load(
    lib: &Library,
    path: &Path,
    cache: &Path,
    expected: Option<&str>,
    progress: &native::Progress,
) -> Result<Value> {
    let hashes = {
        let assets = lib.0.lock().unwrap();
        assets
            .memory
            .get("imageHashes.json")
            .cloned()
            .map(Ok)
            .unwrap_or_else(|| fs::read(assets.root.join("imageHashes.json")))?
    };
    let source = path.canonicalize()?;
    let id = native::additional_pack(path, cache, &hashes, progress)?;
    ensure!(
        expected.is_none_or(|key| key == id),
        "This pack changed. Link the original or add the changed file as a new layer."
    );
    let dir = cache.join(&id).canonicalize()?;
    let selected: std::collections::HashMap<String, String> =
        serde_json::from_slice(&fs::read(dir.join("selected.json"))?)?;
    let matches: Value = serde_json::from_slice(&fs::read(dir.join("matches.json"))?)?;
    let allowed: std::collections::HashMap<String, Vec<String>> = serde_json::from_slice(&hashes)?;
    let mut assets = lib.0.lock().unwrap();
    assets.inputs.insert(source);
    for (image, hash) in &selected {
        ensure!(
            Path::new(image).file_name() == Some(image.as_ref())
                && image.ends_with(".png")
                && allowed
                    .get(image)
                    .is_some_and(|hashes| hashes.contains(hash)),
            "Unrecognised image mapping"
        );
        assets
            .layers
            .insert(format!("layer-{id}-{image}"), dir.join(image));
    }
    Ok(
        json!({"id":id,"name":path.file_name().and_then(|s|s.to_str()).unwrap_or("RT64 pack"),"selected":selected,"matches":matches}),
    )
}

#[tauri::command]
pub async fn attach_pack(
    window: tauri::Window,
    lib: State<'_, Library>,
    id: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Manage pack sources in the main window".into());
    }
    let picked = if id.is_none() {
        let file = rfd::AsyncFileDialog::new()
            .set_title("Add a local RT64 v5 texture pack")
            .add_filter("Texture pack", &["rtz", "zip"])
            .pick_file()
            .await;
        let Some(file) = file else {
            return Ok(Value::Null);
        };
        Some(file.path().to_owned())
    } else {
        None
    };
    let lib = lib.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<Value> {
        let cache = dirs::cache_dir()
            .context("No cache")?
            .join("tools.cbfd.viewer/models-v3");
        let config = dirs::config_dir()
            .context("No preferences")?
            .join("tools.cbfd.viewer/layers.json");
        let mut paths: BTreeMap<String, PathBuf> = fs::read(&config)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let save = picked.is_some();
        let path = picked
            .or_else(|| paths.get(id.as_ref()?).cloned())
            .context("Locate the missing pack")?;
        let layer = load(&lib, &path, &cache, id.as_deref(), &|_, _| Ok(()))?;
        if save {
            paths.insert(layer["id"].as_str().unwrap().into(), path);
            fs::create_dir_all(config.parent().unwrap())?;
            projects::atomic(&config, &serde_json::to_vec(&paths)?, false)?;
        }
        Ok(layer)
    })
    .await
    .map_err(|_| "Pack import interrupted".to_owned())?
    .map_err(|error| error.to_string())
}
