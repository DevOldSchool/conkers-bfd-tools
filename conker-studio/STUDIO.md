# Conker Studio

In **Textures**, choose **Original**, **Pack** or **Compare** above a matched image. Pack shows the winning enabled replacement. The inspector lists its origin and key. Images without a verified draw key, including individual font glyphs, show the source only.

Studio opens in **Models**. The rail on the left switches between the five workspaces. It also shows **Playtest**, **Agent on** and **Problems** while each applies. The bar above each workspace holds its modes and actions. The window title names the open project and marks unsaved changes. Choose **File → Open ROM…** for a different source. The US retail image is required. A primary RT64 v5 pack is optional. The four other workspaces share the same source and project. Extra windows reuse the native library, while each webview owns its own camera, selection, browser and graphics context.

## First edit

1. Choose **Textures** and search for `1693`. Select the material entry. Use the Alpha view to check the notches and the consumer links to distinguish Gregg’s blade from the separate scythe model.
2. Pick a verified RT64 key. An image can have multiple compatible keys. Check the active one against the intended draw. Load a PNG at the original aspect ratio and a positive integer scale. Choose its orientation before import. Preview images are upright. Pack images use the opposite row order.
3. Compare the temporary preview. Choose **Stage preview** to create or open a project. Cancelling leaves the preview in place. **Project** resolves staged pixels first, then the ordered enabled packs and finally the original. A temporary import never enters a package.
4. Visit **Models** and enable **Related → Project on HD**. In **Scenes**, choose **Project** as the surface layer. A model without known placements can be previewed on its own. The isolated preview never creates a placement.
5. Choose **View → Project Changes…** to check saved and pending values, affected inputs and authors. Save to a new `.cstudio` file. **Mod Builder → Release** includes newly staged textures by default. Review the selected keys, dependencies and archive entries before building to a new `.rtz` name. **Verify existing package** compares the complete archive to the selected configuration and revision.
6. **Undo** is global. It can change another workspace while Scenes stays in Inspect. Removing a saved override falls through to the next layer and drops its build memberships. Reverting an unsaved removal restores the saved value and memberships. A saved project can be reopened without a runtime.

## Navigation

| Action | Default control |
| --- | --- |
| Settings & layout | Command or Ctrl and comma |
| New project | Command or Ctrl and N |
| Models, Textures, Audio, Scenes, Mod Builder | Command or Ctrl and 1 through 5 |
| Search all assets | Command or Ctrl and K |
| Commands | Command or Ctrl and Shift and P |
| New view | Command or Ctrl and T |
| Export model | Command or Ctrl and E |
| Back and Forward | Alt or Option and Left or Right |
| Move a focused view | Alt or Option and Shift and Left or Right |
| Reopen closed view | Command or Ctrl and Shift and T |
| Open project, Save, Save As | Command or Ctrl and O, S, Shift and S |
| Undo and Redo | Command or Ctrl and Z, Shift and Z |
| Resize focused panel divider | Left or Right in 16-pixel steps |
| Move in Scenes | W/S forward and back, A/D strafe, Q/E down and up, Shift for triple speed |
| Look around while moving | Hold the right mouse button and move the mouse while using WASD |
| Adjust scene movement speed | Hold right mouse and scroll up to speed up or down to slow down (0.1× to 12×). Click the multiplier to restore the saved speed. Speed is independent of zoom and shared across scenes in the current window. |
| Orbit, pan, zoom, frame | Left-drag, middle-drag or Alt/Option-drag, wheel, F in the scene viewport |
| Extend scene selection | Shift-click a record |
| Add, copy, paste, duplicate in Edit | P, then the usual Command or Ctrl combinations with C, V or D |

Use **Settings** for panel sizes, named presets, shortcut conflicts and **Centre all secondary windows**. Use **Pin** in the inspector, or **Related → Pin inspector** in Models, for a second read-only record and **Detach** for a separate inspector. A secondary view proposes edits to the main window against its current revision. The main window owns saving, recovery and the shared history. Open a new main window on an already locked file to inspect it read-only. Save As creates an independent copy.

The global search and commands are separate from workspace filters. Choose a result to navigate to its exact identity. **References** shows incoming and outgoing edges, available evidence and a bounded graph. A partial search never establishes the absence of callers. Back restores camera, selection and local filters when the target still exists.

## Workspace details

**Models.** The [model guide](README.md) covers Gallery, Model, Animation, Compare, part isolation and GLB export. **Related** lists the mesh, texture, behavior, events and references for the open model. The **Mesh** inspector shows part UVs, material links, joints, hierarchy and decoded attachment actions. GLB comparison accepts the Studio layout with equivalent topology, colors, UVs, material and joint bindings. A compatible position change can be staged as sparse vertex edits. An arbitrary Blender re-export may reorder or change data and can fail these checks. Keep the original export for comparison. Blender imports should use 30 fps.

