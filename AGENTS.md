# Conker Studio

Run commands from `conker-studio/`. Use Node.js 24 or newer, stable Rust and the Tauri 2 platform prerequisites. Start with `npm ci`. Use `npm run tauri dev` for native IPC and file dialogs.

## Where changes belong

- `src/startup.ts` starts the desktop UI. Keep the source picker in `src/sources/` and model playback, rendering and exports in `src/models/`.
- Put a React component in `src/components/ComponentName/ComponentName.tsx` when it is a generic control or two or more features use it. Otherwise keep it in the feature folder that uses it, such as `src/studio/audio/`, and move it to `src/components/` when a second feature needs it. The shell and dialogs may import feature components without counting as a second feature.
- Name each component file after its main exported component. Small private helpers can stay in the same file. Put logic that other modules import in a `.ts` file. `src/studio/ui/` holds only shared SCSS.
- Colocate component-specific rules in `ComponentName.scss` and load them in cascade order from `src/studio/studio.scss`. Keep controls that only compose other components free of empty stylesheets.
- `src/studio/` owns the React shell, shared project state and feature folders. Keep domain logic usable from Node when the desktop and MCP share it. Use explicit file extensions for those imports. Leave browser workers and native IPC in their adapters.
- `src/viewer/startModelViewer.ts` starts the model viewer after the native catalog is ready. Keep ES module imports explicit and put component SCSS beside the corresponding TypeScript. Keep catalog, playback and rig helpers importable in Node without a browser. Use `modelDesk.ts` for the Studio bridge.
- Keep Studio dialogs in `src/studio/dialogs/` with typed titles in `dialogTitles.ts`. Use descriptive class names and update any selectors used by scripts and tests together.
- Use SCSS alongside the owning feature. Nest related descendants and use `&` for modifiers, interaction states and pseudo-elements. Keep nesting shallow and leave unrelated selectors separate. Preserve the order of the viewer partials in `src/viewer/styles/viewer.scss`, runtime theme variables and visible keyboard focus.
- `src-tauri/src/` handles native I/O, the decoder, windows and project locking. `mcp/server.ts` is the local stdio entry point. Keep stdout reserved for protocol messages.
- `reader/` contains optional Python reference tools. Follow README.md for pinned inputs and regeneration checks. Keep generated tables reproducible. The optional Recomp callback lives in `integrations/recomp/`. Its `script-loader/` holds the code in every script mod. After changing it, run its `build.py` to regenerate `src/studio/pack/scriptLoader.json`.

## Data and compatibility

Keep the app offline. Treat ROMs and source packs as read-only. Keep game data, caches, projects, exports and local machine paths out of commits. Validate incoming files and IPC arguments at the receiving boundary. Preserve project locks, revision checks, recovery data, permission scopes and atomic publication.

## Verification

- Run `npm run format:check`, `npm test` and `npm run build`. Type checking covers the viewer, workers, editor, MCP and tests.
- For Rust changes, run `cargo fmt --manifest-path src-tauri/Cargo.toml --check` and `cargo test --locked --release --features custom-protocol --manifest-path src-tauri/Cargo.toml` after building the frontend.
- For integration checks, rebuild with `npm run desktop` or `npm run bundle` on macOS. See MCP.md for local test inputs and README.md for cache checks. Use disposable directories for writable tests. Keep native dialog and physical display claims separate from headless results.
- For dependency changes, update the matching lockfile. Check `npm audit`, `npm outdated`, Cargo.lock against Rust advisories and the resolved reader requirements against Python advisories as applicable. Verify affected workflows before accepting major upgrades.
