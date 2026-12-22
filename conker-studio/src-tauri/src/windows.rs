mod geometry;
use super::*;
use geometry::fit_axis;
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{ipc::Channel, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
pub struct Views {
    channels: Mutex<HashMap<String, Channel<Value>>>,
    next: AtomicUsize,
}
// Close requests must cover jobs, live grants, and work in the process of
// being snapshotted, including the macOS application Quit command.
pub fn request_close(app: &tauri::AppHandle) -> bool {
    let Some(main) = app.get_webview_window("main") else {
        return false;
    };
    let attached = app
        .state::<Views>()
        .channels
        .lock()
        .unwrap()
        .contains_key("main");
    let dirty = app
        .state::<projects::Projects>()
        .dirty
        .load(Ordering::Acquire);
    if !attached && !dirty {
        return false;
    }
    main.eval("window.dispatchEvent(new Event('studio-close'))")
        .is_ok()
        || dirty
}
// Project names come from project files, so keep the title to one short line.
fn clean_title(title: &str) -> String {
    title
        .chars()
        .filter(|character| !character.is_control())
        .take(120)
        .collect()
}
#[tauri::command]
pub fn set_title(window: tauri::Window, title: String) -> Result<(), String> {
    window
        .set_title(&clean_title(&title))
        .map_err(|error| error.to_string())
}
#[tauri::command]
pub fn join_views(window: tauri::Window, views: State<Views>, channel: Channel<Value>) -> String {
    let label = window.label().to_owned();
    views
        .channels
        .lock()
        .unwrap()
        .insert(label.clone(), channel);
    label
}
#[tauri::command]
pub fn post_view(
    window: tauri::Window,
    views: State<Views>,
    target: String,
    message: Value,
) -> Result<(), String> {
    let sender = window.label();
    if sender != "main" && target != "main" {
        return Err("Send changes to the main editor".into());
    }
    let channel = views
        .channels
        .lock()
        .unwrap()
        .get(&target)
        .cloned()
        .ok_or("View closed")?;
    channel
        .send(json!({"from":sender,"message":message}))
        .map_err(|_| "View disconnected".into())
}
pub fn closed(window: &tauri::Window) {
    let views = window.state::<Views>();
    let mut map = views.channels.lock().unwrap();
    map.remove(window.label());
    let main = map.get("main").cloned();
    drop(map);
    if let Some(channel) = main {
        let _ = channel.send(json!({"from":window.label(),"message":{"type":"closed"}}));
    } else if window.label() == "main" {
        for view in window.webview_windows().values() {
            if view.label() != "main" {
                let _ = view.destroy();
            }
        }
    }
}
#[tauri::command]
pub async fn open_view(
    window: tauri::Window,
    views: State<'_, Views>,
    panel: bool,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("Open views from the main editor".into());
    }
    let label = format!("view-{}", views.next.fetch_add(1, Ordering::Relaxed));
    let url = format!("index.html?secondary={label}");
    let builder =
        WebviewWindowBuilder::new(window.app_handle(), &label, WebviewUrl::App(url.into()));
    let builder = if panel {
        builder
            .title("Conker Studio · Inspector")
            .inner_size(410., 730.)
            .min_inner_size(300., 320.)
    } else {
        builder
            .title("Conker Studio · Second view")
            .inner_size(1200., 800.)
            .min_inner_size(760., 540.)
    };
    builder
        .center()
        .build()
        .map_err(|error| error.to_string())?;
    Ok(label)
}
fn restore_window(
    view: &tauri::WebviewWindow,
    screen: Option<&tauri::Monitor>,
) -> tauri::Result<()> {
    view.unminimize()?;
    if view.is_fullscreen()? {
        view.set_fullscreen(false)?;
    }
    if view.is_maximized()? {
        view.unmaximize()?;
    }
    if let Some(screen) = screen {
        let area = screen.work_area();
        let scale = screen.scale_factor();
        let ratio = scale / view.scale_factor()?;
        let outer = view.outer_size()?;
        let inner = view.inner_size()?;
        let (x, width) = fit_axis(
            area.position.x,
            area.size.width,
            outer.width,
            inner.width,
            ratio,
        );
        let (y, height) = fit_axis(
            area.position.y,
            area.size.height,
            outer.height,
            inner.height,
            ratio,
        );
        view.set_position(tauri::PhysicalPosition::new(x, y))?;
        view.set_size(tauri::LogicalSize::new(
            width as f64 / scale,
            height as f64 / scale,
        ))?;
    } else {
        view.center()?;
    }
    view.show()?;
    view.set_focus()
}

#[tauri::command]
pub fn recover_views(window: tauri::Window) -> Result<(), String> {
    let main = window
        .get_webview_window("main")
        .ok_or("Main window unavailable")?;
    let screen = main
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| main.primary_monitor().ok().flatten());
    let mut errors = vec![];
    for view in window.webview_windows().values() {
        if view.label() != "main" {
            if let Err(error) = restore_window(view, screen.as_ref()) {
                errors.push(format!("{} · {error}", view.label()));
            }
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::clean_title;

    #[test]
    fn title_stays_on_one_short_line() {
        assert_eq!(clean_title("Bee\n swap · Edited"), "Bee swap · Edited");
        assert_eq!(clean_title(&"é".repeat(400)).chars().count(), 120);
    }
}
