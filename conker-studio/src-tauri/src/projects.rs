// A webview receives a handle only after the user picks a project. It cannot
// supply an arbitrary path to the save command.
use super::*;
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use serde_json::value::RawValue;
use sha2::{Digest, Sha256};
use std::{
    io::{self, ErrorKind, Read, Write},
    sync::atomic::{AtomicBool, Ordering},
};

const MAX_PROJECT_BYTES: usize = 128 * 1024 * 1024;
const MAX_KEPT_COPIES: u32 = 999;

// The open project, with its session lock unless another editor holds it.
type ActiveProject = Option<(PathBuf, Option<fs::File>)>;
#[derive(Default)]
pub struct Projects {
    paths: Mutex<Vec<PathBuf>>,
    active: Mutex<ActiveProject>,
    pub dirty: AtomicBool,
}
fn config() -> Result<PathBuf> {
    Ok(dirs::config_dir()
        .context("No config directory")?
        .join("tools.cbfd.viewer/recent.json"))
}
fn recent() -> Vec<PathBuf> {
    config()
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}
fn remember(path: &Path) -> Result<()> {
    let mut paths = recent();
    paths.retain(|recent| recent != path);
    paths.insert(0, path.to_owned());
    paths.truncate(10);
    let file = config()?;
    fs::create_dir_all(file.parent().unwrap())?;
    atomic(&file, &serde_json::to_vec(&paths)?, false)
}
pub fn atomic(path: &Path, data: &[u8], new: bool) -> Result<()> {
    publish(path, data, new, path, || Ok(()))
}
// Recovery files and kept copies hold the project's contents, so they must
// not be readable by more people than the project itself.
fn atomic_beside(project: &Path, path: &Path, data: &[u8]) -> Result<()> {
    publish(path, data, false, project, || Ok(()))
}
// Says why a project could not be written in words that help the user act.
fn explain_write_failure(error: anyhow::Error) -> anyhow::Error {
    let reason = match error.downcast_ref::<io::Error>().map(io::Error::kind) {
        Some(ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem) => {
            "Studio can’t write to this location."
        }
        Some(ErrorKind::StorageFull | ErrorKind::QuotaExceeded) => "The disk is full.",
        Some(ErrorKind::NotFound) => "The project’s folder is missing or was moved.",
        _ => return error,
    };
    error.context(reason)
}
// `permissions_from` supplies the permissions if it exists. Otherwise the file
// gets the same defaults as any other new file.
fn publish(
    path: &Path,
    data: &[u8],
    new: bool,
    permissions_from: &Path,
    before_publish: impl FnOnce() -> Result<()>,
) -> Result<()> {
    ensure!(!path.is_symlink(), "Choose a regular destination");
    let parent = path.parent().context("Invalid destination")?;
    let mut temporary = temporary_file(parent, permissions_from)?;
    temporary.write_all(data)?;
    temporary.as_file().sync_all()?;
    before_publish()?;
    if !new {
        // PersistError still owns the temporary file. Drop it here because the
        // headless save exits without running destructors.
        temporary.persist(path).map_err(|error| error.error)?;
        return Ok(());
    }

    let created = match temporary.persist_noclobber(path) {
        Err(error) if lacks_exclusive_rename(&error.error) => create_new(path, data),
        result => result.map(drop).map_err(|error| error.error),
    };
    created.map_err(|error| {
        if error.kind() == ErrorKind::AlreadyExists {
            anyhow::Error::new(error).context("Choose a new file name")
        } else {
            error.into()
        }
    })
}
#[cfg(unix)]
fn temporary_file(parent: &Path, permissions_from: &Path) -> Result<tempfile::NamedTempFile> {
    use std::os::unix::fs::PermissionsExt;
    let existing = match permissions_from.metadata() {
        Ok(meta) => Some(meta.permissions().mode() & 0o777),
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        Err(error) => return Err(error.into()),
    };
    // The process umask applies to this mode, as it does for any new file.
    let temporary = tempfile::Builder::new()
        .permissions(fs::Permissions::from_mode(existing.unwrap_or(0o666)))
        .tempfile_in(parent)?;
    if let Some(mode) = existing {
        // Skip a needless change, which some filesystems reject.
        if temporary.as_file().metadata()?.permissions().mode() & 0o777 != mode {
            temporary
                .as_file()
                .set_permissions(fs::Permissions::from_mode(mode))?;
        }
    }
    Ok(temporary)
}
// Windows files inherit their access rules from the folder.
#[cfg(not(unix))]
fn temporary_file(parent: &Path, _: &Path) -> Result<tempfile::NamedTempFile> {
    Ok(tempfile::NamedTempFile::new_in(parent)?)
}
// exFAT and some network drives support neither an exclusive rename nor the
// hard link that tempfile tries instead.
fn lacks_exclusive_rename(error: &io::Error) -> bool {
    const MACOS_ENOTSUP: i32 = 45;
    matches!(
        error.kind(),
        ErrorKind::Unsupported | ErrorKind::InvalidInput | ErrorKind::PermissionDenied
    ) || cfg!(target_os = "macos") && error.raw_os_error() == Some(MACOS_ENOTSUP)
}
// Still never overwrites, but a crash can leave an incomplete new file.
fn create_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    let written = file.write_all(data).and_then(|()| file.sync_all());
    drop(file);
    if written.is_err() {
        let _ = fs::remove_file(path);
    }
    written
}
fn read(path: &Path) -> Result<Vec<u8>> {
    ensure!(
        !path.is_symlink() && path.is_file() && path.metadata()?.len() <= MAX_PROJECT_BYTES as u64,
        "Missing or oversized project"
    );
    Ok(fs::read(path)?)
}
pub(crate) fn fingerprint(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
#[derive(Debug)]
pub(crate) enum LockError {
    // Another editor holds the lock.
    Busy,
    Io(io::Error),
}
impl From<io::Error> for LockError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}
impl std::fmt::Display for LockError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Busy => formatter.write_str("Another editor owns this project"),
            Self::Io(error) => write!(formatter, "Could not lock the project: {error}"),
        }
    }
}
pub(crate) fn lock(path: &Path) -> Result<fs::File, LockError> {
    if path.is_symlink() {
        return Err(io::Error::new(ErrorKind::InvalidInput, "Invalid lock file").into());
    }
    let file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(fs::TryLockError::WouldBlock) => Err(LockError::Busy),
        Err(fs::TryLockError::Error(error)) => Err(error.into()),
    }
}
// The fields that identify a revision. Skipping the rest avoids building the
// whole project in memory on every edit.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Header {
    format: Value,
    id: Value,
    source: Value,
    revision: Value,
}
impl Header {
    fn parse(data: &[u8]) -> Result<Self> {
        // Serde would also read these fields from an array.
        ensure!(
            data.trim_ascii_start().starts_with(b"{"),
            "Unsupported project"
        );
        Ok(serde_json::from_slice(data)?)
    }
}
fn check(data: &[u8]) -> Result<Header> {
    ensure!(
        data.len() <= MAX_PROJECT_BYTES,
        "Maximum project size is 128 MiB"
    );
    let header = Header::parse(data)?;
    ensure!(
        header.format == 1 && header.id.is_string() && header.revision.is_u64(),
        "Unsupported project"
    );
    Ok(header)
}
pub(crate) fn modified_ms(path: &Path) -> Option<u64> {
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
        atomic_beside(path, &target, &data)?;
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
        path.extension()
            .is_some_and(|extension| extension == "cstudio")
            && !path.is_symlink(),
        "DENIED"
    );
    let next = check(data)?;
    // The MCP server matches these codes.
    let _session =
        lock(&path.with_extension("cstudio.session")).map_err(|failure| match failure {
            LockError::Busy => anyhow::anyhow!("BUSY"),
            LockError::Io(error) => anyhow::Error::new(error).context("IO_ERROR"),
        })?;
    ensure!(
        !path.with_extension("cstudio.recovery").try_exists()?,
        "RECOVERY"
    );
    if expected == "new" {
        ensure!(!path.try_exists()?, "EXISTS");
    } else {
        let old = read(path)?;
        ensure!(fingerprint(&old) == expected, "STALE");
        check_update(&old, &next)?;
    }
    atomic(path, data, expected == "new")
}
fn check_update(old: &[u8], next: &Header) -> Result<()> {
    let previous = Header::parse(old)?;
    ensure!(
        next.id == previous.id
            && next.source == previous.source
            && next.revision.as_u64() >= previous.revision.as_u64(),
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
        .take(MAX_PROJECT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    save_offline(Path::new(&path), &stamp, &bytes)
}
// A project the webview already holds and the saved contents it last saw.
#[derive(Debug, PartialEq)]
struct Target {
    handle: usize,
    expected: String,
}
#[derive(Debug, PartialEq)]
enum ProjectAction {
    Recent,
    Close,
    Open,
    Create { data: String },
    LoadRecent { entry: usize },
    Activate(Target),
    // Opens the saved version and sets unused recovery work aside.
    ActivateSaved(Target),
    Snapshot { target: Target, data: String },
    Save { target: Target, data: String },
    Discard(Target),
}
impl ProjectAction {
    fn parse(
        action: &str,
        handle: Option<usize>,
        data: Option<String>,
        expected: Option<String>,
    ) -> Result<Self> {
        let target = || -> Result<Target> {
            Ok(Target {
                handle: handle.context("Missing handle")?,
                expected: expected.context("Missing saved version")?,
            })
        };
        Ok(match action {
            "recent" => Self::Recent,
            "close" => Self::Close,
            "open" => Self::Open,
            "create" => Self::Create {
                data: data.context("Missing data")?,
            },
            "loadRecent" => Self::LoadRecent {
                entry: handle.context("Missing entry")?,
            },
            "activate" => Self::Activate(target()?),
            "activateSaved" => Self::ActivateSaved(target()?),
            "snapshot" => Self::Snapshot {
                target: target()?,
                data: data.context("Missing project")?,
            },
            "save" => Self::Save {
                target: target()?,
                data: data.context("Missing project")?,
            },
            "discard" => Self::Discard(target()?),
            _ => anyhow::bail!("Unknown project operation"),
        })
    }
}
#[tauri::command]
pub async fn project_file(
    app: tauri::AppHandle,
    action: String,
    handle: Option<usize>,
    data: Option<String>,
    expected: Option<String>,
) -> Result<Value, String> {
    let action =
        ProjectAction::parse(&action, handle, data, expected).map_err(|error| error.to_string())?;
    let picker = rfd::AsyncFileDialog::new().add_filter("Conker Studio", &["cstudio"]);
    let picked = match action {
        ProjectAction::Open => picker.pick_file().await,
        ProjectAction::Create { .. } => picker.set_file_name("Project.cstudio").save_file().await,
        _ => None,
    };
    if picked.is_none() && matches!(action, ProjectAction::Open | ProjectAction::Create { .. }) {
        return Ok(Value::Null);
    }
    let picked = picked.map(|file| file.path().to_owned());
    tauri::async_runtime::spawn_blocking(move || {
        run_project_action(
            &app.state::<Projects>(),
            &app.state::<Library>(),
            action,
            picked,
        )
    })
    .await
    .map_err(|_| "Project operation interrupted".to_string())?
    .map_err(|error| error.to_string())
}

// File access and session locking must stay off the window event loop.
fn run_project_action(
    state: &Projects,
    library: &Library,
    action: ProjectAction,
    picked: Option<PathBuf>,
) -> Result<Value> {
    let mut paths = state.paths.lock().unwrap();
    let known = |paths: &[PathBuf], target: &Target| -> Result<PathBuf> {
        let path = paths.get(target.handle).context("Unknown project")?;
        check_location(library, path)?;
        Ok(path.clone())
    };
    match action {
        ProjectAction::Recent => Ok(json!(recent())),
        ProjectAction::Close => {
            state.active.lock().unwrap().take();
            state.dirty.store(false, Ordering::Release);
            Ok(Value::Null)
        }
        ProjectAction::Open => {
            let path = picked.context("Choose a file")?;
            check_location(library, &path)?;
            open_project(&mut paths, path)
        }
        ProjectAction::Create { data } => {
            let path = picked.context("Choose a file")?;
            check_location(library, &path)?;
            check(data.as_bytes())?;
            ensure!(
                !recovery_path(&path).try_exists()?,
                "A recovery file already exists here"
            );
            atomic(&path, data.as_bytes(), true).map_err(explain_write_failure)?;
            open_project(&mut paths, path)
        }
        ProjectAction::LoadRecent { entry } => {
            let path = recent()
                .get(entry)
                .cloned()
                .context("Recent project unavailable")?;
            check_location(library, &path)?;
            open_project(&mut paths, path)
        }
        ProjectAction::Activate(target) => {
            let path = known(&paths, &target)?;
            let result = activate(state, &path, &target.expected, false)?;
            let _ = remember(&path);
            Ok(result)
        }
        ProjectAction::ActivateSaved(target) => {
            let path = known(&paths, &target)?;
            let result = activate(state, &path, &target.expected, true)?;
            let _ = remember(&path);
            Ok(result)
        }
        ProjectAction::Snapshot { target, data } => {
            snapshot(state, &known(&paths, &target)?, &target.expected, &data)?;
            Ok(Value::Null)
        }
        ProjectAction::Save { target, data } => {
            let path = known(&paths, &target)?;
            Ok(json!(save(state, &path, &target.expected, &data)?))
        }
        ProjectAction::Discard(target) => {
            discard(state, &known(&paths, &target)?, &target.expected)?;
            Ok(json!(target.expected))
        }
    }
}
fn recovery_path(path: &Path) -> PathBuf {
    path.with_extension("cstudio.recovery")
}
fn check_location(library: &Library, path: &Path) -> Result<()> {
    ensure!(
        path.extension()
            .is_some_and(|extension| extension == "cstudio")
            && !path.is_symlink(),
        "Choose a .cstudio file"
    );
    library.allow_output(path)
}
fn open_project(paths: &mut Vec<PathBuf>, path: PathBuf) -> Result<Value> {
    let recovery = recovery_path(&path);
    let bytes = read(&path)?;
    let (snapshot, modified) = if recovery.try_exists()? {
        let text = String::from_utf8_lossy(&read(&recovery)?).into_owned();
        (Some(text), modified_ms(&recovery))
    } else {
        (None, None)
    };
    let expected = fingerprint(&bytes);
    let data = String::from_utf8(bytes)?;
    let handle = paths.len();
    paths.push(path.clone());
    Ok(json!({
        "handle": handle,
        "path": path,
        "data": data,
        "expected": expected,
        "snapshot": snapshot,
        "snapshotModified": modified,
    }))
}
fn activate(
    state: &Projects,
    path: &Path,
    expected: &str,
    is_recovery_unused: bool,
) -> Result<Value> {
    let mut active = state.active.lock().unwrap();
    let changed = active.as_ref().is_none_or(|(current, _)| current != path);
    // A project that cannot be locked still opens, but read-only.
    let (session, problem) = if !changed {
        (None, None)
    } else {
        match lock(&path.with_extension("cstudio.session")) {
            Ok(session) => (Some(session), None),
            Err(error) => (None, Some(error.to_string())),
        }
    };
    ensure!(
        expected == fingerprint(&read(path)?),
        "File changed. Reopen it."
    );
    let writable = if changed {
        session.is_some()
    } else {
        active.as_ref().is_some_and(|(_, lock)| lock.is_some())
    };
    // Only the lock owner may move recovery work. Do it before the switch
    // so a failure leaves the current project active.
    let kept = if is_recovery_unused && writable {
        set_aside(path, &recovery_path(path))?
    } else {
        None
    };
    if changed {
        *active = Some((path.to_owned(), session));
    }
    state.dirty.store(false, Ordering::Release);
    Ok(json!({"readOnly": !writable, "readOnlyReason": problem, "kept": kept}))
}
// Returns the saved contents after checking that this process holds the lock
// and nothing else has replaced the file.
fn read_writable(active: &ActiveProject, path: &Path, expected: &str) -> Result<Vec<u8>> {
    ensure!(
        active
            .as_ref()
            .is_some_and(|(current, lock)| current == path && lock.is_some()),
        "Project closed or read-only"
    );
    let saved = read(path)?;
    ensure!(
        expected == fingerprint(&saved),
        "File changed elsewhere. Save As to keep your edits."
    );
    Ok(saved)
}
fn snapshot(state: &Projects, path: &Path, expected: &str, data: &str) -> Result<()> {
    #[derive(Serialize)]
    struct Recovery<'a> {
        expected: &'a str,
        project: &'a RawValue,
    }
    let active = state.active.lock().unwrap();
    let saved = read_writable(&active, path, expected)?;
    check_update(&saved, &check(data.as_bytes())?)?;
    let wrapper = serde_json::to_vec(&Recovery {
        expected,
        project: serde_json::from_str(data)?,
    })?;
    ensure!(
        wrapper.len() <= MAX_PROJECT_BYTES,
        "Snapshot would exceed 128 MiB"
    );
    atomic_beside(path, &recovery_path(path), &wrapper).map_err(explain_write_failure)?;
    state.dirty.store(true, Ordering::Release);
    Ok(())
}
fn save(state: &Projects, path: &Path, expected: &str, data: &str) -> Result<String> {
    let active = state.active.lock().unwrap();
    let saved = read_writable(&active, path, expected)?;
    check_update(&saved, &check(data.as_bytes())?)?;
    atomic(path, data.as_bytes(), false).map_err(explain_write_failure)?;
    // A failed cleanup must not turn a successful save into an apparent
    // failure. The recovery fingerprint prevents reapplying it on reopen.
    let _ = remove_recovery(path);
    state.dirty.store(false, Ordering::Release);
    Ok(fingerprint(&read(path)?))
}
fn discard(state: &Projects, path: &Path, expected: &str) -> Result<()> {
    let active = state.active.lock().unwrap();
    read_writable(&active, path, expected)?;
    remove_recovery(path)?;
    state.dirty.store(false, Ordering::Release);
    Ok(())
}
fn remove_recovery(path: &Path) -> io::Result<()> {
    let recovery = recovery_path(path);
    if recovery.is_file() && !recovery.is_symlink() {
        fs::remove_file(recovery)?;
    }
    Ok(())
}
#[tauri::command]
pub fn finish_close(window: tauri::Window) -> Result<(), String> {
    window.destroy().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn save_and_conflict() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.cstudio");
        atomic(&path, b"original", true).unwrap();
        assert!(atomic(&path, b"collision", true).is_err());
        assert!(
            publish(&path, b"interrupted", false, &path, || anyhow::bail!(
                "Interrupted before rename"
            ))
            .is_err()
        );
        assert_eq!(read(&path).unwrap(), b"original");
        let first = lock(&path).unwrap();
        assert!(lock(&path).is_err());
        drop(first);
        assert_eq!(read(&path).unwrap(), b"original");
        atomic(&path, b"saved", false).unwrap();
        assert_eq!(read(&path).unwrap(), b"saved");
    }

    fn project(revision: u32) -> String {
        json!({"format":1,"id":"fixture","source":"a","revision":revision}).to_string()
    }

    #[test]
    fn create_reports_only_real_name_collisions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.cstudio");
        create_new(&path, b"first").unwrap();
        assert_eq!(
            create_new(&path, b"second").unwrap_err().kind(),
            ErrorKind::AlreadyExists
        );
        assert_eq!(
            atomic(&path, b"third", true).unwrap_err().to_string(),
            "Choose a new file name"
        );
        assert_eq!(read(&path).unwrap(), b"first");
        let missing = dir.path().join("missing/test.cstudio");
        assert_ne!(
            atomic(&missing, b"x", true).unwrap_err().to_string(),
            "Choose a new file name"
        );
        assert!(!lacks_exclusive_rename(&ErrorKind::AlreadyExists.into()));
        assert!(!lacks_exclusive_rename(&ErrorKind::StorageFull.into()));
    }

    #[test]
    fn failed_saves_leave_no_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        // A folder in the way makes the final rename fail.
        let path = dir.path().join("test.cstudio");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("occupied"), []).unwrap();
        for new in [true, false] {
            // Keep the error alive, as main does until it exits.
            let _error = atomic(&path, b"data", new).unwrap_err();
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        }
    }

    #[test]
    fn write_failures_are_explained_without_system_codes() {
        for (kind, expected) in [
            (
                ErrorKind::PermissionDenied,
                "Studio can’t write to this location.",
            ),
            (ErrorKind::StorageFull, "The disk is full."),
            (
                ErrorKind::NotFound,
                "The project’s folder is missing or was moved.",
            ),
        ] {
            let error = explain_write_failure(io::Error::from(kind).into());
            assert_eq!(error.to_string(), expected);
        }
        let other = anyhow::anyhow!("Choose a regular destination");
        assert_eq!(
            explain_write_failure(other).to_string(),
            "Choose a regular destination"
        );
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("moved").join("test.cstudio");
        let error = atomic(&missing, b"data", false).unwrap_err();
        assert_eq!(
            explain_write_failure(error).to_string(),
            "The project’s folder is missing or was moved."
        );
    }

    #[test]
    fn lock_failures_are_not_reported_as_another_editor() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.cstudio");
        fs::write(&path, project(1)).unwrap();
        // A folder with the lock's name cannot be opened as a file.
        fs::create_dir(path.with_extension("cstudio.session")).unwrap();
        let hash = fingerprint(project(1).as_bytes());
        assert_eq!(
            save_offline(&path, &hash, project(2).as_bytes())
                .unwrap_err()
                .to_string(),
            "IO_ERROR"
        );
        let opened = activate(&Projects::default(), &path, &hash, false).unwrap();
        assert_eq!(opened["readOnly"], true);
        assert!(opened["readOnlyReason"]
            .as_str()
            .unwrap()
            .starts_with("Could not lock the project"));
    }

    #[test]
    #[ignore = "requires TEST_EXFAT, a writable folder on an exFAT drive"]
    fn creates_projects_on_exfat() {
        let dir = tempfile::tempdir_in(env::var_os("TEST_EXFAT").unwrap()).unwrap();
        let path = dir.path().join("test.cstudio");
        save_offline(&path, "new", project(1).as_bytes()).unwrap();
        assert_eq!(
            atomic(&path, b"collision", true).unwrap_err().to_string(),
            "Choose a new file name"
        );
        save_offline(
            &path,
            &fingerprint(project(1).as_bytes()),
            project(2).as_bytes(),
        )
        .unwrap();
        assert_eq!(read(&path).unwrap(), project(2).as_bytes());
    }

    #[cfg(unix)]
    #[test]
    fn writes_keep_or_inherit_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let mode = |path: &Path| path.metadata().unwrap().permissions().mode() & 0o777;
        let ordinary = dir.path().join("ordinary");
        fs::write(&ordinary, []).unwrap();
        let path = dir.path().join("test.cstudio");
        atomic(&path, b"new", true).unwrap();
        assert_eq!(mode(&path), mode(&ordinary));

        let recovery = recovery_path(&path);
        for expected in [0o600, 0o664, 0o444] {
            fs::set_permissions(&path, fs::Permissions::from_mode(expected)).unwrap();
            atomic(&path, b"saved", false).unwrap();
            assert_eq!(mode(&path), expected);
            atomic_beside(&path, &recovery, b"recovery").unwrap();
            assert_eq!(mode(&recovery), expected);
        }
    }

    #[test]
    fn actions_are_parsed_with_their_arguments() {
        let parse = |action: &str, handle, data: Option<&str>, expected: Option<&str>| {
            ProjectAction::parse(
                action,
                handle,
                data.map(str::to_owned),
                expected.map(str::to_owned),
            )
            .map_err(|error| error.to_string())
        };
        let target = || Target {
            handle: 2,
            expected: "hash".into(),
        };
        let data = || "{}".to_owned();
        let full = |action| parse(action, Some(2), Some("{}"), Some("hash")).unwrap();
        assert_eq!(full("recent"), ProjectAction::Recent);
        assert_eq!(full("close"), ProjectAction::Close);
        assert_eq!(full("open"), ProjectAction::Open);
        assert_eq!(full("create"), ProjectAction::Create { data: data() });
        assert_eq!(full("loadRecent"), ProjectAction::LoadRecent { entry: 2 });
        assert_eq!(full("activate"), ProjectAction::Activate(target()));
        assert_eq!(
            full("activateSaved"),
            ProjectAction::ActivateSaved(target())
        );
        assert_eq!(full("discard"), ProjectAction::Discard(target()));
        assert_eq!(
            full("snapshot"),
            ProjectAction::Snapshot {
                target: target(),
                data: data()
            }
        );
        assert_eq!(
            full("save"),
            ProjectAction::Save {
                target: target(),
                data: data()
            }
        );
        for (result, message) in [
            (
                parse("erase", Some(2), Some("{}"), Some("hash")),
                "Unknown project operation",
            ),
            (parse("create", None, None, None), "Missing data"),
            (parse("loadRecent", None, None, None), "Missing entry"),
            (parse("discard", None, None, None), "Missing handle"),
            (
                parse("activate", Some(2), None, None),
                "Missing saved version",
            ),
            (
                parse("save", Some(2), None, Some("hash")),
                "Missing project",
            ),
        ] {
            assert_eq!(result.unwrap_err(), message);
        }
    }

    #[test]
    fn project_headers_must_come_from_an_object() {
        assert!(check(project(1).as_bytes()).is_ok());
        for bad in [
            r#"[1,"fixture","a",1]"#,
            r#"{"format":2,"id":"fixture","revision":1}"#,
            r#"{"format":1,"id":5,"revision":1}"#,
            r#"{"format":1,"id":"fixture","revision":-1}"#,
            r#"{"format":1,"id":"fixture","revision":1"#,
            "",
        ] {
            assert!(check(bad.as_bytes()).is_err(), "{bad}");
        }
    }

    // Stops short of Activate, which records the path in the real user config.
    #[test]
    fn desktop_actions_keep_revision_checks_and_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.cstudio");
        let recovery = recovery_path(&path);
        let state = Projects::default();
        let library = Library::default();
        let run = |action, picked| {
            run_project_action(&state, &library, action, picked).map_err(|error| error.to_string())
        };
        let opened = run(
            ProjectAction::Create { data: project(1) },
            Some(path.clone()),
        )
        .unwrap();
        assert_eq!(opened["data"], project(1));
        assert_eq!(opened["snapshot"], Value::Null);
        let target = |expected: &Value| Target {
            handle: 0,
            expected: expected.as_str().unwrap().into(),
        };
        let expected = &opened["expected"];
        let snapshot = |data| ProjectAction::Snapshot {
            target: target(expected),
            data,
        };
        assert_eq!(
            run(snapshot(project(2)), None).unwrap_err(),
            "Project closed or read-only"
        );
        assert!(activate(&state, &path, "other", false).is_err());
        let active = activate(&state, &path, expected.as_str().unwrap(), false).unwrap();
        assert_eq!(
            active,
            json!({"readOnly":false,"readOnlyReason":null,"kept":null})
        );

        run(snapshot(project(3)), None).unwrap();
        assert!(state.dirty.load(Ordering::Acquire));
        let wrapper: Value = serde_json::from_slice(&read(&recovery).unwrap()).unwrap();
        assert_eq!(&wrapper["expected"], expected);
        assert_eq!(wrapper["project"].to_string(), project(3));
        assert_eq!(run(snapshot(project(0)), None).unwrap_err(), "STALE");
        assert!(run(snapshot("{".into()), None).is_err());

        let kept = activate(&state, &path, expected.as_str().unwrap(), true).unwrap();
        assert_eq!(kept["kept"], "test (unsaved revision 3).cstudio");
        assert!(!recovery.exists());

        run(snapshot(project(3)), None).unwrap();
        let save = |expected| ProjectAction::Save {
            target: target(expected),
            data: project(3),
        };
        let saved = run(save(expected), None).unwrap();
        assert_eq!(saved, fingerprint(project(3).as_bytes()));
        assert!(!recovery.exists());
        assert!(!state.dirty.load(Ordering::Acquire));
        assert!(run(save(expected), None)
            .unwrap_err()
            .starts_with("File changed elsewhere"));

        fs::write(&recovery, b"{}").unwrap();
        assert!(run(ProjectAction::Discard(target(expected)), None).is_err());
        assert!(recovery.exists());
        assert_eq!(
            run(ProjectAction::Discard(target(&saved)), None).unwrap(),
            saved
        );
        assert!(!recovery.exists());

        // A second editor of the same file is read-only and moves nothing.
        let second = Projects::default();
        fs::write(&recovery, b"{}").unwrap();
        let viewer = activate(&second, &path, saved.as_str().unwrap(), true).unwrap();
        assert_eq!(
            viewer,
            json!({"readOnly":true,"readOnlyReason":"Another editor owns this project","kept":null})
        );
        assert!(recovery.exists());
        run(ProjectAction::Close, None).unwrap();
        assert!(run(save(&saved), None).is_err());
        let unknown = ProjectAction::Discard(Target {
            handle: 9,
            expected: String::new(),
        });
        assert_eq!(run(unknown, None).unwrap_err(), "Unknown project");
    }

    #[test]
    fn unused_recovery_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("My mod.cstudio");
        let recovery = path.with_extension("cstudio.recovery");
        let saved = br#"{"format":1,"id":"fixture","source":"a","revision":1}"#;
        let edited = json!({"format":1,"id":"fixture","source":"a","revision":4});
        let wrapper = serde_json::to_vec(&json!({"expected":"x","project":edited})).unwrap();
        atomic(&path, saved, true).unwrap();
        assert_eq!(set_aside(&path, &recovery).unwrap(), None);

        // A second copy of the same revision must not replace the first.
        for name in [
            "My mod (unsaved revision 4).cstudio",
            "My mod (unsaved revision 4) 2.cstudio",
        ] {
            atomic(&recovery, &wrapper, false).unwrap();
            assert_eq!(set_aside(&path, &recovery).unwrap().as_deref(), Some(name));
            assert!(!recovery.exists());
            let kept = read(&dir.path().join(name)).unwrap();
            check(&kept).unwrap();
            assert_eq!(serde_json::from_slice::<Value>(&kept).unwrap(), edited);
        }

        atomic(&recovery, b"{broken", false).unwrap();
        let name = set_aside(&path, &recovery).unwrap().unwrap();
        assert_eq!(name, "My mod (damaged recovery).bak");
        assert_eq!(fs::read(dir.path().join(name)).unwrap(), b"{broken");
        assert_eq!(read(&path).unwrap(), saved);
    }

    #[test]
    fn offline_and_desktop_use_one_lock() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shared.cstudio");
        let v1 = br#"{"format":1,"id":"fixture","source":"a","revision":1}"#;
        let v2 = br#"{"format":1,"id":"fixture","source":"a","revision":2}"#;
        save_offline(&path, "new", v1).unwrap();
        let desktop = lock(&path.with_extension("cstudio.session")).unwrap();
        assert_eq!(
            save_offline(&path, &fingerprint(v1), v2)
                .unwrap_err()
                .to_string(),
            "BUSY"
        );
        drop(desktop);
        let recovery = path.with_extension("cstudio.recovery");
        atomic(&recovery, v2, true).unwrap();
        assert_eq!(
            save_offline(&path, &fingerprint(v1), v2)
                .unwrap_err()
                .to_string(),
            "RECOVERY"
        );
        fs::remove_file(recovery).unwrap();
        assert_eq!(read(&path).unwrap(), v1);
        save_offline(&path, &fingerprint(v1), v2).unwrap();
        assert!(save_offline(&path, &fingerprint(v1), v1).is_err());
        assert!(save_offline(&path, &fingerprint(v2), v1).is_err());
        assert_eq!(read(&path).unwrap(), v2);
    }
}
