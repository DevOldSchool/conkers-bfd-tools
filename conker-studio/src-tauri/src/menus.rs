use tauri::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager,
};

type Entry = (&'static str, &'static str, Option<&'static str>);

const PROJECT: &[Entry] = &[
    ("new", "New Project…", Some("CmdOrCtrl+N")),
    ("open", "Open Project…", Some("CmdOrCtrl+O")),
    ("recent", "Recent Projects…", None),
    ("save", "Save Project", Some("CmdOrCtrl+S")),
    ("save-as", "Save Project As…", Some("CmdOrCtrl+Shift+S")),
];
const SETTINGS: &[Entry] = &[("settings", "Settings…", Some("CmdOrCtrl+Comma"))];
const WORKSPACES: &[Entry] = &[
    ("workspace-1", "Models", Some("CmdOrCtrl+1")),
    ("workspace-2", "Textures", Some("CmdOrCtrl+2")),
    ("workspace-3", "Audio", Some("CmdOrCtrl+3")),
    ("workspace-4", "Scenes", Some("CmdOrCtrl+4")),
    ("workspace-5", "Mod Builder", Some("CmdOrCtrl+5")),
];
// No shortcut: the webview handles it so text fields retain native undo.
const HISTORY: &[Entry] = &[
    ("undo", "Undo Project Change", None),
    ("redo", "Redo Project Change", None),
];
const CREDITS: &[Entry] = &[("credits", "Credits && Licenses…", None)];
const TOOLS: &[Entry] = &[
    ("assets", "Find Asset…", Some("CmdOrCtrl+K")),
    ("commands", "Command Palette…", None),
    ("issues", "Problems and Output…", None),
];

fn insert(
    app: &AppHandle,
    menu: &Submenu<tauri::Wry>,
    at: usize,
    entries: &[Entry],
) -> tauri::Result<()> {
    for (offset, &(id, label, shortcut)) in entries.iter().enumerate() {
        let item = MenuItem::with_id(app, format!("studio-{id}"), label, true, shortcut)?;
        menu.insert(&item, at + offset)?;
    }
    Ok(())
}

fn insert_view(app: &AppHandle, view: &Submenu<tauri::Wry>) -> tauri::Result<()> {
    insert(app, view, 0, WORKSPACES)?;
    view.insert(&PredefinedMenuItem::separator(app)?, WORKSPACES.len())?;
    insert(app, view, WORKSPACES.len() + 1, TOOLS)
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    if !cfg!(target_os = "macos") {
        return build_desktop(app);
    }

    // Retain the system About, Services, Edit, Window and Quit actions.
    let menu = Menu::default(app)?;
    for (index, item) in menu.items()?.iter().enumerate() {
        let Some(sub) = item.as_submenu() else {
            continue;
        };
        if index == 0 {
            sub.insert(&PredefinedMenuItem::separator(app)?, 2)?;
            insert(app, sub, 2, SETTINGS)?;
            continue;
        }
        match sub.text()?.as_str() {
            "Help" => insert(app, sub, 0, CREDITS)?,
            "File" => {
                sub.insert(&PredefinedMenuItem::separator(app)?, 0)?;
                insert(app, sub, 0, PROJECT)?;
            }
            // Below the system Undo and Redo, which act on text only.
            "Edit" => {
                insert(app, sub, 2, HISTORY)?;
                sub.insert(&PredefinedMenuItem::separator(app)?, 2)?;
            }
            "View" => {
                sub.insert(&PredefinedMenuItem::separator(app)?, 0)?;
                insert_view(app, sub)?;
            }
            _ => {}
        }
    }
    Ok(menu)
}

// Tauri's default Linux menu omits File, and neither Windows nor Linux supplies View.
fn build_desktop(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    use tauri::menu::AboutMetadata;

    let file = Submenu::new(app, "&File", true)?;
    insert(app, &file, 0, PROJECT)?;
    file.append(&PredefinedMenuItem::separator(app)?)?;
    file.append(&MenuItem::with_id(
        app,
        "studio-close",
        "Close Window",
        true,
        Some("Ctrl+W"),
    )?)?;

    let edit = Submenu::new(app, "&Edit", true)?;
    insert(app, &edit, 0, SETTINGS)?;
    edit.insert(&PredefinedMenuItem::separator(app)?, 0)?;
    insert(app, &edit, 0, HISTORY)?;

    let view = Submenu::new(app, "&View", true)?;
    insert_view(app, &view)?;
    let about = AboutMetadata {
        name: Some(app.package_info().name.clone()),
        version: Some(app.package_info().version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let help = Submenu::with_items(
        app,
        "&Help",
        true,
        &[&PredefinedMenuItem::about(
            app,
            Some("About Conker Studio"),
            Some(about),
        )?],
    )?;
    insert(app, &help, 0, CREDITS)?;
    Menu::with_items(app, &[&file, &edit, &view, &help])
}

pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let Some(action) = event.id().as_ref().strip_prefix("studio-") else {
        return;
    };
    let windows = app.webview_windows();
    let Some(view) = windows
        .values()
        .find(|window| window.is_focused().unwrap_or(false))
    else {
        return;
    };
    if action == "close" {
        // Use CloseRequested so the main editor can save or cancel.
        if let Err(error) = view.close() {
            eprintln!("Could not close Studio window: {error}");
        }
        return;
    }
    let action = serde_json::json!(action);
    if let Err(error) = view.eval(format!(
        "window.dispatchEvent(new CustomEvent('studio-menu', {{detail:{action}}}))"
    )) {
        eprintln!("Could not deliver Studio menu command: {error}");
    }
}
