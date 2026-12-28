// Desktop-only, user-selected Recomp. There is no program path, argument list
// or environment supplied by a project, the webview, or an MCP client.
use super::*;
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use std::{
    ffi::OsString,
    io::{BufRead, BufReader, Read, Seek, SeekFrom},
    process::{Child, Command, Stdio},
    sync::mpsc::{channel, Receiver},
    time::Duration,
};

const PROGRAM: &str = "ConkersBadFurDayRecompiled";
const OUTPUT_LINE_LIMIT: u64 = 64 * 1024;
const OUTPUT_DRAIN_TIME: Duration = Duration::from_millis(500);
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Probe {
    path: PathBuf,
    digest: String,
    isolated: bool,
    textures: bool,
    mods: bool,
    inspect: bool,
    skip_intro: bool,
    trace: bool,
}
fn probe(path: &Path) -> Result<Probe> {
    let mut path = path.canonicalize()?;
    if path.is_dir() && path.extension().is_some_and(|extension| extension == "app") {
        path = path.join("Contents/MacOS").join(PROGRAM).canonicalize()?;
    }
    ensure!(
        path.file_stem().is_some_and(|name| name == PROGRAM)
            && path.is_file()
            && path.metadata()?.len() <= 256 * 1024 * 1024,
        "Choose the Conker Recomp executable or application"
    );
    let bytes = fs::read(&path)?;
    // These are compatibility hints used to reject older builds, not proof of
    // authenticity. The user must select a trusted local executable explicitly.
    let has = |text: &[u8]| bytes.split(|&byte| byte == 0).any(|word| word == text);
    let isolated = has(b"RECOMPLAUNCHER_DATA")
        && has(b"[conker] RECOMPLAUNCHER_DATA must be an absolute path\n");
    let textures = has(b"CONKER_TEXTURE_PACKS") && has(b"texture pack ");
    let mods = has(b"[conker] mod %s %s: %s\n");
    let inspect = has(b"CONKER_INSPECT") && has(b"[conker] inspect: picked %s\n");
    let trace = has(b"CONKER_STUDIO_VM") && has(b"[studio-vm1] %u %u %u %u %u\n");
    Ok(Probe {
        path,
        trace,
        digest: projects::fingerprint(&bytes),
        isolated,
        textures,
        mods,
        inspect,
        skip_intro: has(b"CONKER_SKIP_INTRO"),
    })
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Observation {
    kind: String,
    slot: Option<usize>,
    scene: Option<usize>,
    hash: Option<String>,
    model: Option<usize>,
    position: Option<[f32; 3]>,
}
#[derive(Serialize, PartialEq)]
struct Branch {
    scene: u32,
    program: u32,
    from: u32,
    to: u32,
    op: u32,
}
impl Branch {
    fn parse(line: &str) -> Option<Self> {
        let mut fields = line.strip_prefix("[studio-vm1] ")?.split_whitespace();
        let mut number = || fields.next()?.parse::<u32>().ok();
        let branch = Self {
            scene: number()?,
            program: number()?,
            from: number()?,
            to: number()?,
            op: number()?,
        };
        (fields.next().is_none()
            && branch.scene < 69
            && branch.program < 204
            && matches!(branch.op, 16 | 17)
            && [branch.from, branch.to]
                .iter()
                .all(|offset| (32..65536).contains(offset) && offset % 2 == 0))
        .then_some(branch)
    }
}
#[derive(Default, Serialize)]
struct Report {
    trace_enabled: bool,
    // The script mod under test, or none for a texture pack.
    #[serde(skip)]
    mod_id: Option<String>,
    branches: Vec<Branch>,
    version: Option<String>,
    accepted: Option<bool>,
    picks: Vec<Observation>,
}
impl Report {
    // Retain only typed observations. Never save full console lines, addresses,
    // filesystem paths or machine information in the project or build manifest.
    fn line(&mut self, line: &str) {
        if self.trace_enabled && self.branches.len() < 512 {
            if let Some(edge) = Branch::parse(line) {
                if !self.branches.contains(&edge) {
                    self.branches.push(edge)
                }
                return;
            }
        }
        if let Some(version) = line
            .strip_prefix("[conker] Conker's Bad Fur Day Recompiled ")
            .and_then(|text| text.split_whitespace().next())
        {
            if version.len() < 90
                && version
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b".-_".contains(&byte))
            {
                self.version = Some(version.into());
            }
        }
        if line.starts_with("[conker] texture pack studio.rtz") {
            self.accepted = Some(line == "[conker] texture pack studio.rtz");
        }
        if let Some(state) = self.mod_id.as_deref().and_then(|id| {
            line.strip_prefix("[conker] mod ")?
                .strip_prefix(id)?
                .strip_prefix(' ')?
                .split_once(": ")
        }) {
            self.accepted = Some(state.1 == "on");
        }
        if let Some(rest) = line.strip_prefix("[conker] inspect: picked ") {
            let mut words = rest.split_whitespace();
            let kind = words
                .next()
                .filter(|kind| {
                    matches!(*kind, "ACTOR" | "PROP" | "SPRITE" | "LEVEL" | "ATTACHMENT")
                })
                .unwrap_or("OTHER");
            let slot = words.next().and_then(|word| word.parse().ok());
            if self.picks.len() >= 16 {
                self.picks.remove(0);
            }
            self.picks.push(Observation {
                kind: kind.into(),
                slot,
                ..Default::default()
            });
            return;
        }
        if let Some(pick) = self.picks.last_mut() {
            let line = line.trim();
            if let Some(scene) = line
                .strip_prefix("scene ")
                .and_then(|text| text.split(',').next())
            {
                pick.scene = scene
                    .parse::<usize>()
                    .ok()
                    .filter(|scene_id| *scene_id < 69)
            }
            if let Some(hash) = line.strip_prefix("texture hash ") {
                if hash.len() == 16 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                    pick.hash = Some(hash.to_ascii_lowercase())
                }
            }
            if line.starts_with("actor ") || line.starts_with("prop ") {
                pick.model = line
                    .split_once(": model ")
                    .and_then(|(_, text)| text.split_whitespace().next()?.parse().ok());
                let mut args = line
                    .split_once("position ")
                    .into_iter()
                    .flat_map(|(_, text)| text.trim_end_matches(',').split_whitespace())
                    .take(3)
                    .filter_map(|word| {
                        word.trim_end_matches(',')
                            .parse::<f32>()
                            .ok()
                            .filter(|value| value.is_finite())
                    });
                if let (Some(x), Some(y), Some(z)) = (args.next(), args.next(), args.next()) {
                    pick.position = Some([x, y, z])
                }
            }
        }
    }
}

