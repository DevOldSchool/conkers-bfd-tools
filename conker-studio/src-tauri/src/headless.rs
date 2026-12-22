// Private, length-prefixed pipe to the local MCP process. No sockets or
// WebView. Only keys admitted by the same scan as the desktop are readable.
use super::*;
use std::{
    io::{self, BufRead, Write},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Sender},
    },
};

// The client closes the pipe to cancel an import, which lets this process
// remove its temporary folder. Requests already sent still get their replies.
fn read_requests(
    input: impl BufRead,
    requests: Sender<io::Result<String>>,
    cancelled: &AtomicBool,
) {
    let mut is_waiting = false;
    for line in input.lines() {
        is_waiting = true;
        let failed = line.is_err();
        if requests.send(line).is_err() || failed {
            return;
        }
    }
    if !is_waiting {
        cancelled.store(true, Ordering::Release);
    }
}
pub fn run() -> anyhow::Result<()> {
    let mut args = env::args_os().skip(2);
    let rom = PathBuf::from(
        args.next()
            .ok_or_else(|| anyhow::anyhow!("Specify a ROM"))?,
    );
    let pack = args
        .next()
        .filter(|argument| !argument.is_empty())
        .map(PathBuf::from);
    let cache = dirs::cache_dir()
        .ok_or_else(|| anyhow::anyhow!("No cache"))?
        .join("tools.cbfd.viewer/models-v3");
    let cancelled = Arc::new(AtomicBool::new(false));
    let (sender, requests) = channel();
    let flag = cancelled.clone();
    std::thread::spawn(move || read_requests(io::stdin().lock(), sender, &flag));
    let check_cancelled = || {
        anyhow::ensure!(!cancelled.load(Ordering::Acquire), "Cancelled");
        Ok(())
    };
    let (base, hd, mut studio) =
        native::import(&rom, pack.as_deref(), &cache, None, &|percent, _| {
            check_cancelled()?;
            eprintln!("Progress {percent}");
            Ok(())
        })?;
    let state = Library::default();
    let mut data = scan_with_hd(
        cache.join(base).canonicalize()?,
        hd.map(|folder| cache.join(folder).canonicalize())
            .transpose()?,
        state.clone(),
        HashMap::new(),
        |_| {},
    )
    .map_err(anyhow::Error::msg)?;
    let mut extras = vec![];
    for extra in args {
        let layer = layers::load(&state, Path::new(&extra), &cache, None, &|_, _| {
            check_cancelled()
        });
        check_cancelled()?;
        match layer {
            Ok(layer) => extras.push(layer),
            Err(_) => extras.push(json!({"error":"Additional pack unavailable"})),
        }
    }
    data["modelCulling"] = json!(std::mem::take(&mut studio.model_culling));
    data["layers"] = json!(extras);
    let files = state.0.lock().unwrap();
    let mut pipe = io::stdout().lock();
    let mut send = |bytes: &[u8]| -> io::Result<()> {
        pipe.write_all(&(bytes.len() as u32).to_le_bytes())?;
        pipe.write_all(bytes)?;
        pipe.flush()
    };
    send(&serde_json::to_vec(&data)?)?;
    send(&studio.index)?;
    for line in requests {
        let key = line?;
        if key == "studio.json" {
            send(&studio.index)?;
            continue;
        }
        if let Some(bytes) = studio.files.get(&key) {
            send(bytes)?;
            continue;
        }
        if let Some(png) = studio.picture(&key) {
            send(&png?)?;
            continue;
        }
        if files.allowed.contains(&key) || files.layers.contains_key(&key) {
            let path = if let Some(path) = files.layers.get(&key) {
                path.clone()
            } else if let Some(name) = key.strip_prefix("hd/") {
                files.hd.as_ref().unwrap().join(name)
            } else {
                files.root.join(&key)
            };
            if path.canonicalize().ok().as_ref() == Some(&path) {
                if let Ok(bytes) = fs::read(path) {
                    send(&bytes)?;
                    continue;
                }
            }
        }
        send(&[])?;
    }
    Ok(())
}

#[test]
fn closed_input_cancels_only_without_waiting_requests() {
    let read = |input: &[u8]| {
        let (sender, requests) = channel();
        let cancelled = AtomicBool::new(false);
        read_requests(input, sender, &cancelled);
        let keys: Vec<_> = requests.iter().map(|line| line.ok()).collect();
        (keys, cancelled.into_inner())
    };
    assert_eq!(read(b""), (vec![], true));
    assert_eq!(
        read(b"studio.json\na.png\n"),
        (
            vec![Some("studio.json".into()), Some("a.png".into())],
            false
        )
    );
    assert_eq!(read(b"\xff\nnext\n"), (vec![None], false));
}
