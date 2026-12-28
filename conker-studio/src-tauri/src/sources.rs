use super::*;
use serde::Serialize;
use tauri::Manager;

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct Sources {
    rom: Option<PathBuf>,
    pack: Option<PathBuf>,
    original: bool,
}

#[derive(Default)]
pub struct Session {
    identifier: String,
    #[cfg(target_os = "linux")]
    graphics_startup: std::sync::Once,
    draft: Mutex<Sources>,
    startup: Mutex<Option<std::thread::JoinHandle<Result<Value, String>>>>,
    status: Mutex<String>,
    active: Mutex<bool>,
    cancelled: std::sync::atomic::AtomicBool,
    temporary: Mutex<Option<tempfile::TempDir>>,
    launched: Mutex<bool>,
}

// The platform event loop can exit without dropping managed state.
pub fn close_temporary(app: &tauri::AppHandle) {
    let temp = app.state::<Arc<Session>>().temporary.lock().unwrap().take();
    if let Some(dir) = temp {
        if dir.close().is_err() {
            eprintln!("Could not remove temporary viewer import");
        }
    }
}

impl Session {
    pub fn new(identifier: &str) -> Self {
        Self {
            identifier: identifier.into(),
            ..Self::default()
        }
    }
    fn config(&self) -> Result<PathBuf, String> {
        Ok(dirs::config_dir()
            .ok_or("Missing configuration directory")?
            .join(&self.identifier)
            .join("sources.json"))
    }
}
fn discover(mut saved: Sources, roots: &[PathBuf]) -> Sources {
    if !saved.rom.as_ref().is_some_and(|path| path.is_file()) {
        saved.rom = roots
            .iter()
            .map(|root| root.join("conker_us.z64"))
            .find(|path| path.is_file())
    }
    if saved.original {
        saved.pack = None
    } else if !saved
        .pack
        .as_ref()
        .is_some_and(|path| path.is_file() || path.join("rt64.json").is_file())
    {
        saved.pack = None;
        for root in roots {
            let mut packs = Vec::new();
            for dir in ["texture_packs", "mods"] {
                packs = fs::read_dir(root.join(dir))
                    .into_iter()
                    .flatten()
                    .flatten()
                    .map(|entry| entry.path())
                    .filter(|path| {
                        if path
                            .file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .starts_with('.')
                        {
                            return false;
                        }
                        let extension = path
                            .extension()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .to_ascii_lowercase();
                        (path.is_file()
                            && (extension == "rtz" || dir == "texture_packs" && extension == "zip"))
                            || dir == "texture_packs" && path.join("rt64.json").is_file()
                    })
                    .collect();
                if !packs.is_empty() {
                    break;
                }
            }
            if !packs.is_empty() {
                packs.sort();
                if packs.len() == 1 {
                    saved.pack = packs.pop()
                } else {
                    saved.pack = packs
                        .into_iter()
                        .find(|path| path.file_name().unwrap_or_default() == "conkers-hd.rtz")
                }
                break;
            }
        }
    }
    saved
}

// Recomp's normal data folder, used when it runs without a launcher.
fn recomp_data() -> Option<PathBuf> {
    Some(dirs::data_local_dir()?.join("ConkersBadFurDayRecompiled/conker-recomp-data"))
}

// Only shown to the user. Studio never writes to this folder.
#[tauri::command]
pub fn package_folder(target: &str) -> Result<PathBuf, String> {
    let folder = match target {
        "rtz" => "texture_packs",
        "nrm" => "mods",
        _ => return Err("Unknown package type".into()),
    };
    Ok(recomp_data().ok_or("Missing data directory")?.join(folder))
}

fn defaults(session: &Session) -> Result<Sources, String> {
    let saved = fs::read(session.config()?)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let mut roots = Vec::new();
    if let Some(dir) = recomp_data() {
        roots.push(dir)
    }
    if let Ok(dir) = env::current_dir() {
        roots.push(dir.join("conker-recomp-data"))
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            roots.push(dir.join("conker-recomp-data"))
        }
    }
    Ok(discover(saved, &roots))
}