struct Run {
    // Keep the profile alive for precisely the lifetime of this child.
    child: Child,
    // Disconnects once every writer has closed the game's output.
    output_closed: Receiver<()>,
    profile: tempfile::TempDir,
    log_offset: u64,
}
// Bundled and desktop launches redirect stdout into this file. Limit each
// read and leave incomplete lines for the next poll. The file is inside this
// run's fresh profile and goes away with it.
fn read_log(path: &Path, offset: &mut u64, report: &Mutex<Report>) -> std::io::Result<()> {
    if path.is_symlink() {
        return Ok(());
    }
    let mut input = fs::File::open(path)?;
    let size = input.metadata()?.len();
    if size < *offset {
        *offset = 0
    }
    if size == *offset {
        return Ok(());
    }
    input.seek(SeekFrom::Start(*offset))?;
    let mut bytes = Vec::new();
    input.take(2 * 1024 * 1024).read_to_end(&mut bytes)?;
    let Some(end) = bytes.iter().rposition(|byte| *byte == b'\n') else {
        if bytes.len() >= 2 * 1024 * 1024 {
            *offset += bytes.len() as u64
        }
        return Ok(());
    };
    let mut report = report.lock().unwrap();
    for line in String::from_utf8_lossy(&bytes[..=end]).lines() {
        report.line(line)
    }
    *offset += end as u64 + 1;
    Ok(())
}
impl Drop for Run {
    fn drop(&mut self) {
        if !matches!(self.child.try_wait(), Ok(Some(_))) {
            let _ = self.child.kill();
        }
        let _ = self.child.wait();
        // Collect the last lines, but never wait for a helper process that
        // inherited the pipe. The reader thread then ends with that helper.
        let _ = self.output_closed.recv_timeout(OUTPUT_DRAIN_TIME);
    }
}
// Game output is not guaranteed to be UTF-8 or to contain line breaks. Closing
// the pipe early would make the game's next write fail, so read to the end.
fn read_output(output: impl Read, report: &Mutex<Report>) {
    let mut output = BufReader::new(output);
    let mut line = Vec::new();
    loop {
        line.clear();
        match output
            .by_ref()
            .take(OUTPUT_LINE_LIMIT)
            .read_until(b'\n', &mut line)
        {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let text = String::from_utf8_lossy(&line);
        report
            .lock()
            .unwrap()
            .line(text.trim_end_matches(['\r', '\n']));
    }
}
fn watch_output(output: impl Read + Send + 'static, report: Arc<Mutex<Report>>) -> Receiver<()> {
    let (open, closed) = channel();
    std::thread::spawn(move || {
        read_output(output, &report);
        drop(open);
    });
    closed
}
// Xlib falls back to ~/.Xauthority, which the private HOME hides from the game.
fn x_authority(value: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    value
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| Some(home?.join(".Xauthority")).filter(|path| path.is_file()))
}
#[derive(Default)]
struct StateData {
    runtime: Option<Probe>,
    run: Option<Run>,
    report: Arc<Mutex<Report>>,
    exit: Option<String>,
    package: Option<String>,
}
#[derive(Default)]
pub struct Playtest(Mutex<StateData>);
impl Playtest {
    pub fn stop(&self) {
        let mut state = self.0.lock().unwrap();
        if state.run.take().is_some() {
            state.exit = Some("Stopped".into())
        }
    }
    fn snapshot(&self) -> Value {
        let mut state = self.0.lock().unwrap();
        let report = state.report.clone();
        if let Some(run) = state.run.as_mut() {
            let _ = read_log(
                &run.profile.path().join("conker-recomp-data/last-run.log"),
                &mut run.log_offset,
                &report,
            );
        }
        if let Some(status) = state
            .run
            .as_mut()
            .and_then(|run| run.child.try_wait().ok().flatten())
        {
            state.exit = Some(if status.success() {
                "Exited".into()
            } else {
                "Runtime exited with an error".into()
            });
            state.run = None;
        }
        let data = json!({"running":state.run.is_some(),"exit":state.exit,"package":state.package,"report":*state.report.lock().unwrap()});
        data
    }
}

