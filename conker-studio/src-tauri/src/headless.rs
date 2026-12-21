// Private, length-prefixed pipe to the local MCP process. No sockets or
// WebView. Only keys admitted by the same scan as the desktop are readable.
use super::*;
use std::io::{self, BufRead, Write};
pub fn run() -> anyhow::Result<()> {
    let mut args = env::args_os().skip(2);
    let rom = PathBuf::from(
        args.next()
            .ok_or_else(|| anyhow::anyhow!("Specify a ROM"))?,
    );
    let pack = args.next().filter(|a| !a.is_empty()).map(PathBuf::from);
    let cache = dirs::cache_dir()
        .ok_or_else(|| anyhow::anyhow!("No cache"))?
        .join("tools.cbfd.viewer/models-v3");
    let (base, hd, mut studio) = native::import(&rom, pack.as_deref(), &cache, None, &|p, _| {
        eprintln!("Progress {p}");
        Ok(())
    })?;
    let state = Library::default();
    let mut data = scan_with_hd(
        cache.join(base).canonicalize()?,
        hd.map(|h| cache.join(h).canonicalize()).transpose()?,
        state.clone(),
        HashMap::new(),
        |_| {},
    )
    .map_err(anyhow::Error::msg)?;
    let mut extras = vec![];
    for extra in args {
        match layers::load(&state, Path::new(&extra), &cache, None) {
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
    for line in io::stdin().lock().lines() {
        let key = line?;
        if key == "studio.json" {
            send(&studio.index)?;
            continue;
        }
        if let Some(b) = studio.files.get(&key) {
            send(b)?;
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
                if let Ok(b) = fs::read(path) {
                    send(&b)?;
                    continue;
                }
            }
        }
        send(&[])?;
    }
    Ok(())
}
