# Conker Studio

An offline game editor for a locally supplied US retail copy of Conker’s Bad Fur Day. Browse models and animations, inspect scenes and scripts, compare original and replacement assets, and build RT64 texture packs. The desktop editor and the optional local MCP server use the same decoder and project format.

The application lives in [conker-studio](conker-studio/). It keeps the existing viewer’s renderer, animation player, personal reviews, exports and cache. No game image, game assets, saves, editor projects or runtime are included.

## Run locally

Install Node.js 24 or later, Rust and the Tauri 2 platform prerequisites. Use a recent stable Rust toolchain with standard library file locking support.

```sh
cd conker-studio
npm ci
npm run tauri dev
```

For a release executable use `npm run desktop`. For a native package use `npm run bundle` on the target OS. See [platform builds](conker-studio/README.md#platform-builds) for prerequisites, outputs and verification limits. Choose your ROM, and optionally an RT64 v5 pack. You can inspect and export assets before creating a project.

- [Editor guide and file format](conker-studio/STUDIO.md) covers navigation, edits, validation, packaging and recovery.
- [Model and animation guide](conker-studio/README.md) covers the Models workspace, decoder, GLB exports and regression checks.
- [Local MCP guide](conker-studio/MCP.md) covers stdio setup, permissions, transactions, desktop attachment and tests.
- [Optional Recomp observations](conker-studio/integrations/recomp/README.md) describes a developer-only hook for observed event branches.

RTZ texture packs are the supported deployment format. Scene transforms, mesh changes and audio edits are portable project previews. Studio leaves the ROM and selected source packs untouched. A compatible Recomp is optional for isolated playtesting.
