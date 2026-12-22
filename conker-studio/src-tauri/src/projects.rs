// A webview receives a handle only after the user picks a project. It cannot
// supply an arbitrary path to the save command.
use super::*;
use anyhow::{ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

const MAX_KEPT_COPIES: u32 = 999;

#[derive(Default)]
pub struct Projects {
    paths: Mutex<Vec<PathBuf>>,
    active: Mutex<Option<(PathBuf, Option<fs::File>)>>,
    pub dirty: std::sync::atomic::AtomicBool,
}
fn config() -> Result<PathBuf> {
    Ok(dirs::config_dir()
        .context("No config directory")?
        .join("tools.cbfd.viewer/recent.json"))
}
fn recent() -> Vec<PathBuf> {
    config()
        .ok()
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}
fn remember(path: &Path) -> Result<()> {
    let mut paths = recent();
    paths.retain(|p| p != path);
    paths.insert(0, path.to_owned());
    paths.truncate(10);
    let file = config()?;
    fs::create_dir_all(file.parent().unwrap())?;
    atomic(&file, &serde_json::to_vec(&paths)?, false)
}
pub fn atomic(path: &Path, data: &[u8], new: bool) -> Result<()> {
    publish(path, data, new, || Ok(()))
}
fn publish(
    path: &Path,
    data: &[u8],
    new: bool,
    before_publish: impl FnOnce() -> Result<()>,
) -> Result<()> {
    ensure!(!path.is_symlink(), "Choose a regular destination");
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().context("Invalid destination")?)?;
    tmp.write_all(data)?;
    tmp.as_file().sync_all()?;
    before_publish()?;
    if new {
        tmp.persist_noclobber(path)
            .context("Choose a new file name")?;
    } else {
        tmp.persist(path)?;
    }
    Ok(())
}
fn read(path: &Path) -> Result<Vec<u8>> {
    ensure!(
        !path.is_symlink() && path.is_file() && path.metadata()?.len() <= 128 * 1024 * 1024,
        "Missing or oversized project"
    );
    Ok(fs::read(path)?)
}
pub(crate) fn fingerprint(b: &[u8]) -> String {
    Sha256::digest(b)
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect()
}
fn lock(path: &Path) -> Result<fs::File> {
    ensure!(!path.is_symlink(), "Invalid lock file");
    let f = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    f.try_lock().context("Another editor owns this project")?;
    Ok(f)
}
fn check(data: &[u8]) -> Result<()> {
    ensure!(
        data.len() <= 128 * 1024 * 1024,
        "Maximum project size is 128 MiB"
    );
    let row: Value = serde_json::from_slice(data)?;
    ensure!(
        row["format"] == 1 && row["id"].is_string() && row["revision"].is_u64(),
        "Unsupported project"
    );
    Ok(())
}
fn modified_ms(path: &Path) -> Option<u64> {
    let modified = path.metadata().ok()?.modified().ok()?;
    let age = modified.duration_since(std::time::UNIX_EPOCH).ok()?;
    u64::try_from(age.as_millis()).ok()
}
// Recovery work that is not opened becomes a project of its own, so the next
// snapshot cannot replace it. Unreadable work is kept byte for byte.
fn set_aside(path: &Path, recovery: &Path) -> Result<Option<String>> {
    if !recovery.try_exists()? {
        return Ok(None);
    }
    let raw = read(recovery)?;
    let (label, extension, data) = match recovered_project(&raw) {
        Some((revision, project)) => (format!("unsaved revision {revision}"), "cstudio", project),
        None => ("damaged recovery".to_string(), "bak", raw),
    };
    let stem = path.file_stem().context("Choose a file")?.to_string_lossy();
    for copy in 1..=MAX_KEPT_COPIES {
        let suffix = if copy == 1 {
            String::new()
        } else {
            format!(" {copy}")
        };
        let name = format!("{stem} ({label}){suffix}.{extension}");
        let target = path.with_file_name(&name);
        if target.is_symlink() || target.try_exists()? {
            continue;
        }
        atomic(&target, &data, false)?;
        fs::remove_file(recovery)?;
        return Ok(Some(name));
    }
    anyhow::bail!("Too many kept recovery files. Move some to another folder.")
}
fn recovered_project(raw: &[u8]) -> Option<(u64, Vec<u8>)> {
    let mut value: Value = serde_json::from_slice(raw).ok()?;
    if value.get("project").is_some() {
        value = value["project"].take();
    }
    let project = serde_json::to_vec(&value).ok()?;
    check(&project).ok()?;
    Some((value["revision"].as_u64()?, project))
}
// Both writers take the same OS lock. A crash closes the descriptor, so the
// next process can recover without guessing whether a lock file is stale.
fn save_offline(path: &Path, expected: &str, data: &[u8]) -> Result<()> {
    ensure!(
        path.extension().is_some_and(|e| e == "cstudio") && !path.is_symlink(),
        "DENIED"
    );
    check(data)?;
    let _session = lock(&path.with_extension("cstudio.session")).context("BUSY")?;
    ensure!(
        !path.with_extension("cstudio.recovery").try_exists()?,
        "RECOVERY"
    );
    if expected == "new" {
        ensure!(!path.try_exists()?, "EXISTS");
    } else {
        let old = read(path)?;
        ensure!(fingerprint(&old) == expected, "STALE");
        check_update(&old, data)?;
    }
    atomic(path, data, expected == "new")
}
fn check_update(old: &[u8], data: &[u8]) -> Result<()> {
    let previous: Value = serde_json::from_slice(old)?;
    let next: Value = serde_json::from_slice(data)?;
    ensure!(
        next["id"] == previous["id"]
            && next["source"] == previous["source"]
            && next["revision"].as_u64() >= previous["revision"].as_u64(),
        "STALE"
    );
    Ok(())
}
pub fn headless_save() -> Result<()> {
    let path = env::args_os().nth(2).context("DENIED")?;
    let stamp = env::args().nth(3).context("DENIED")?;
    let mut bytes = vec![];
    std::io::stdin()
        .lock()
        .take(128 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    save_offline(Path::new(&path), &stamp, &bytes)
}
#[tauri::command]
pub async fn project_file(
    app: tauri::AppHandle,
    action: String,
    handle: Option<usize>,
    data: Option<String>,
    expected: Option<String>,
) -> Result<Value, String> {
    let picked = match action.as_str() {
        "open" | "create" => {
            let picker = rfd::AsyncFileDialog::new().add_filter("Conker Studio", &["cstudio"]);
            let file = if action == "open" {
                picker.pick_file().await
            } else {
                picker.set_file_name("Project.cstudio").save_file().await
            };
            let Some(file) = file else {
                return Ok(Value::Null);
            };
            Some(file.path().to_owned())
        }
        _ => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        run_project_action(
            &app,
            &action,
            picked,
            handle,
            data.as_deref(),
            expected.as_deref(),
        )
    })
    .await
    .map_err(|_| "Project operation interrupted".to_string())?
    .map_err(|e| e.to_string())
}

