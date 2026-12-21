use tauri::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Manager,
};

type Entry = (&'static str, &'static str, Option<&'static str>);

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
    menu.insert(&PredefinedMenuItem::separator(app)?, at + entries.len())
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    // Retain the system About, Services, Edit, Window and Quit actions.
    let menu = Menu::default(app)?;
    for (index, item) in menu.items()?.iter().enumerate() {
        let Some(sub) = item.as_submenu() else {
            continue;
        };
        if index == 0 {
            insert(app, sub, 2, &[("settings", "Settings…", Some("Cmd+Comma"))])?;
        } else {
            match sub.text()?.as_str() {
                "File" => insert(
                    app,
                    sub,
                    0,
                    &[
                        ("new", "New Project…", Some("Cmd+N")),
                        ("open", "Open Project…", Some("Cmd+O")),
                        ("recent", "Recent Projects…", None),
                        ("save", "Save Project", Some("Cmd+S")),
                        ("save-as", "Save Project As…", Some("Cmd+Shift+S")),
                    ],
                )?,
                "View" => {
                    insert(
                        app,
                        sub,
                        0,
                        &[
                            ("workspace-1", "Models", Some("Cmd+1")),
                            ("workspace-2", "Textures", Some("Cmd+2")),
                            ("workspace-3", "Audio", Some("Cmd+3")),
                            ("workspace-4", "Scenes", Some("Cmd+4")),
                            ("workspace-5", "Mod Builder", Some("Cmd+5")),
                        ],
                    )?;
                    insert(
                        app,
                        sub,
                        6,
                        &[
                            ("assets", "Find Asset…", Some("Cmd+K")),
                            ("commands", "Command Palette…", None),
                            ("issues", "Problems and Output…", None),
                        ],
                    )?;
                }
                _ => {}
            }
        }
    }
    Ok(menu)
}

pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let Some(action) = event.id().as_ref().strip_prefix("studio-") else {
        return;
    };
    if let Some(view) = app
        .webview_windows()
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
    {
        let action = serde_json::json!(action);
        let _ = view.eval(format!(
            "window.dispatchEvent(new CustomEvent('studio-menu', {{detail:{action}}}))"
        ));
    }
}
