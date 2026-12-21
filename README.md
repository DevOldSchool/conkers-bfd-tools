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

## Builds and releases

[CI](.github/workflows/ci.yml) runs on pull requests and pushes to `main`. One Ubuntu job checks formatting, types, compilation, tests and lockfiles; another fails on ROM data, oversized files, home folder paths and email addresses in the files or commit messages. Report security problems as [SECURITY.md](SECURITY.md) describes. Pushing a feature branch without an open PR does not start a build.

[Release](.github/workflows/release.yml) runs only on version tags and manual dispatch. It builds six desktop packages and a source archive. Download the `package-*` artifacts from the Actions run within three days. Neither workflow needs a ROM or a private asset repository.

| Platform | x64 and ARM64 downloads |
| --- | --- |
| macOS | ZIP containing the ad hoc signed app |
| Windows | NSIS installer with offline WebView2 installation |
| Linux | Debian package built on Ubuntu 24.04 |

To prepare a release, set the same numeric version in `conker-studio/src-tauri/tauri.conf.json` and `conker-studio/src-tauri/Cargo.toml`, and update the package version in `Cargo.lock`. Merge the reviewed changes into `main`.

- For packages without a draft, choose **Release → Run workflow** and leave **Create a draft** unchecked.
- To draft before tagging, run the workflow on **main** and check **Create a draft**.
- To draft from a tag instead, push a matching tag such as `v0.1.0` at the reviewed commit. A mismatched version fails the run.

Choose one draft method per version. After all six builds pass, the workflow attaches the packages, a tracked source archive and `SHA256SUMS.txt` to a draft with generated notes. It refuses to replace an existing draft or release. Review the notes, verify the checksums and test installation before publishing manually. The release workflow does not sign Windows installers or notarize the macOS app.