// File access and session locking must stay off the window event loop.
fn run_project_action(
    app: &tauri::AppHandle,
    action: &str,
    picked: Option<PathBuf>,
    handle: Option<usize>,
    data: Option<&str>,
    expected: Option<&str>,
) -> Result<Value> {
    let state = app.state::<Projects>();
    let mut paths = state.paths.lock().unwrap();
    if action == "recent" {
        return Ok(json!(recent()));
    }
    if action == "close" {
        state.active.lock().unwrap().take();
        state
            .dirty
            .store(false, std::sync::atomic::Ordering::Release);
        return Ok(Value::Null);
    }
    let path = match picked {
        Some(p) => p,
        None if action == "loadRecent" => recent()
            .get(handle.context("Missing entry")?)
            .cloned()
            .context("Recent project unavailable")?,
        None => paths
            .get(handle.context("Missing handle")?)
            .cloned()
            .context("Unknown project")?,
    };
    ensure!(
        path.extension().is_some_and(|e| e == "cstudio") && !path.is_symlink(),
        "Choose a .cstudio file"
    );
    app.state::<Library>().allow_output(&path)?;
    let recovery = path.with_extension("cstudio.recovery");
    if matches!(action, "open" | "create" | "loadRecent") {
        if action == "create" {
            let bytes = data.context("Missing data")?.as_bytes();
            check(bytes)?;
            ensure!(
                !recovery.try_exists()?,
                "A recovery file already exists here"
            );
            atomic(&path, bytes, true)?;
        }
        let bytes = read(&path)?;
        let (snapshot, modified) = if recovery.try_exists()? {
            let text = String::from_utf8_lossy(&read(&recovery)?).into_owned();
            (Some(text), modified_ms(&recovery))
        } else {
            (None, None)
        };
        let expected = fingerprint(&bytes);
        let data = String::from_utf8(bytes)?;
        let id = paths.len();
        paths.push(path.clone());
        return Ok(json!({
            "handle": id,
            "path": path,
            "data": data,
            "expected": expected,
            "snapshot": snapshot,
            "snapshotModified": modified,
        }));
    }
    let mut active = state.active.lock().unwrap();
    if matches!(action, "activate" | "activateSaved") {
        let changed = active.as_ref().map(|s| &s.0) != Some(&path);
        let session = if changed {
            lock(&path.with_extension("cstudio.session")).ok()
        } else {
            None
        };
        ensure!(
            expected == Some(&fingerprint(&read(&path)?)),
            "File changed. Reopen it."
        );
        let writable = if changed {
            session.is_some()
        } else {
            active.as_ref().is_some_and(|(_, lock)| lock.is_some())
        };
        // Only the lock owner may move recovery work. Do it before the switch
        // so a failure leaves the current project active.
        let kept = if action == "activateSaved" && writable {
            set_aside(&path, &recovery)?
        } else {
            None
        };
        if changed {
            *active = Some((path.clone(), session));
        }
        let _ = remember(&path);
        state
            .dirty
            .store(false, std::sync::atomic::Ordering::Release);
        return Ok(json!({"readOnly": !writable, "kept": kept}));
    }
    ensure!(
        active
            .as_ref()
            .is_some_and(|(p, l)| *p == path && l.is_some()),
        "Project closed or read-only"
    );
    let saved = read(&path)?;
    ensure!(
        expected == Some(&fingerprint(&saved)),
        "File changed elsewhere. Save As to keep your edits."
    );
    if action == "snapshot" || action == "save" {
        let bytes = data.context("Missing project")?.as_bytes();
        check(bytes)?;
        check_update(&saved, bytes)?;
        if action == "snapshot" {
            let wrapper = serde_json::to_vec(
                &json!({"expected":expected,"project":serde_json::from_slice::<Value>(bytes)?}),
            )?;
            ensure!(
                wrapper.len() <= 128 * 1024 * 1024,
                "Snapshot would exceed 128 MiB"
            );
            atomic(&recovery, &wrapper, false)?;
            state
                .dirty
                .store(true, std::sync::atomic::Ordering::Release);
            return Ok(Value::Null);
        }
        atomic(&path, bytes, false)?;
    } else {
        ensure!(action == "discard", "Unknown project operation")
    }
    // A failed cleanup must not turn a successful save into an apparent
    // failure. The recovery fingerprint prevents reapplying it on reopen.
    if recovery.is_file() && !recovery.is_symlink() {
        let removed = fs::remove_file(recovery);
        if action == "discard" {
            removed?;
        }
    }
    state
        .dirty
        .store(false, std::sync::atomic::Ordering::Release);
    Ok(json!(fingerprint(&read(&path)?)))
}
#[tauri::command]
pub fn finish_close(window: tauri::Window) -> Result<(), String> {
    window.destroy().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn save_and_conflict() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("test.cstudio");
        atomic(&p, b"original", true).unwrap();
        assert!(atomic(&p, b"collision", true).is_err());
        assert!(publish(&p, b"interrupted", false, || anyhow::bail!(
            "Interrupted before rename"
        ))
        .is_err());
        assert_eq!(read(&p).unwrap(), b"original");
        let first = lock(&p).unwrap();
        assert!(lock(&p).is_err());
        drop(first);
        assert_eq!(read(&p).unwrap(), b"original");
        atomic(&p, b"saved", false).unwrap();
        assert_eq!(read(&p).unwrap(), b"saved");
    }

    #[test]
    fn unused_recovery_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("My mod.cstudio");
        let recovery = p.with_extension("cstudio.recovery");
        let saved = br#"{"format":1,"id":"fixture","source":"a","revision":1}"#;
        let edited = json!({"format":1,"id":"fixture","source":"a","revision":4});
        let wrapper = serde_json::to_vec(&json!({"expected":"x","project":edited})).unwrap();
        atomic(&p, saved, true).unwrap();
        assert_eq!(set_aside(&p, &recovery).unwrap(), None);

        // A second copy of the same revision must not replace the first.
        for name in [
            "My mod (unsaved revision 4).cstudio",
            "My mod (unsaved revision 4) 2.cstudio",
        ] {
            atomic(&recovery, &wrapper, false).unwrap();
            assert_eq!(set_aside(&p, &recovery).unwrap().as_deref(), Some(name));
            assert!(!recovery.exists());
            let kept = read(&dir.path().join(name)).unwrap();
            check(&kept).unwrap();
            assert_eq!(serde_json::from_slice::<Value>(&kept).unwrap(), edited);
        }

        atomic(&recovery, b"{broken", false).unwrap();
        let name = set_aside(&p, &recovery).unwrap().unwrap();
        assert_eq!(name, "My mod (damaged recovery).bak");
        assert_eq!(fs::read(dir.path().join(name)).unwrap(), b"{broken");
        assert_eq!(read(&p).unwrap(), saved);
    }

    #[test]
    fn offline_and_desktop_use_one_lock() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("shared.cstudio");
        let v1 = br#"{"format":1,"id":"fixture","source":"a","revision":1}"#;
        let v2 = br#"{"format":1,"id":"fixture","source":"a","revision":2}"#;
        save_offline(&p, "new", v1).unwrap();
        let desktop = lock(&p.with_extension("cstudio.session")).unwrap();
        assert_eq!(
            save_offline(&p, &fingerprint(v1), v2)
                .unwrap_err()
                .to_string(),
            "BUSY"
        );
        drop(desktop);
        let recovery = p.with_extension("cstudio.recovery");
        atomic(&recovery, v2, true).unwrap();
        assert_eq!(
            save_offline(&p, &fingerprint(v1), v2)
                .unwrap_err()
                .to_string(),
            "RECOVERY"
        );
        fs::remove_file(recovery).unwrap();
        assert_eq!(read(&p).unwrap(), v1);
        save_offline(&p, &fingerprint(v1), v2).unwrap();
        assert!(save_offline(&p, &fingerprint(v1), v1).is_err());
        assert!(save_offline(&p, &fingerprint(v2), v1).is_err());
        assert_eq!(read(&p).unwrap(), v2);
    }
}