#[tauri::command]
pub async fn choose_runtime(
    window: tauri::Window,
    state: State<'_, Playtest>,
) -> Result<Option<Value>, String> {
    if window.label() != "main" {
        return Err("Choose Recomp in the main window".into());
    }
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Choose a trusted Conker Recomp application or executable")
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let path = file.path().to_owned();
    let selected = tauri::async_runtime::spawn_blocking(move || probe(&path))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    let mut current = state.0.lock().unwrap();
    if current.run.is_some() {
        return Err("Stop the current test first".into());
    }
    let value = json!(selected);
    current.runtime = Some(selected);
    current.exit = None;
    current.package = None;
    current.report = Default::default();
    Ok(Some(value))
}
#[tauri::command]
pub fn test_state(state: State<Playtest>) -> Value {
    state.snapshot()
}
#[tauri::command]
pub fn test_stop(window: tauri::Window, state: State<Playtest>) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Stop in the main window".into());
    }
    state.stop();
    Ok(state.snapshot())
}

// Mod IDs follow the rules of a C identifier.
fn valid_mod_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !id.as_bytes()[0].is_ascii_digit()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

fn start(
    state: &Playtest,
    rom: &Path,
    bytes: &[u8],
    mod_id: Option<&str>,
    signature: &str,
    skip: bool,
    trace: bool,
) -> Result<()> {
    ensure!(
        bytes.starts_with(b"PK\x03\x04") && bytes.len() < 192 * 1024 * 1024,
        "Choose a Studio package under 192 MiB"
    );
    ensure!(mod_id.is_none_or(valid_mod_id), "Invalid mod ID");
    let selected = state
        .0
        .lock()
        .unwrap()
        .runtime
        .clone()
        .context("Choose a trusted executable first")?;
    ensure!(
        selected.isolated
            && if mod_id.is_some() {
                selected.mods
            } else {
                selected.textures
            },
        "This Recomp cannot load the package in an isolated test"
    );
    ensure!(
        selected.digest == signature && probe(&selected.path)?.digest == signature,
        "Runtime changed. Select it again."
    );
    ensure!(!trace || selected.trace, "No Studio VM hook in this build");
    ensure!(
        !skip || selected.skip_intro,
        "This build cannot skip the intro"
    );
    let profile = tempfile::Builder::new()
        .prefix("studio-playtest-")
        .tempdir()?;
    let dir = profile.path().canonicalize()?;
    let data = dir.join("conker-recomp-data");
    fs::create_dir_all(&data)?;
    // A private verified copy avoids both source writes and races after the picker.
    fs::write(data.join("conker_us.z64"), native::verified_rom(rom)?)?;
    let (folder, file) = match mod_id {
        Some(_) => ("mods", "studio.nrm"),
        None => ("texture_packs", "studio.rtz"),
    };
    fs::create_dir(data.join(folder))?;
    projects::atomic(&data.join(folder).join(file), bytes, true)?;
    // Recomp leaves a new mod off until something turns it on.
    if let Some(id) = mod_id {
        fs::write(
            data.join("mods.json"),
            serde_json::to_vec(&json!({"enabled_mods": [id], "mod_order": [id]}))?,
        )?;
    }
    let mut command = Command::new(&selected.path);
    command
        .current_dir(&dir)
        .env_clear()
        .env("RECOMPLAUNCHER_DATA", &dir)
        .env("HOME", &dir)
        .env("TMPDIR", &dir)
        .env("CONKER_DISPLAY", "windowed")
        .env("CONKER_TEXTURE_PACKS", "1")
        .env("CONKER_INSPECT", if selected.inspect { "1" } else { "0" })
        .env("CONKER_STUDIO_VM", if trace { "1" } else { "0" })
        .env("CONKER_SKIP_INTRO", if skip { "1" } else { "0" })
        .env("CONKER_AUDIO", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    for name in [
        "DISPLAY",
        "WAYLAND_DISPLAY",
        "XDG_RUNTIME_DIR",
        "SYSTEMROOT",
    ] {
        if let Some(value) = env::var_os(name) {
            command.env(name, value);
        }
    }
    if cfg!(target_os = "linux") {
        if let Some(path) = x_authority(env::var_os("XAUTHORITY"), dirs::home_dir()) {
            command.env("XAUTHORITY", path);
        }
    }
    let mut current = state.0.lock().unwrap();
    ensure!(
        current.run.is_none()
            && current
                .runtime
                .as_ref()
                .is_some_and(|runtime| runtime.digest == signature),
        "Test in progress or runtime changed"
    );
    let mut child = command.spawn().context("Could not launch Recomp")?;
    let output = child.stdout.take().context("Missing runtime output")?;
    current.report = Arc::new(Mutex::new(Report {
        trace_enabled: trace,
        mod_id: mod_id.map(Into::into),
        ..Default::default()
    }));
    current.exit = None;
    current.package = Some(projects::fingerprint(bytes));
    let output_closed = watch_output(output, current.report.clone());
    current.run = Some(Run {
        child,
        output_closed,
        profile,
        log_offset: 0,
    });
    Ok(())
}
#[tauri::command]
pub async fn test_start(
    window: tauri::Window,
    lib: State<'_, Library>,
    request: tauri::ipc::Request<'_>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Start in the main window".into());
    }
    let rom = lib
        .0
        .lock()
        .unwrap()
        .rom
        .clone()
        .ok_or("Open the source ROM first")?;
    let signature = request
        .headers()
        .get("x-runtime")
        .and_then(|value| value.to_str().ok())
        .ok_or("Choose a runtime")?
        .to_owned();
    let trace = request
        .headers()
        .get("x-trace")
        .is_some_and(|value| value == "1");
    let skip = request
        .headers()
        .get("x-skip")
        .is_some_and(|value| value == "1");
    let mod_id = request
        .headers()
        .get("x-mod")
        .map(|value| value.to_str().map(str::to_owned))
        .transpose()
        .map_err(|_| "Invalid mod ID")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("No test package".into());
    };
    let bytes = bytes.clone();
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Playtest>();
        start(
            &state,
            &rom,
            &bytes,
            mod_id.as_deref(),
            &signature,
            skip,
            trace,
        )
        .map_err(|error| error.to_string())?;
        Ok(state.snapshot())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_scoped_unique_transitions() {
        let mut report = Report::default();
        let line = "[studio-vm1] 29 200 60 118 16";
        report.line(line);
        assert!(report.branches.is_empty());
        report.trace_enabled = true;
        for input in [
            line,
            line,
            "[studio-vm1] 69 200 60 118 16",
            "[studio-vm1] 29 200 60 117 16",
            "[studio-vm1] 29 200 60 118 25",
            "[studio-vm1] 29 200 60 118 16 trailing",
        ] {
            report.line(input)
        }
        assert_eq!(report.branches.len(), 1);
        assert_eq!(report.branches[0].to, 118);
    }
    #[test]
    fn output_survives_invalid_text_and_missing_line_breaks() {
        let mut bytes = b"caf\xe9 \xff\r\n".to_vec();
        bytes.extend(vec![b'x'; OUTPUT_LINE_LIMIT as usize * 2]);
        bytes.extend(b"\n[conker] texture pack studio.rtz\r\n");
        bytes.extend(b"[conker] inspect: picked PROP 10");
        let report = Mutex::new(Report::default());
        read_output(&bytes[..], &report);
        let report = report.into_inner().unwrap();
        assert_eq!(report.accepted, Some(true));
        assert_eq!(report.picks[0].slot, Some(10));
    }
    #[cfg(unix)]
    #[test]
    fn stopping_does_not_wait_for_a_helper_holding_the_pipe() {
        let mut child = Command::new("/bin/sh")
            .args([
                "-c",
                "sleep 5 & echo '[conker] texture pack studio.rtz'; wait",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let report = Arc::new(Mutex::new(Report::default()));
        let output_closed = watch_output(child.stdout.take().unwrap(), report.clone());
        while report.lock().unwrap().accepted.is_none() {
            std::thread::sleep(Duration::from_millis(5));
        }
        let run = Run {
            child,
            output_closed,
            profile: tempfile::tempdir().unwrap(),
            log_offset: 0,
        };
        let begin = Instant::now();
        drop(run);
        assert!(begin.elapsed() < Duration::from_secs(3));
    }
    #[test]
    fn finds_the_x11_credentials_hidden_by_the_private_home() {
        let home = tempfile::tempdir().unwrap();
        let find = |value: Option<&str>| {
            x_authority(value.map(OsString::from), Some(home.path().to_owned()))
        };
        assert_eq!(find(None), None);
        let fallback = home.path().join(".Xauthority");
        fs::write(&fallback, []).unwrap();
        assert_eq!(find(None), Some(fallback.clone()));
        assert_eq!(find(Some("")), Some(fallback));
        assert_eq!(
            find(Some("/run/user/1/xauth")),
            Some("/run/user/1/xauth".into())
        );
        assert_eq!(x_authority(None, None), None);
    }
    #[test]
    fn incrementally_reads_bundled_runtime_log() {
        let temp = tempfile::tempdir().unwrap();
        let log_path = temp.path().join("last-run.log");
        let report = Mutex::new(Report::default());
        let mut offset = 0;
        let first =
            "[conker] texture pack studio.rtz\n[conker] inspect: picked PROP 10\n    scene ";
        fs::write(&log_path, first).unwrap();
        read_log(&log_path, &mut offset, &report).unwrap();
        assert_eq!(report.lock().unwrap().picks[0].scene, None);
        fs::write(&log_path, format!("{first}29, tag 1234\n")).unwrap();
        for _ in 0..2 {
            read_log(&log_path, &mut offset, &report).unwrap()
        }
        let result = report.lock().unwrap();
        assert_eq!(result.accepted, Some(true));
        assert_eq!(result.picks.len(), 1);
        assert_eq!(result.picks[0].scene, Some(29));
    }
    #[test]
    #[ignore = "requires TEST_ROM, TEST_RECOMP, and TEST_MOD with its TEST_MOD_ID"]
    fn starts_recomp_with_a_script_mod() {
        let input = |name: &str| env::var(name).unwrap();
        let runtime = probe(Path::new(&input("TEST_RECOMP"))).unwrap();
        assert!(runtime.isolated && runtime.mods);
        let digest = runtime.digest.clone();
        let playtest = Playtest(Mutex::new(StateData {
            runtime: Some(runtime),
            ..Default::default()
        }));
        start(
            &playtest,
            Path::new(&input("TEST_ROM")),
            &fs::read(input("TEST_MOD")).unwrap(),
            Some(&input("TEST_MOD_ID")),
            &digest,
            true,
            false,
        )
        .unwrap();
        let mut state = playtest.snapshot();
        for _ in 0..100 {
            if !state["report"]["accepted"].is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
            state = playtest.snapshot();
        }
        assert_eq!(state["report"]["accepted"], true);
        // Give a mod that fails to load time to stop the game.
        std::thread::sleep(Duration::from_secs(3));
        assert_eq!(playtest.snapshot()["running"], true);
        playtest.stop();
    }
    #[test]
    fn reports_only_the_mod_under_test() {
        let mut report = Report {
            mod_id: Some("studio_test".into()),
            ..Default::default()
        };
        report.line("[conker] mod conker_speedrun 1.0.0: off");
        report.line("[conker] mod studio_test_2 1.0.0: on");
        assert_eq!(report.accepted, None);
        report.line("[conker] mod studio_test 1.0.0: off");
        assert_eq!(report.accepted, Some(false));
        report.line("[conker] mod studio_test 1.0.0: on");
        assert_eq!(report.accepted, Some(true));
        assert!(valid_mod_id("studio_test"));
        for id in ["", "1mod", "studio test", "a\"b", &"a".repeat(65)] {
            assert!(!valid_mod_id(id), "{id}");
        }
    }
    #[test]
    fn parses_only_typed_inspection_data() {
        let mut report = Report::default();
        for line in [
            "[conker] texture pack studio.rtz (not loaded)",
            "[conker] inspect: picked PROP 10",
            "    scene 29, tag 5000000A, frame buffer pixel 0, 0",
            "    texture hash D33F9100435AFF2D",
            "    prop 10 at 00000000: position -948 56 -76, model data 00000000; record:",
        ] {
            report.line(line)
        }
        assert_eq!(report.picks[0].scene, Some(29));
        assert_eq!(report.picks[0].slot, Some(10));
        assert_eq!(report.picks[0].position, Some([-948., 56., -76.]));
        assert_eq!(report.picks[0].hash.as_deref(), Some("d33f9100435aff2d"));
        assert_eq!(report.accepted, Some(false));
        report.line("[conker] texture pack studio.rtz");
        assert_eq!(report.accepted, Some(true));
        report.line("[conker] inspect: picked ACTOR 32 MODEL 114");
        report.line(
            "    actor 32 at 00000000: model 114 (bank 1 entry), kind 2, position 3.5 1.0 12.0",
        );
        assert_eq!(report.picks[1].model, Some(114));
        assert_eq!(report.picks[1].position, Some([3.5, 1., 12.]));
    }
}