// Start exactly the automatic selection the picker would open. An incomplete
// selection still waits for the user. The first catalog request joins this job.
pub fn start(state: &Arc<Session>, lib: Library) {
    let Ok(input) = defaults(state) else { return };
    if input.rom.is_none() || (!input.original && input.pack.is_none()) {
        return;
    }

    *state.draft.lock().unwrap() = input;
    let handle = state.clone();
    *state.startup.lock().unwrap() = std::thread::Builder::new()
        .name("viewer-startup".into())
        .spawn(move || import(&handle, lib, false))
        .ok();
}

pub fn catalog(app: &tauri::AppHandle, lib: Library, fresh: bool) -> Result<Value, String> {
    let task = app.state::<Arc<Session>>().startup.lock().unwrap().take();
    if let Some(task) = task {
        let result = task.join().map_err(|_| "Startup import failed")?;
        if !fresh {
            return result;
        }
    }
    import(&app.state::<Arc<Session>>(), lib, fresh)
}

#[cfg(any(target_os = "linux", test))]
fn needs_software_retry(webgl2: Option<bool>, user_override: bool) -> bool {
    webgl2 == Some(false) && !user_override
}

#[cfg(target_os = "linux")]
fn start_linux(state: &Arc<Session>, window: &tauri::Window, webgl2: Option<bool>) {
    use std::os::unix::process::CommandExt;

    // Only the initial main window can retry, before any import or project.
    // exec keeps the launcher PID and sets Mesa's override only for this app.
    if window.label() != "main" {
        return;
    }
    state.graphics_startup.call_once(|| {
        if needs_software_retry(webgl2, env::var_os("LIBGL_ALWAYS_SOFTWARE").is_some()) {
            eprintln!("WebGL 2 unavailable. Retrying Studio with Mesa software rendering.");
            let error = std::process::Command::new("/proc/self/exe")
                .args(env::args_os().skip(1))
                .env("LIBGL_ALWAYS_SOFTWARE", "1")
                .exec();
            eprintln!("Could not restart Studio: {error}");
        }
        start(state, window.state::<Library>().inner().clone());
    });
}

#[tauri::command]
pub async fn sources(
    state: State<'_, Arc<Session>>,
    window: tauri::Window,
    action: String,
    webgl2: Option<bool>,
) -> Result<Value, String> {
    #[cfg(not(target_os = "linux"))]
    let _ = (window, webgl2);
    if action == "reset" {
        #[cfg(target_os = "linux")]
        start_linux(&state, &window, webgl2);
        if state.startup.lock().unwrap().is_none() {
            *state.draft.lock().unwrap() = defaults(&state)?;
        }
    } else if action == "original" {
        let mut draft = state.draft.lock().unwrap();
        draft.pack = None;
        draft.original = true;
    } else {
        let dialog = rfd::AsyncFileDialog::new();
        let picked = match action.as_str() {
            "rom" => {
                dialog
                    .set_title("Choose a US retail ROM")
                    .add_filter("Nintendo 64", &["z64", "v64", "n64"])
                    .pick_file()
                    .await
            }
            "pack" => {
                dialog
                    .set_title("Choose an RT64 texture pack")
                    .add_filter("Texture packs", &["rtz", "zip", "json"])
                    .pick_file()
                    .await
            }
            "folder" => {
                dialog
                    .set_title("Choose a folder containing rt64.json")
                    .pick_folder()
                    .await
            }
            _ => return Err("Unknown source action".into()),
        };
        if let Some(file) = picked {
            let mut path = file.path().to_owned();
            let mut draft = state.draft.lock().unwrap();
            if action == "rom" {
                draft.rom = Some(path)
            } else {
                if path.file_name().is_some_and(|name| name == "rt64.json") {
                    path.pop();
                }
                draft.pack = Some(path);
                draft.original = false;
            }
        }
    }
    let draft = state.draft.lock().unwrap();
    let name = |path: &PathBuf| {
        path.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    };
    Ok(
        json!({"rom":draft.rom.as_ref().map(name),"pack":draft.pack.as_ref().map(name),"original":draft.original}),
    )
}

#[tauri::command]
pub fn progress(state: State<Arc<Session>>) -> String {
    state.status.lock().unwrap().clone()
}

