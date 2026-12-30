use tauri::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager,
};

type Entry = (&'static str, &'static str, Option<&'static str>);

const PROJECT: &[Entry] = &[
    ("new", "New Project…", Some("CmdOrCtrl+N")),
    ("open", "Open Project…", Some("CmdOrCtrl+O")),
    ("recent", "Recent Projects…", None),
];
const SOURCES: &[Entry] = &[
    ("open-rom", "Open ROM…", None),
    ("packs", "Texture Packs…", None),
];
const SAVE: &[Entry] = &[
    ("save", "Save Project", Some("CmdOrCtrl+S")),
    ("save-as", "Save Project As…", Some("CmdOrCtrl+Shift+S")),
    ("close-project", "Close Project", None),
];
const EXPORT: &[Entry] = &[("export", "Export Model…", Some("CmdOrCtrl+E"))];
const FILE: &[&[Entry]] = &[PROJECT, SOURCES, SAVE, EXPORT];

const SETTINGS: &[Entry] = &[("settings", "Settings…", Some("CmdOrCtrl+Comma"))];
// No shortcut: the webview handles it so text fields retain native undo.
const HISTORY: &[Entry] = &[
    ("undo", "Undo Project Change", None),
    ("redo", "Redo Project Change", None),
];

const WORKSPACES: &[Entry] = &[
    ("workspace-1", "Models", Some("CmdOrCtrl+1")),
    ("workspace-2", "Textures", Some("CmdOrCtrl+2")),
    ("workspace-3", "Audio", Some("CmdOrCtrl+3")),
    ("workspace-4", "Scenes", Some("CmdOrCtrl+4")),
    ("workspace-5", "Cutscenes", Some("CmdOrCtrl+5")),
    ("workspace-6", "Scripts", Some("CmdOrCtrl+6")),
    ("workspace-7", "Mod Builder", Some("CmdOrCtrl+7")),
];
const TOOLS: &[Entry] = &[
    ("assets", "Find Asset…", Some("CmdOrCtrl+K")),
    ("commands", "Command Palette…", None),
    ("changes", "Project Changes…", None),
    ("issues", "Problems and Output…", None),
];
// No shortcut on Back and Forward: Option and an arrow moves by word in text fields.
const VIEWS: &[Entry] = &[
    ("back", "Back", None),
    ("forward", "Forward", None),
    ("new-view", "New View", Some("CmdOrCtrl+T")),
    ("close-view", "Close View", None),
    ("new-window", "Open View in New Window", None),
];
const APPEARANCE: &[Entry] = &[
    ("toggle-library", "Show or Hide Library", None),
    ("toggle-inspector", "Show or Hide Inspector", None),
    ("theme", "Switch Light or Dark Theme", None),
];
const VIEW: &[&[Entry]] = &[WORKSPACES, TOOLS, VIEWS, APPEARANCE];

const HELP: &[Entry] = &[
    ("shortcuts", "Keyboard Shortcuts…", None),
    ("credits", "Credits && Licenses…", None),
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

/// Inserts the groups at the top of the menu with a separator between each.
fn insert_groups(
    app: &AppHandle,
    menu: &Submenu<tauri::Wry>,
    groups: &[&[Entry]],
) -> tauri::Result<()> {
    let mut at = 0;
    for (index, entries) in groups.iter().enumerate() {
        if index > 0 {
            menu.insert(&PredefinedMenuItem::separator(app)?, at)?;
            at += 1;
        }
        insert(app, menu, at, entries)?;
        at += entries.len();
    }
    Ok(())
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
            "Help" => insert(app, sub, 0, HELP)?,
            "File" => {
                sub.insert(&PredefinedMenuItem::separator(app)?, 0)?;
                insert_groups(app, sub, FILE)?;
            }
            // Below the system Undo and Redo, which act on text only.
            "Edit" => {
                insert(app, sub, 2, HISTORY)?;
                sub.insert(&PredefinedMenuItem::separator(app)?, 2)?;
            }
            "View" => {
                sub.insert(&PredefinedMenuItem::separator(app)?, 0)?;
                insert_groups(app, sub, VIEW)?;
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
    insert_groups(app, &file, FILE)?;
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
    insert_groups(app, &view, VIEW)?;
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
    insert(app, &help, 0, HELP)?;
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
