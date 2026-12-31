# Conker Studio · Models and Animation

This guide covers the Models workspace in Conker Studio. Start with the [editor guide](STUDIO.md) for the shared project, other workspaces and packaging, or [MCP](MCP.md) for an offline client. The application directory and release executable are both named `conker-studio`. The app identifier stays the same so existing preferences and caches remain available.

Open a US retail ROM locally and inspect the models in Gallery, Model, Animation or synchronized Compare. The desktop app works offline. It includes a self-contained decoder. No separate Python installation, recomp process, prepared library or RT64 texture dump is needed.

![The Models workspace with the library, viewport and parts inspector](docs/screenshots/models.png)

See [game content and ownership](../README.md#game-content-and-ownership) for what Studio includes and what you supply locally.

## Getting started

Choose **File → Open ROM…** to change the ROM or HD pack. The viewer reuses successful choices and checks the recomp data folder for a missing selection. It looks under the platform local data directory in `ConkersBadFurDayRecompiled/conker-recomp-data`, then in `conker-recomp-data` under the working directory and beside the executable.

- Select your own unmodified US retail ROM in Z64, V64 or N64 byte order. Automatic discovery uses `conker_us.z64`.
- Select a primary RT64 v5 PNG pack as RTZ, ZIP or a folder containing `rt64.json`. The viewer checks `texture_packs` and then RTZ files in `mods`. It prefers `conkers-hd.rtz` when there are multiple candidates. Otherwise choose a pack or **Original only**.
- To time a fresh import, choose **File → Open ROM…**, check **Load without cache**, then choose **Open & remember**. The viewer decodes every preview, clip and matched replacement into a session library and keeps the usual cache intact. The in-memory output budget is 768 MiB. Additional output goes to a private temporary directory. Total process memory also includes decoder buffers, the catalog and rendering resources. The choice applies to one load. A normal first import also writes a reusable disk cache. Its progress uses stage weights and completed work counts. Elapsed and estimated remaining times are approximate. Allow extra disk space for temporary decoding.
- To rebuild, quit and clear the viewer's `models-v3` cache under the platform app cache directory. Each archive gets its own cache keyed by content. On Unix the viewer remembers the most recent verified archive digest in archive.json. Reuse requires matching device, inode, size, modification and change timestamps with subsecond change time, plus the matching pack index. A missing hint, a changed file or unsupported metadata triggers a full hash. The ROM is verified on every load. Load without cache always rereads the ROM, pack manifest and matching entries. It skips the archive fingerprint used only to name a persistent cache. Folder packs use relative paths, file sizes and modification times. Choices are in the viewer's app config directory in `sources.json`. The viewer identifier is `tools.cbfd.viewer`.

The first launch builds a separate models-v3 cache and leaves models-v2 intact. Shared characters use the US game’s initial archive and route groups. The reader follows bank 0F logical IDs in order, including aliases, and skips zero-stride pairs 508 and 761 in archive 0. Wise Guy has 855 playable IDs for 764 distinct pairs. Model 122 has no route table and is absent from the route groups. Its 70 archive 90 motions are marked as previews. The viewer does not simulate animation events or determine which motions gameplay triggers.

Shared models reference already decoded bank 02 tracks after checking joint parents and channel indices. The player and GLB writer apply quantized translation deltas to the selected rig’s local bind positions. Across 155 animated models there are 2,621 direct clips, 17,600 routed selections and 70 archive previews.

Use **/** for search, **F** to frame, **G** for grid, **1/3/7** for aligned views, **5** for projection and **Space** for playback. Drag splitters to resize and double-click to reset. Local reviews and views are keyed by model and clip ID.

## Finding models

Search by name, description or full bank, entry and segment. Try `red arrow floor switch` for two separate models, or `04-0002-24` for one. Old names still work. For example, `Firearm 4` finds **Sniper Rifle** at `03-0086-00`. A local name takes priority. Clearing it restores the built-in title. Suggestions stay unconfirmed and do not enter the review file automatically.

The US library shows **812 names or clear descriptions** and **673 full model IDs** before local edits. For 93 of those IDs you can search an uncertain description and see it marked as unverified in **Model details**. The editable name starts blank. For example, searching `low square base` finds `03-0036-00`. The viewer applies these rules when opening the catalog. Existing caches, model IDs and export filenames stay unchanged.

The generator joins a gallery card to its validation render case and checks the complete model ID. A registry title is replaced only when a visual review lists that title as the former label. This corrects 45 old titles. Eleven further descriptions come from visual review in the viewer. Two of those use aligned weapon geometry as additional evidence. Appearance alone cannot establish an object's in-game use.

Run `node tests/model-names.ts` to check naming and search without a ROM. Run `python3 reader/model_names.py /path/to/conkers-bfd-decomp --check` to compare the bundled suggestions with the pinned source. Add `--cache /path/to/rom-cache` to check 31 identical export pairs and the two weapon alignments. Omit `--check` to regenerate `src-tauri/src/model_suggestions.json`.

## Animation workspace

![Animation workspace showing the run cycle, joint hierarchy and translation curve](docs/screenshots/animation.png)

Choose **Animation** in the bar above the viewport to inspect the current pose. Switching from Model or Compare keeps the model, camera, clip, frame, playback speed and loop. Use **Models** to change models. The clip selector next to Play still opens the thumbnail browser. Narrow windows put **Clips** and **Skeleton** on the same side.

- **Step and loop.** Use the buttons beside Play or press comma and period to step one frame. Scrub the graph or timeline, or enter a frame number. **Start** and **End** mark the current frame as an inclusive loop boundary. The bracket keys do the same. Use the range button to type both endpoints, **Full** to reset, and the loop toggle to suspend a range without losing it. Frames start at 1 and run at 30 fps. Loop limits only affect playback. Exports still contain complete clips.
- **Inspect a joint.** Select a dot on the model or search the hierarchy for `Joint_012`, `12`, `root`, `part 29` or a channel such as `scale`. Joint numbers match the GLB nodes. One mesh part can use several joints. The eye toggles the overlay on the whole model. Rigs without clips can still be inspected in the bind pose.
- **Read the curves.** Choose local translation in model units, rotation as quaternion components X, Y, Z, W, or scale factors. Highlighted T, R and S indicate recorded tracks. Missing tracks display their constant bind values. Curves sample the same interpolated pose as playback, including translations adjusted to a shared character’s rig. Toggle components to rescale the graph. Drag its top divider to resize, or use the arrow beside the joint name to hide the graph. Short windows start with it hidden. Saved views include the joint, transform, visible components and overlay.
- **Find shared clips.** Choose **Shared** to search by character, name, logical ID, archive pair or route table. Try `Wise Guy pair 108 knife` or `archive 0 table 128 pair 7`. Open a result, select a character and choose its exact clip ID. **Plays on …** lists characters for the current motion. The viewer counts each target once even when several bank 0F routes use the same bank 02 archive pair. Preview-only rigs are listed separately. Compatibility in the viewer does not prove gameplay use.

## Export

Select a model and choose **Export**. Under Animations select **Current**, **Choose…**, **All** or **None** for a bind-pose model. Search by name, tag, clip or pair. Select matches and Clear matches affect only the filtered rows. Other picks survive search changes. Each animation keeps its source identifier and timeline in the GLB. **Export** writes a self-contained Original, HD or Project GLB with the whole mesh, vertex colors, UVs, embedded textures, available skeleton and chosen animations. Original images fill gaps in HD coverage. Blender can open it through File → Import → glTF 2.0. Use 30 fps to match the viewer's frame numbering. Repeated polygons receive separate vertices so Blender can retain the faces.

**Save PNGs as ZIP** includes the original and matched HD textures used by the model and a material index. PNG rows match the preview UV convention. Reverse them for raw RT64 pack orientation. Isolation, ghosting, temporary PNGs and display shaders do not modify exports.

## How it works

Rust handles discovery, source selection, cache verification and native dialogs. The native Rust reader verifies the normalized US ROM and decodes RZIP data, display-list triangles, vertex loads, bind pivots, animation channels and texture planes directly. It writes final cache files in parallel, without temporary glTFs. The US-specific tables under src-tauri/src/native describe display-list ranges, material spans, UV state, texture bindings, clip routing and timing, and names. They are derived from the pinned MIT decomp reference. They contain no mesh arrays, animation samples or pixel data. Changes to the reference or supported ROM require regenerating and checking these tables. Three.js draws the posed models in WebGL2.

The reader reconstructs RT64 v5 candidate keys from the lossless preview planes and ROM payloads, including odd-row word swaps, used palette entries and draw parameters. A single indexed image may produce multiple compatible keys. Within a pack, the last matching available PNG in manifest order wins. Among ordered packs, the first enabled pack with a valid match wins. Inspect the texture tab for matching keys and the active choice. Missing matches use original textures. A compatible key does not prove the precise material state of every in-game draw.

## Building

Use Node 24+, Rust and Tauri 2 platform prerequisites. Building and running the viewer require no Python installation. Supply the ROM only at runtime.

```sh
npm ci
export RUSTFLAGS="--remap-path-prefix=$HOME=/build --remap-path-prefix=$PWD=/viewer"
npm run bundle
```

The optional path remapping above uses a POSIX shell. In PowerShell run `npm ci` and `npm run bundle` without the export line. Run `npm run tauri dev` for development. Keep ROMs, generated caches, exports and packs outside the checkout.

### Platform builds

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the host OS. Use `npm run desktop` for an unpackaged release or `npm run bundle` to build the host package under `src-tauri/target/release/bundle/`.

| Host | Build requirements | Package |
| --- | --- | --- |
| macOS | Xcode command line tools | `macos/Conker Studio.app`, ad hoc signed for local use |
| Windows | MSVC C++ build tools, Windows SDK and WebView2 | `nsis/*.exe`, includes the WebView2 offline installer |
| Ubuntu 24.04 | WebKitGTK 4.1, GTK and build libraries listed in the [release workflow](../.github/workflows/release.yml) | `deb/*.deb` |

Windows and Linux targets are experimental. Packaging can download build tools and the WebView2 installer. Studio runs offline. Use Edit → Settings on Windows and Linux or the application menu on macOS. Live MCP attachment uses Unix sockets. Use standalone stdio on Windows.

### Third-party notices

Open **Help → Credits & Licenses** to read the notices offline or copy the source link for your version. No ROM is required. Each desktop package includes [THIRD-PARTY-NOTICES.txt](src-tauri/THIRD-PARTY-NOTICES.txt). On macOS, choose **Show Package Contents** and open `Contents/Resources`. On Windows, look beside the installed executable. On Debian, run `dpkg -L conker-studio | grep THIRD-PARTY-NOTICES` to find the file.

The release workflow compares the packaged file with the checked-in copy before upload. After changing dependencies or bundled icons, run these commands from `conker-studio/` with Python 3.11 or newer.

```sh
npm ci
cargo fetch --locked --manifest-path src-tauri/Cargo.toml
python3 scripts/notices.py
python3 scripts/notices.py --check
```

Review the diff and commit the updated notices. The generator includes the entire Cargo lockfile, so some entries apply only to other platforms or build tools. Check [supplemental license sources](scripts/licenses/README.md) when updating embedded libraries or packages that omit their license text.

For the LGPL 2.1 audio decoder, see [rebuilding Studio with a modified mpg123](MPG123.md). Release preparation verifies the npm decoder against the pinned wrapper and includes the library, wrapper and relinking instructions in the same source archive as Studio. Keep it available alongside the desktop downloads.

### Runtime checks

Models and Scenes use WebGL 2. On Linux, Studio checks the renderer before importing a source. If the initial context fails, Studio restarts once with Mesa software rendering for that process. A window may briefly reopen. An existing `LIBGL_ALWAYS_SOFTWARE` setting takes precedence. For a VM that consistently needs software rendering, launch with `LIBGL_ALWAYS_SOFTWARE=1 conker-studio` to skip the retry. Software rendering can be slower. If WebGL 2 is still unavailable, the main model viewport uses the CPU renderer and Scenes remains unavailable.

CI runs asset-free checks. Version tags and manual release runs build [packages for review](../README.md#builds-and-releases). Before claiming runtime support, install the package on that OS and check file dialogs, WebGL rendering, audio, project save and recovery, export, and a second launch with a warm cache. Use disposable projects and locally supplied inputs.

## Finding animations

Open the animation browser and choose **Named** to see all suggested names. Choose **Specific** for recognizable actions, states and props, or **Role only** for broader uses such as a hit reaction or moving toward a target. Search by name, purpose, confidence, clip or pair. For example, try `Game Boy` on Conker and `pair 108` on Wise Guy. **Unique** keeps the first matching route per pair after filtering. Hover over a card or open **Animation details** for the evidence. The filters leave playback indices and the **All** export intact.

The US catalog labels **539 of 2,621 distinct motions**. The original 36 and 121 additional motions have specific labels. Another 382 have only a role. Counting each target model and logical ID separately gives 6,890 of 20,291 selections across 98 of the 155 animated models. Conker has 250 labeled selections, including 146 specific ones. Wise Guy has 312, including 192 specific ones. These totals exclude local edits.

**Confirmed** is limited to 13 previously observed Conker selections. New labels are **Inferred**, including all suggestions on shared models. The same animation can have different purposes or attachments on different routes. A script reference does not establish that a particular character uses the animation in a scene. Unresolved selections keep numeric names. Props referenced by names are not added to the preview.

Local names take precedence in the browser. Check **Confirmed for review** to use a local name in GLB exports. Otherwise the export uses the built-in label and marks inferences. The original ID remains in the animation name, GLB extras and review key. Built-in labels include their scope and evidence in extras.

### Regenerating the name catalog

The application uses the bundled `src/models/animationCatalog.json` offline. There is no new import or cache step. The optional maintainer tool reads a local US ROM using the decomp at `7d5503e1` through `git archive`. It leaves the decomp working tree untouched. Run from this directory with the reader dependencies installed.

```sh
python3 reader/animation_names.py /path/to/conkers-bfd-decomp /path/to/us.z64 --check
node tests/names.ts
node tests/animations.ts /path/to/rom-cache
```

Omit `--check` to regenerate. Add `--csv /path/to/new-report.csv` to review one row per archive and pair. The report lists the strongest available label and alternate logical IDs. It requires a new output filename.

The generator resolves the archive and route table independently, then checks the target model, bank 02 entry, pair and logical ID. It combines reviewed item and prop terminology with bank 0F attachment events, ordered idle sequences, player selectors, collision responses and movement commands. It uses AI commands only where the decomp codecs reproduce the control data. Tables 21, 40 and 119 are excluded from that rule. The ten direct motions without logical IDs and 70 route-free previews on model 122 are left unnamed. The catalog contains identifiers and descriptive metadata only.

## Verification

Run `npm run typecheck`, then `cargo test --release --features custom-protocol --manifest-path src-tauri/Cargo.toml`. After import, run the following against the cache subdirectories for the ROM and optional HD pack.

```sh
ALL_MODELS=1 node tests/exports.ts /path/to/rom-cache /path/to/pack-cache
```

This validates one GLB per model with the Khronos validator and compares zipped PNGs to the source files. Omit the last argument for originals only. Without ALL_MODELS the test covers Conker, Gregg and the separate scythe.

For a local US performance check launch the bundled executable from a terminal with `VIEWER_BENCH=1`. Keep the window foregrounded and panel sizes at defaults. The benchmark expects the Conker and scythe fixtures. It warms 60 callbacks then samples 224 in each of Studio, Compare and Animation. Output pairs are median and p95 in milliseconds. Intervals measure requestAnimationFrame cadence. CPU submission excludes GPU completion. Over-25 ms counts are a 60 Hz heuristic. Use the reported viewport sizes for comparisons.

Check animation 0002 on frame 9 in both panes for head and tail tint. Inspect texture 1693 from below with Cutout, then Mask and wireframe. Discarded pixels should fill the notches inside the blade triangles.

To validate all clips in every animated model use `node tests/animations.ts /path/to/rom-cache`. Supply an optional second argument pointing to an existing private directory to write the three-clip and full Conker GLBs for Blender import checks.

Run `node tests/workspace.ts` for asset-free checks of stepping, loop boundaries, skeletons, interpolation, projection and shared identifiers. Pass the ROM cache as an argument to check the US index and local curves for every direct motion and the first and last selections on each shared rig.

### Native decoder regression checks

For a fresh release measurement launch the app executable with VIEWER_FRESH=1. Use the final line reporting the model count. Its clock starts in Rust main and includes WebView initialization, the full temporary import, catalog scan and first usable model. Stage times printed by the reader start later, at import. This bypasses the viewer cache only. Automatic import overlaps WebView startup. The leading milliseconds on the final fresh line cover the whole launch. The indexed line and decoder messages mark earlier stages. Include the first launch in the sample and report the range. OS file caches and memory pressure can affect the results.

For cached launches set VIEWER_BENCH=1 without VIEWER_FRESH. Look for “Using verified HD cache” and time the first model line, one animation callback after boot. The indexed line measures an earlier stage. Fresh timing uses two callbacks. The first launch of an existing cache without an archive hint reads the archive once to establish its identity.

The optional Python tooling is for maintainers. Use a virtual environment with reader/requirements.txt. To reproduce the two tables independently, run the following with a private scratch destination outside the checkout. The generator checks out scripts in temporary storage using the Git revision in reader/layout.py. Compare both files before updating.

```sh
python reader/layout.py /path/to/conkers-bfd-decomp /path/to/us.z64 /private/scratch/layout
cmp /private/scratch/layout/us.json src-tauri/src/native/us.json
cmp /private/scratch/layout/names.json src-tauri/src/native/names.json
```

For a local regression test, set TEST_ROM, TEST_PACK (optional) and TEST_CACHE (a new private directory). Use the same RTZ archive as the reference for parity. The archive key is the SHA-256 folder name in both caches. The comparison checks parsed JSON including every sample and ordered candidate list, and decoded RGBA including transparent pixels.

```sh
cargo test --release --features custom-protocol --manifest-path src-tauri/Cargo.toml import_local -- --ignored
python tests/parity.py /path/to/models-v1 "$TEST_CACHE" "$ARCHIVE_KEY"
node tests/animations.ts /path/to/rom-cache
```

For a full comparison of the fresh session use an absent TEST_CACHE path. The fresh_library test materializes every resident file after the in-memory catalog opens and compares the disk and in-memory catalogs. Use the matching reference archive key. In this test the fresh HD directory is named hd.

```sh
cargo test --release --features custom-protocol --manifest-path src-tauri/Cargo.toml fresh_library -- --ignored --nocapture
python tests/parity.py /path/to/models-v1 "$TEST_CACHE" "$ARCHIVE_KEY"
```

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/startup.ts`, `src/sources/` | Desktop startup, source selection and progress |
| `src/models/` | GPU rendering, animation names, playback and exports |
| `src/viewer/` | Model viewer components, rendering, playback and viewer state |
| `src/components/` | Generic React controls and components used by several features, one folder each with its SCSS |
| `src/studio/` | React shell, catalog, controller, project state and workspace features |
| `mcp/` | Local stdio server, file permissions and native reader client |
| `src-tauri/` | Native Rust app and offline decoder |
| `reader/`, `integrations/`, `tests/` | Reference generators, optional Recomp integration and verification |

## TypeScript development

Run `npm run typecheck` to check the editor, viewer, workers, MCP tools and tests. Both `npm test` and `npm run build` run this check. Node 24 or later runs the server and test entry points directly from TypeScript. Use explicit `.ts` extensions for local imports shared with Node.

Vite loads `src/viewer/startModelViewer.ts` as an ES module once the catalog is ready. The viewer owns the canvas throughout workspace changes. `modelDesk.ts` exposes its Studio integration. Shared viewer types live in `viewerTypes.ts`, and `state/` holds the active catalog, caches and selection. The viewer and headless exports share clip sampling and joint transforms in `src/models/playback.ts`.

Keep component SCSS next to the component and register it in cascade order in `src/viewer/styles/viewer.scss`. The name, motion, skeleton and loop tests import the production modules directly. Keep these helpers independent of browser initialization.

Keep workspace-specific behavior in its feature folder. For example, `ZoomControls` provides the labelled buttons while Textures and Scenes decide the zoom step. `StudioContext.ts` supplies the controller to controls that need Studio actions. The classic viewer retains its own UI.

The desktop entry point in `src/studio/shell.tsx` mounts `shell/StudioShell.tsx`. Put navigation, status, workspace layout and the inspector frame in `shell/`. The shared inspector tabs, such as References and Changes, live in `inspector/`. Keep feature components and their matching SCSS together in the feature folder.

- `scenes/useSceneView.ts` owns the renderer lifetime for Scenes and Cutscenes. `sceneRenderer.ts` manages Three.js resources and disposes the listeners registered by `sceneCameraControls.ts` when the viewport closes.
- `cutscenes/CutsceneWorkspace.tsx` shows a cutscene with its timeline. `useCutscenePlayback.ts` holds its time and plays its sound. How a cutscene is read, played and edited is in `scenes/`, and also runs in Node for the MCP server.
- `audio/AudioWorkspace.tsx` presents the selected recording. `useAudioPlayback.ts` owns playback and seeking. The player and event previews share the audio context in `audioBuffers.ts`.

`src/studio/controller/StudioController.ts` owns shared desktop state. Change tab and history behavior in `workspaceNavigation.ts`, file recovery and editing in `projectLifecycle.ts`, layer updates in `texturePacks.ts` and `projectViews.ts`, and unstaged texture edits in `textureDrafts.ts` and `draftRecovery.ts`. Package builds and verification share `packageJobs.ts`. Keep the recovery snapshot durable before publishing edits to other windows.

Studio dialogs live in `src/studio/dialogs/`. Register dialog titles in `dialogTitles.ts` and route them in `StudioDialog.tsx`. Keep dialog-specific styles beside the component.

Studio loads component SCSS with `meta.load-css` in `src/studio/studio.scss`. This preserves the order of shared defaults, component rules and responsive overrides. A load inside `.studio-ui` scopes the component selectors to Studio. Keep layout rules shared by multiple components in the shell.

Vite compiles `src/viewer/styles/viewer.scss` from the HTML entry point. Keep the global cascade in its ordered `@use` list. The picker and Studio shell load their own SCSS with their modules. Theme values remain CSS custom properties so that switching themes works at runtime. Run `npm run format:check` to check source formatting.

For the monitor recovery test, run `node tests/displays.ts` with the input variables described in [MCP.md](MCP.md). Use Chromium headless shell for the 410-pixel inspector. Full Chrome can enforce a larger minimum window width even in headless mode.