#[tauri::command]
pub fn cancel_import(state: State<Arc<Session>>) {
    state
        .cancelled
        .store(true, std::sync::atomic::Ordering::Release)
}
fn import(session: &Session, lib: Library, fresh: bool) -> Result<Value, String> {
    let mut active = session.active.lock().unwrap();
    if *active {
        return Err("Import already running".into());
    }
    session
        .cancelled
        .store(false, std::sync::atomic::Ordering::Release);
    *active = true;
    drop(active);
    let first = !std::mem::replace(&mut *session.launched.lock().unwrap(), true);
    let result = load(
        lib,
        session,
        fresh || (first && env::var_os("VIEWER_FRESH").is_some()),
    );
    *session.active.lock().unwrap() = false;
    result
}

fn load(lib: Library, session: &Session, fresh: bool) -> Result<Value, String> {
    let input = session.draft.lock().unwrap().clone();

    let rom = input.rom.as_ref().ok_or("Choose a ROM")?;
    if !input.original && input.pack.is_none() {
        return Err("Choose an HD pack or use original textures".into());
    }
    let temporary = if fresh {
        Some(
            tempfile::Builder::new()
                .prefix("viewer-import-")
                .tempdir()
                .map_err(|_| "Cannot create temporary import folder")?,
        )
    } else {
        None
    };
    let cache = if let Some(temp) = &temporary {
        temp.path().to_owned()
    } else {
        dirs::cache_dir()
            .ok_or("Missing cache directory")?
            .join(&session.identifier)
            .join("models-v3")
    };
    *session.status.lock().unwrap() = "Checking US ROM…".into();
    let begin = Instant::now();
    let cancelled = || session.cancelled.load(std::sync::atomic::Ordering::Acquire);
    let ram = fresh.then(crate::native::Memory::default);
    let (base, hd, mut studio) = crate::native::import(
        rom,
        input.pack.as_deref(),
        &cache,
        ram.as_ref(),
        &|done, message| {
            anyhow::ensure!(
                !cancelled(),
                "Import cancelled. Your previous library is unchanged."
            );
            if fresh || env::var_os("VIEWER_BENCH").is_some() {
                println!("{}ms {message}", begin.elapsed().as_millis());
            }
            *session.status.lock().unwrap() = format!("{:.3}|5|{message}", done as f64 / 20.);
            Ok(())
        },
    )
    .map_err(|error| format!("Import failed. {error}"))?;
    let start = 98;
    let folder = |name: String| {
        cache
            .join(name)
            .canonicalize()
            .map_err(|_| "Cache unavailable".to_string())
    };
    if cancelled() {
        return Err("Import cancelled. Your previous library is unchanged.".into());
    }
    let candidate = Library::default();
    let mut data = scan_with_hd(
        folder(base)?,
        hd.map(folder).transpose()?,
        candidate.clone(),
        ram.map(crate::native::Memory::finish).unwrap_or_default(),
        |count| {
            let percent = start + (99 - start) * count / 1485;
            *session.status.lock().unwrap() =
                format!("{percent}|100|Indexing models · {count} of 1,485");
        },
    )?;
    if fresh || env::var_os("VIEWER_BENCH").is_some() {
        println!("{}ms Catalog scanned", begin.elapsed().as_millis());
    }
    if cancelled() {
        return Err("Import cancelled. Your previous library is unchanged.".into());
    }
    let rom_path = rom.canonicalize().map_err(|_| "ROM moved during import")?;
    let pack_path = input
        .pack
        .as_deref()
        .map(Path::canonicalize)
        .transpose()
        .map_err(|_| "Pack moved during import")?;
    data["fresh"] = json!(fresh);
    let path = session.config()?;
    fs::create_dir_all(path.parent().unwrap())
        .and_then(|_| {
            projects::atomic(&path, &serde_json::to_vec(&input).unwrap(), false)
                .map_err(std::io::Error::other)
        })
        .map_err(|_| "Could not remember source selections")?;
    data["source"] = json!(input
        .pack
        .as_ref()
        .and_then(|path| path.file_name())
        .map(|name| name.to_string_lossy())
        .unwrap_or("Original textures".into()));
    let mut next = std::mem::take(&mut *candidate.0.lock().unwrap());
    next.rom = Some(rom_path);
    next.inputs.extend(pack_path);
    data["modelCulling"] = json!(std::mem::take(&mut studio.model_culling));
    next.studio = studio;
    next.catalogue = serde_json::to_vec(&data).map_err(|error| error.to_string())?;
    *lib.0.lock().unwrap() = next;
    *session.temporary.lock().unwrap() = temporary;
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn software_retry_requires_a_failed_context_and_no_override() {
        assert!(needs_software_retry(Some(false), false));
        assert!(!needs_software_retry(Some(true), false));
        assert!(!needs_software_retry(None, false));
        assert!(!needs_software_retry(Some(false), true));
    }

    #[test]
    #[ignore = "Requires TEST_ROM. Copies and moves only a disposable source."]
    fn isolated_switch_cancel_and_relink() {
        let dir = tempfile::tempdir().unwrap();
        let session = Session::new(dir.path().to_str().unwrap());
        let source = dir.path().join("test.z64");
        let moved = dir.path().join("moved.z64");
        let bad = dir.path().join("bad.z64");
        let lib = Library::default();
        fs::copy(env::var_os("TEST_ROM").unwrap(), &source).unwrap();
        let set = |path: &Path| {
            *session.draft.lock().unwrap() = Sources {
                rom: Some(path.to_owned()),
                pack: None,
                original: true,
            }
        };
        set(&source);
        let before = import(&session, lib.clone(), true).unwrap();
        let path = session.config().unwrap();
        assert!(path.starts_with(dir.path()));
        let config = fs::read(&path).unwrap();
        let old = lib.0.lock().unwrap().catalogue.clone();
        fs::rename(&source, &moved).unwrap();
        fs::File::create(&bad).unwrap().set_len(67108864).unwrap();
        set(&bad);
        assert!(import(&session, lib.clone(), true)
            .unwrap_err()
            .contains("unmodified US retail"));
        assert_eq!(old, lib.0.lock().unwrap().catalogue);
        assert_eq!(config, fs::read(&path).unwrap());
        set(&moved);
        session.status.lock().unwrap().clear();
        std::thread::scope(|scope| {
            let job = scope.spawn(|| import(&session, lib.clone(), true));
            while !job.is_finished()
                && !session
                    .status
                    .lock()
                    .unwrap()
                    .contains("Reading ROM textures")
            {
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            session
                .cancelled
                .store(true, std::sync::atomic::Ordering::Release);
            assert!(job.join().unwrap().unwrap_err().contains("cancelled"));
        });
        assert_eq!(old, lib.0.lock().unwrap().catalogue);
        assert_eq!(config, fs::read(&path).unwrap());
        let after = import(&session, lib.clone(), true).unwrap();
        assert_eq!(before, after);
        // The library stores the resolved input for output protection. On
        // macOS the temp directory may begin with the /var symlink.
        assert_eq!(
            lib.0.lock().unwrap().rom.as_ref(),
            Some(&moved.canonicalize().unwrap())
        );
    }
    #[test]
    fn default_and_saved_choices() {
        let root = env::temp_dir().join(format!("viewer-source-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let packs = root.join("texture_packs");
        fs::create_dir(&packs).unwrap();
        let roots = std::slice::from_ref(&root);
        assert!(discover(Sources::default(), roots).rom.is_none());
        fs::write(root.join("conker_us.z64"), []).unwrap();
        fs::write(packs.join("conkers-hd.rtz"), []).unwrap();
        let mut found = discover(Sources::default(), roots);
        assert_eq!(found.rom, Some(root.join("conker_us.z64")));
        assert_eq!(found.pack, Some(packs.join("conkers-hd.rtz")));
        let manual = root.join("manual.zip");
        fs::write(&manual, []).unwrap();
        found.pack = Some(manual.clone());
        let saved = serde_json::from_slice(&serde_json::to_vec(&found).unwrap()).unwrap();
        assert_eq!(discover(saved, roots).pack, Some(manual));
        found.original = true;
        assert!(discover(found, roots).pack.is_none());
        fs::remove_dir_all(root).unwrap();
    }
}
