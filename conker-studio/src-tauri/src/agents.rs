// Optional desktop attachment. The stdio server is independent of this socket.
// One private socket per grant. Closing it revokes future commands. Only data
// messages reach the editor and no filesystem paths are accepted over the wire.
use super::*;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    mpsc,
};
use tauri::ipc::Channel;

struct Grant {
    open: Arc<AtomicBool>,
    _folder: tempfile::TempDir,
}
impl Drop for Grant {
    fn drop(&mut self) {
        self.open.store(false, Ordering::Release)
    }
}
#[derive(Default)]
pub struct Agents {
    grant: Mutex<Option<Grant>>,
    pending: Arc<Mutex<HashMap<usize, mpsc::SyncSender<Value>>>>,
    next: Arc<AtomicUsize>,
}
impl Agents {
    pub fn revoke(&self) {
        self.grant.lock().unwrap().take();
        self.pending.lock().unwrap().clear();
    }
}
#[tauri::command]
pub fn agent_reply(window: tauri::Window, state: State<Agents>, id: usize, result: Value) {
    if window.label() == "main" {
        if let Some(reply) = state.pending.lock().unwrap().remove(&id) {
            let _ = reply.send(result);
        }
    }
}
#[tauri::command]
pub fn grant_agent(
    window: tauri::Window,
    state: State<Agents>,
    channel: Channel<Value>,
    enabled: bool,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("Use the main editor".into());
    }
    state.revoke();
    if !enabled {
        return Ok(String::new());
    }
    #[cfg(not(unix))]
    {
        let _ = channel;
        Err("Desktop attachment requires a Unix socket. Offline stdio is available.".into())
    }
    #[cfg(unix)]
    {
        use std::{
            io::{BufRead, Read, Write},
            os::unix::{fs::PermissionsExt, net::UnixListener},
            time::Duration,
        };
        let folder = tempfile::Builder::new()
            .prefix("cs-")
            .rand_bytes(16)
            .tempdir()
            .map_err(|error| error.to_string())?;
        fs::set_permissions(folder.path(), fs::Permissions::from_mode(0o700))
            .map_err(|error| error.to_string())?;
        let path = folder.path().join("link");
        let listener = UnixListener::bind(&path).map_err(|error| error.to_string())?;
        listener
            .set_nonblocking(true)
            .map_err(|error| error.to_string())?;
        let open = Arc::new(AtomicBool::new(true));
        *state.grant.lock().unwrap() = Some(Grant {
            open: open.clone(),
            _folder: folder,
        });
        let pending = state.pending.clone();
        let next = state.next.clone();
        std::thread::spawn(move || {
            while open.load(Ordering::Acquire) {
                let Ok((mut connection, _)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(60));
                    continue;
                };
                let _ = connection.set_nonblocking(false);
                let _ = connection.set_read_timeout(Some(Duration::from_secs(5)));
                let _ = connection.set_write_timeout(Some(Duration::from_secs(10)));
                let mut line = String::new();
                if std::io::BufReader::new((&connection).take(134217729))
                    .read_line(&mut line)
                    .is_err()
                    || !line.ends_with('\n')
                {
                    continue;
                }
                let Ok(request) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if !open.load(Ordering::Acquire) {
                    break;
                }
                let id = next.fetch_add(1, Ordering::Relaxed);
                let (answer_sender, answer_receiver) = mpsc::sync_channel(1);
                pending.lock().unwrap().insert(id, answer_sender);
                if channel.send(json!({"id":id,"request":request})).is_ok() {
                    if let Ok(answer) = answer_receiver.recv_timeout(Duration::from_secs(25)) {
                        if open.load(Ordering::Acquire) {
                            let _ = serde_json::to_writer(&mut connection, &answer);
                            let _ = connection.flush();
                        }
                    }
                }
                pending.lock().unwrap().remove(&id);
            }
        });
        Ok(path.to_string_lossy().into_owned())
    }
}
