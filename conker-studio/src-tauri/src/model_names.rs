use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Deserialize)]
#[serde(untagged, rename_all_fields = "camelCase", deny_unknown_fields)]
enum Suggestion {
    Hint {
        name_hint: String,
    },
    Label {
        name: String,
        gallery_id: Option<String>,
        visual_id: Option<String>,
        former_name: Option<String>,
    },
}

// Resolve against the complete model ID at catalog time so existing ROM caches
// receive new descriptions without changing their registry or decoded assets.
pub fn apply(items: &mut Value) {
    let suggestions: HashMap<String, Suggestion> =
        serde_json::from_str(include_str!("model_suggestions.json"))
            .expect("Invalid bundled model suggestions");
    for (id, suggestion) in suggestions {
        let Some(item) = items.get_mut(&id) else {
            continue;
        };
        // A newer registry name always wins over a stale review. The UI
        // applies personal edits separately, after this catalog is built.
        let Some(current) = item["name"].as_str() else {
            continue;
        };
        match suggestion {
            Suggestion::Hint { name_hint } => {
                if current == "Unnamed" || current == name_hint {
                    item["name"] = "Unnamed".into();
                    item["nameHint"] = name_hint.into();
                }
            }
            Suggestion::Label {
                name,
                gallery_id,
                visual_id,
                former_name,
            } => {
                if current != "Unnamed" && Some(current) != former_name.as_deref() {
                    continue;
                }
                item["name"] = name.into();
                if let Some(source) = gallery_id {
                    item["galleryId"] = source.into();
                }
                if let Some(source) = visual_id {
                    item["visualId"] = source.into();
                }
                if let Some(alias) = former_name {
                    item["formerName"] = alias.into();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fills_only_existing_unnamed_segments() {
        let mut items = json!({
            "04-0000-04": {"name": "Existing switch"},
            "04-0000-06": {"name": "Unnamed"},
            "04-0002-24": {"name": "Unnamed"},
            "01-0019-00": {"name": "Unnamed"},
            "01-0019-01": {"name": "Unnamed"}
        });
        apply(&mut items);
        assert_eq!(items.as_object().unwrap().len(), 5);
        assert_eq!(items["04-0000-04"], json!({"name": "Existing switch"}));
        assert_eq!(items["04-0000-06"], json!({"name": "Unnamed"}));
        assert_eq!(items["04-0002-24"]["name"], "Red arrow floor switch");
        assert_eq!(items["04-0002-24"]["galleryId"], "04-0000-04");
        assert_eq!(items["01-0019-00"]["name"], "Mrs. Bee's Hive — closed");
        assert_eq!(items["01-0019-00"]["galleryId"], "01-0019-00");
        assert_eq!(items["01-0019-01"], json!({"name": "Unnamed"}));
    }

    #[test]
    fn superseded_names_are_aliases_and_uncertain_names_are_hints() {
        let mut items = json!({
            "03-0086-00": {"name": "Firearm 4"},
            "03-0092-00": {"name": "New registry name"},
            "09-0146-00": {"name": "Unnamed"},
            "03-0036-00": {"name": "Low square base"},
            "03-0037-00": {"name": "Better identification"},
            "04-0006-05": {"name": "Unnamed"},
            "04-0059-05": {"name": "Unnamed"}
        });
        apply(&mut items);
        assert_eq!(items["03-0086-00"]["name"], "Sniper Rifle");
        assert_eq!(items["03-0086-00"]["formerName"], "Firearm 4");
        assert_eq!(items["03-0092-00"], json!({"name": "New registry name"}));
        assert_eq!(items["09-0146-00"]["visualId"], "03-0054-00");
        assert_eq!(items["09-0146-00"]["formerName"], "Firearm attachment 4");
        assert_eq!(
            items["03-0036-00"],
            json!({"name": "Unnamed", "nameHint": "Low square base"})
        );
        assert_eq!(
            items["03-0037-00"],
            json!({"name": "Better identification"})
        );
        assert_eq!(
            items["04-0006-05"],
            json!({"name": "Unnamed", "nameHint": "Glowing yellow surface"})
        );
        assert_eq!(items["04-0059-05"], items["04-0006-05"]);
        let before = items.clone();
        apply(&mut items);
        assert_eq!(items, before);
    }

    #[test]
    fn us_catalog_keeps_ids_and_only_replaces_reviewed_labels() {
        let layout: Value = serde_json::from_str(include_str!("native/us.json")).unwrap();
        let names: Value = serde_json::from_str(include_str!("native/names.json")).unwrap();
        let mut items = json!({});
        for row in layout[0].as_array().unwrap() {
            let id = format!(
                "{:02}-{:04}-{:02}",
                row[0].as_u64().unwrap(),
                row[1].as_u64().unwrap(),
                row[2].as_u64().unwrap()
            );
            items[&id] = json!({"name": names[&id].as_str().unwrap_or("Unnamed")});
        }
        apply(&mut items);
        let (mut gallery, mut matches, mut visual, mut unchanged) = (0, 0, 0, 0);
        let (mut corrected, mut hints, mut unnamed) = (0, 0, 0);
        for (id, item) in items.as_object().unwrap() {
            let label = item["name"].as_str().unwrap();
            assert!(!label.is_empty() && label.len() <= 90 && !label.starts_with("Firearm "));
            if let Some(original) = names.get(id) {
                if item["formerName"] == *original {
                    assert_eq!(item["galleryId"], *id);
                    corrected += 1;
                } else if item["nameHint"] != *original {
                    assert_eq!(item, &json!({"name": original}));
                    unchanged += 1;
                    continue;
                }
            }
            if label == "Unnamed" {
                assert!(item["galleryId"].is_null() && item["visualId"].is_null());
                if let Some(hint) = item["nameHint"].as_str() {
                    assert!(!hint.is_empty());
                    hints += 1;
                }
                unnamed += 1;
            } else if let Some(source) = item["galleryId"].as_str() {
                assert!(item["visualId"].is_null() && item["nameHint"].is_null());
                if source == id {
                    gallery += 1;
                } else {
                    assert_eq!(items[source]["name"], label);
                    assert!(
                        items[source]["galleryId"].is_null()
                            || items[source]["galleryId"] == source
                    );
                    matches += 1;
                }
            } else {
                let source = item["visualId"].as_str().unwrap();
                assert!(item["formerName"].is_string() && item["nameHint"].is_null());
                assert!(items[source]["name"].is_string() && items[source]["name"] != "Unnamed");
                visual += 1;
            }
        }
        assert_eq!(items.as_object().unwrap().len(), 1485);
        assert_eq!((gallery, matches, visual, unchanged), (555, 29, 11, 217));
        assert_eq!((corrected, hints, unnamed), (45, 93, 673));
        for (id, name) in [
            ("01-0059-00", "Wise Guy"),
            ("03-0054-00", "Rifle - compact model"),
            ("03-0057-00", "Submachine Gun"),
            ("03-0059-00", "Flamethrower"),
            ("03-0086-00", "Sniper Rifle"),
            ("03-0092-00", "Rifle"),
            ("03-0093-00", "Tommy Gun"),
            ("09-0102-00", "Shotgun attachment"),
            ("09-0146-00", "Rifle attachment — compact model"),
        ] {
            assert_eq!(items[id]["name"], name);
        }
        for id in ["01-0066-00", "04-0024-02", "09-0163-00", "09-0431-00"] {
            assert_eq!(items[id]["name"], "Unnamed");
        }
    }
}
