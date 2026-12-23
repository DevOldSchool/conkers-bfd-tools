// Copies of unstaged texture edits. Each running Studio owns one folder and
// holds its lock, so edits still open in another Studio are never offered.
use crate::projects::{atomic, lock, modified_ms, LockError};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::ipc::{InvokeBody, Request, Response};

// The largest editable image is 4096 × 4096 RGBA, plus its description.
const MAX_DRAFT_BYTES: u64 = 64 * 1024 * 1024 + 65536 + 4;
const EXTENSION: &str = "draft";
const LOCK: &str = "lock";
const PREFIX: &str = "session-";

struct Session {
    folder: PathBuf,
    _lock: fs::File,
}
#[derive(Default)]
pub struct TextureDrafts(Mutex<Option<Session>>);

#[derive(Serialize)]
pub struct SavedDraft {
    session: String,
    name: String,
    modified: u64,
}

fn root() -> Result<PathBuf> {
    Ok(dirs::config_dir()
        .context("No config directory")?
        .join("tools.cbfd.viewer/texture-drafts"))
}
// Names become file names, so allow nothing that could leave the folder.
fn is_plain(name: &str) -> bool {
    (1..=128).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}
fn draft_path(folder: &Path, name: &str) -> Result<PathBuf> {
    ensure!(is_plain(name), "Invalid texture edit name");
    Ok(folder.join(name).with_extension(EXTENSION))
}
fn session_folder(root: &Path, session: &str) -> Result<PathBuf> {
    ensure!(
        session.starts_with(PREFIX) && is_plain(session),
        "Invalid texture edit session"
    );
    let folder = root.join(session);
    ensure!(
        folder.is_dir() && !folder.is_symlink(),
        "These texture edits are no longer available"
    );
    Ok(folder)
}
fn drafts_in(folder: &Path) -> Result<Vec<PathBuf>> {
    let mut drafts = vec![];
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_file() && path.extension().is_some_and(|ext| ext == EXTENSION) {
            drafts.push(path);
        }
    }
    drafts.sort();
    Ok(drafts)
}
fn start_session(root: &Path) -> Result<Session> {
    fs::create_dir_all(root)?;
    let folder = tempfile::Builder::new()
        .prefix(PREFIX)
        .tempdir_in(root)?
        .keep();
    let _lock = lock(&folder.join(LOCK)).map_err(|error| anyhow::anyhow!("{error}"))?;
    Ok(Session { folder, _lock })
}
fn save(state: &TextureDrafts, root: &Path, name: &str, data: &[u8]) -> Result<()> {
    ensure!(
        data.len() as u64 <= MAX_DRAFT_BYTES,
        "Oversized texture edit"
    );
    let mut session = state.0.lock().unwrap();
    if session.is_none() {
        *session = Some(start_session(root)?);
    }
    let folder = &session.as_ref().unwrap().folder;
    atomic(&draft_path(folder, name)?, data, false)
        .context("Studio could not keep a recovery copy of your texture edits.")
}
fn remove(state: &TextureDrafts, name: &str) -> Result<()> {
    let session = state.0.lock().unwrap();
    let Some(session) = session.as_ref() else {
        return Ok(());
    };
    match fs::remove_file(draft_path(&session.folder, name)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}
/// Drafts whose Studio is no longer running.
fn list(root: &Path) -> Result<Vec<SavedDraft>> {
    let mut found = vec![];
    if !root.is_dir() {
        return Ok(found);
    }
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let Ok(session) = entry.file_name().into_string() else {
            continue;
        };
        let Ok(folder) = session_folder(root, &session) else {
            continue;
        };
        // Without a lock file the folder is still being set up.
        if !folder.join(LOCK).is_file() {
            continue;
        }
        let Ok(_lock) = lock(&folder.join(LOCK)) else {
            continue;
        };
        let drafts = drafts_in(&folder)?;
        if drafts.is_empty() {
            remove_session(&folder)?;
        }
        for path in drafts {
            let Some(name) = path.file_stem().and_then(|name| name.to_str()) else {
                continue;
            };
            if is_plain(name) {
                found.push(SavedDraft {
                    session: session.clone(),
                    name: name.to_owned(),
                    modified: modified_ms(&path).unwrap_or_default(),
                });
            }
        }
    }
    Ok(found)
}
fn read(root: &Path, session: &str, name: &str) -> Result<Vec<u8>> {
    let path = draft_path(&session_folder(root, session)?, name)?;
    ensure!(
        !path.is_symlink() && path.is_file() && path.metadata()?.len() <= MAX_DRAFT_BYTES,
        "Missing or oversized texture edit"
    );
    Ok(fs::read(path)?)
}
/// Removes one draft of a stopped Studio, then its folder once that is empty.
fn forget(root: &Path, session: &str, name: &str) -> Result<()> {
    let folder = session_folder(root, session)?;
    let path = draft_path(&folder, name)?;
    let _lock = match lock(&folder.join(LOCK)) {
        Ok(lock) => lock,
        Err(LockError::Busy) => bail!("These texture edits are open in another Studio"),
        Err(LockError::Io(error)) => return Err(error.into()),
    };
    fs::remove_file(path)?;
    if drafts_in(&folder)?.is_empty() {
        remove_session(&folder)?;
    }
    Ok(())
}
// Removes only files that Studio wrote. Anything else keeps the folder.
fn remove_session(folder: &Path) -> Result<()> {
    for path in drafts_in(folder)? {
        fs::remove_file(path)?;
    }
    // Windows cannot remove an open file. The next start clears what is left.
    let _ = fs::remove_file(folder.join(LOCK));
    let _ = fs::remove_dir(folder);
    Ok(())
}
/// Drops this Studio's folder on exit unless it still holds edits.
pub fn close(state: &TextureDrafts) {
    let Some(session) = state.0.lock().unwrap().take() else {
        return;
    };
    if drafts_in(&session.folder).is_ok_and(|drafts| drafts.is_empty()) {
        let _ = remove_session(&session.folder);
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum DraftAction {
    List,
    Read { session: String, name: String },
    Remove { name: String },
    Forget { session: String, name: String },
}
fn run(state: &TextureDrafts, root: &Path, action: DraftAction) -> Result<Response> {
    let json = |value: serde_json::Value| Response::new(value.to_string());
    Ok(match action {
        DraftAction::List => json(serde_json::to_value(list(root)?)?),
        DraftAction::Read { session, name } => Response::new(read(root, &session, &name)?),
        DraftAction::Remove { name } => {
            remove(state, &name)?;
            json(serde_json::Value::Null)
        }
        DraftAction::Forget { session, name } => {
            forget(root, &session, &name)?;
            json(serde_json::Value::Null)
        }
    })
}
fn require_main(window: &tauri::Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Edit textures in the main window".into())
    }
}
#[tauri::command(async)]
pub fn texture_draft(
    window: tauri::Window,
    state: tauri::State<'_, TextureDrafts>,
    request: Request<'_>,
) -> Result<Response, String> {
    require_main(&window)?;
    let InvokeBody::Json(body) = request.body() else {
        return Err("Invalid texture edit request".into());
    };
    let action = DraftAction::deserialize(body).map_err(|error| error.to_string())?;
    root()
        .and_then(|root| run(&state, &root, action))
        .map_err(|error| format!("{error:#}"))
}
#[tauri::command(async)]
pub fn save_texture_draft(
    window: tauri::Window,
    state: tauri::State<'_, TextureDrafts>,
    request: Request<'_>,
) -> Result<(), String> {
    require_main(&window)?;
    let name = request
        .headers()
        .get("x-draft")
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing texture edit name")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Invalid texture edit".into());
    };
    root()
        .and_then(|root| save(&state, &root, name, bytes))
        .map_err(|error| format!("{error:#}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_stopped_sessions_are_offered() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().join("texture-drafts");
        assert!(list(&root).unwrap().is_empty());

        let running = TextureDrafts::default();
        save(&running, &root, "texture-1693", b"first").unwrap();
        save(&running, &root, "texture-1693", b"second").unwrap();
        save(&running, &root, "texture-58", b"other").unwrap();
        remove(&running, "texture-58").unwrap();
        remove(&running, "texture-58").unwrap();
        save(&running, &root, "texture-9", b"third").unwrap();
        assert!(list(&root).unwrap().is_empty());
        let session = running.0.lock().unwrap().as_ref().unwrap().folder.clone();
        let session = session.file_name().unwrap().to_str().unwrap().to_owned();
        assert!(forget(&root, &session, "texture-1693").is_err());

        // Dropping the state releases the lock without any cleanup, as a crash does.
        drop(running);
        let found = list(&root).unwrap();
        assert_eq!(
            found.iter().map(|draft| &draft.name).collect::<Vec<_>>(),
            ["texture-1693", "texture-9"]
        );
        assert!(found[0].modified > 0);
        assert_eq!(read(&root, &session, "texture-1693").unwrap(), b"second");
        forget(&root, &session, "texture-9").unwrap();
        assert_eq!(list(&root).unwrap().len(), 1);
        forget(&root, &session, "texture-1693").unwrap();
        assert!(list(&root).unwrap().is_empty());
        assert!(read(&root, &session, "texture-1693").is_err());
    }

    #[test]
    fn closing_keeps_only_folders_with_edits() {
        let folder = tempfile::tempdir().unwrap();
        let state = TextureDrafts::default();
        save(&state, folder.path(), "texture-1", b"edit").unwrap();
        close(&state);
        assert_eq!(list(folder.path()).unwrap().len(), 1);

        let state = TextureDrafts::default();
        save(&state, folder.path(), "texture-2", b"edit").unwrap();
        remove(&state, "texture-2").unwrap();
        close(&state);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        let folder = tempfile::tempdir().unwrap();
        let state = TextureDrafts::default();
        // The longest texture IDs reach 83 characters with their ROM.
        let long = format!("4cbadd3c4e0729de-texture-{}", "x".repeat(58));
        save(&state, folder.path(), &long, b"x").unwrap();
        let too_long = "x".repeat(129);
        for name in [&too_long, "", "../escape", "a/b", "a.b", "lock\\x"] {
            assert!(save(&state, folder.path(), name, b"x").is_err(), "{name}");
        }
        assert!(read(folder.path(), "..", "x").is_err());
        assert!(forget(folder.path(), "session-/../..", "x").is_err());
    }
}