A motion and a route have different identities. For the slingshot check, search for logical animations 312 and 313 on model `01-0000-00`. Select the timeline markers at source times 5 and 30 to reach sounds 1598 and 1599. **Event audio**, the speaker beside the loop controls, auditions the base sound at the preview frame. The event list retains simultaneous actions in stored order. A decoded action can be skipped or altered in game. A clip without a route has no established event context.

**Textures.** Browse material variants, storage planes, sprites, glyphs and other indexed surfaces. A storage plane can be inspected even when there is no verified replacement key. **Packs** adds local RTZ or ZIP sources and manages priority. The first enabled pack with a match wins. Disabling or losing a higher-priority source exposes the next available layer. Verify the exact fingerprint when relinking. Batch import reports invalid files and duplicate targets before you stage the selected set. PNG exports name the selected layer and orientation. ZIP exports from Models contain source images and matched pack images.

**Audio.** Audition effects, bank samples and supported streams. The waveform uses the full source timeline with inclusive start and exclusive end samples. Import matching 16-bit PCM WAV, up to 24 MiB and ten minutes, to compare a replacement at the original sample rate and channel count. **Set in**, **Set out**, loop points and sample seeking leave the stored waveform intact. Export a selected range as WAV. **Load subtitles** accepts simple UTF-8 SRT and WebVTT cues, up to 256 KiB, on that full timeline. Review clipped or excluded cues before staging. The project retains the timing. WAV exports contain audio, with timing metadata available through MCP. Embedded MP3 callbacks are a separate record type. Search for words in matched dialogue or open a stream and expand **Transcript** to seek to a page. For shared audio, select a subtitle event. External captions take precedence. Studio infers US subtitle timing from scene commands at 60 ticks per second. Speakers are unknown. **References** shows the stored scene, script and conditional event requests. A request can be skipped in game.

**Sequences.** Studio scans every US compact sequence for MPEG triggers. On vocal arrangements, **Full mix** starts selected. Switch to **Instrumental** or **Vocals** during playback, or use **Jump to vocal** to seek directly. WAV export follows the current mode and range. All three share a timeline, including silence. Other sequences play their instrument arrangement. Silent entries have no playable range.

Sequence 66 is the only US sequence with direct stream triggers. Full mix and Vocals show the ROM lyric pages with estimated timings, plus the scripted ending dialogue. Two bracketed descriptions cover the reaction and sustained note. Instrumental hides captions. Its continuous listening reconstruction uses five timed clips, a reaction and two ending vocals. Sequence 74 supplies the closing sting. Three silent pauses are shortened, so **Jump to vocal** uses listening times while **Stream triggers** shows raw sequence times. The reaction placement and ending join are editorial. The mix uses the original ROM bank and streams. It approximates balance, controller changes and timing, and omits interactive waits, repeated loops and live effects.

The desktop decodes original audio in a worker. It retains up to 192 MiB of PCM in memory and up to 256 MiB of source sequence renders in local browser storage when available. Temporary and project WAV edits stay outside these caches. Changing a source fingerprint or renderer version invalidates stored renders.

**Settings.** Use **Edit → Settings…** on Windows and Linux or **Conker Studio → Settings…** on macOS. On Windows and Linux, **Edit** also offers project undo and redo. **File → Close Window** follows the same save prompts as the window close button. **File** contains project commands, **Open ROM…**, **Texture Packs…** and **Export Model…**. **View** switches workspaces, opens search, commands, project changes and diagnostics, manages views, and shows or hides the side panels. In Models the two panels hide together. **Switch Light or Dark Theme** changes every open window, and Studio remembers the choice. **Help → Keyboard Shortcuts…** lists the controls. Scene movement speed and mouse sensitivity are personal defaults saved on this device. Changes apply to the current window and newly opened windows. The wheel changes speed temporarily.

**Scenes.** Collision shows green pickup cylinders at authored positions. The US chocolate check uses radius 80 and Y ±80, with a 0–20 unit bob in play. The second pickup check uses radius and half-height 100 at default actor scale. Both require vertical overlap and additional game state checks. Collision triangles shows the gold input wireframe from level slots 0 and 3 and eligible placements, including hidden geometry. It uses decoded nondegenerate faces before runtime filtering, scripted movement or deformation. Stored scene bounds shows the original purple bank 12 child 3 spheres independently. Only the pickup layer starts enabled among these three.

 Placements with the original draw flag disabled appear as wireframes only when selected or when **Hidden placements** is checked alongside their category. The inspector reports whether a placement contributes to collision input. Scripted changes during gameplay can alter visibility. Blended surfaces such as beach foam use the stored vertex opacity where the material supports it. Animated water and runtime color changes remain approximate.

The **Faces** control affects level geometry in the current view. **Auto** follows the ROM’s backface culling flags so you can look through one-sided walls and roofs from outside. **Solid** shows both sides. Objects, collision overlays and exported models are unchanged.

Inspect and Edit use the same camera, visible layers, filters and selections. Frame a placement or trigger, toggle collision, bookmark the camera, or use **Fit all**. The ground grid is at world Y = 0. Triggers start hidden because they cover most of a scene. Show them under **Viewport layers**, or open a trigger to show the layer in that view. Marker geometry and rotated trigger bounds aid inspection. Shape semantics, runtime collision and all appearance conditions are not established. The inspector keeps placement-specific values separate from actor defaults. Change only enabled fields. A locked or unsupported member prevents an incompatible batch. Group placement on compatible props and scene-local scenery creates project-only IDs with up to eight members. The preview shows local and world transforms. It allocates no game slots. Compare original transforms in Inspect.

**Scripts & events.** Inspect the three instruction sets separately from timed motion actions. Look up event programs, scene scripts and actor behavior in search or from linked records. Follow possible branches or internal calls by offset. Repeated addresses link back to earlier steps and unresolved callbacks stop expansion. Scene exits inferred from record fields are suggestions. A stored branch is evidence of possible control flow. [Optional observations](integrations/recomp/README.md) tag only matched transitions from a particular playtest.

**Mod Builder.** A configuration has a version, target, explicit inputs and dependencies. Versions are numeric major.minor.patch. Cycles, missing inputs, unsupported loaders and key collisions block packaging. Each deterministic RTZ contains `rt64.json`, `manifest.json` and the selected PNGs in pack orientation. The manifest records source, project, revision, configuration, dependencies, input checksums and output checksums. Build history is session-only. A later edit makes that result stale. Verification reproduces the expected artifact and compares its digest and size. Packing and installing are separate actions. Studio has no installer. After a build, **Next: put it in the game** shows the folder to copy the RTZ into. Recomp loads packs in file name order and the last one wins, so the suggested name starts with `zz-` to follow packs such as `conkers-hd.rtz`. A playtest loads only your RTZ and cannot show a clash with another pack.

## Files and history

The current `.cstudio` format is UTF-8 JSON, version 1, limited to 128 MiB. A project contains a UUID, name, source ID, ordered and disabled pack fingerprints, revision, author information, validated edits, explicitly promoted reviews and build configurations. Replacement bytes live inside the project, so no absolute or relative asset locations are needed. Copies receive their own UUID and start at revision zero. The normalized ROM SHA-1 identifies the supported source. Packs use SHA-256 of the archive, or a framed list of relative names and contents for a folder. A moved source can be relinked by its identity. Unsupported versions are rejected before activation. Future format migrations must write a new copy and preserve the input.

Installed locations, source paths, caches, recent files, shortcuts, the theme, layouts, favorites, collections and viewer reviews remain local. Use **File → Recent Projects…** to promote selected personal model and animation details explicitly. Local edits remain independent. Promoted reviews are searchable and can be removed through Project changes. They stay outside RTZ files. A project can contain imported media and written notes. Review its contents before sharing.

Each committed batch, undo and redo receives a new revision. Saving retains the in-session undo stack, which holds up to 64 accepted batches. History is not persisted across launches. A sibling `.cstudio.session` file carries the OS lock. A leftover filename alone does not indicate a live owner. A separate `.cstudio.recovery` holds newer work and the fingerprint of the original saved revision. Opening offers recovery when they agree. Cancel leaves both files alone. If you open the saved version instead, or the recovery does not match it, the unsaved work moves to a separate file beside the project, such as `My mod (unsaved revision 4).cstudio`. Discarded edits stay available until another project has opened. A failed snapshot leaves the active revision unchanged. The final save writes a temporary file on the same volume, syncs it and replaces the destination. A conflicting external change requires reopening. Never move or delete the project and its sidecars while a writer holds it.

## Optional isolated playtest

Choose a trusted local Conker Recomp executable in **Mod Builder → Recomp playtest**. The app checks for specific launcher data and RT64 features, then verifies the executable fingerprint again before launch. Compatibility checks cannot establish publisher trust. Builds lacking profile isolation cannot be launched. The runtime must support `RECOMPLAUNCHER_DATA`, which v0.1.3-beta.1 and earlier do not. No runtime is bundled or required for offline editing.

A playtest uses a new temporary profile with a verified copy of the ROM, the selected reproducible RTZ and empty save storage. The window is muted. The editor does not install the pack into a normal profile. Stop or close the test to dispose of its profile. The optional menu shortcut depends on the selected executable. The current editor scene is for reference. Direct scene injection and hot reload are unavailable. Restart to load another build.

A compatible inspector reports selected object type, scene, material key and position when available. Runtime slots are independent of placement indices. A candidate mapping requires the observed scene, position and material together. Confirm the intended draw in game, particularly when multiple placements agree. Stopped sessions retain stale observations. Scene edits, staged audio, mesh edits and script changes cannot be deployed by the RTZ writer.
