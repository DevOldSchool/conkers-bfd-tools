# Conker Studio

An offline game editor for a locally supplied US retail copy of Conker’s Bad Fur Day. Browse models, animations, textures and audio, explore scenes with their characters, and play cutscenes. Edit cutscenes, event scripts and textures, and build script mods and RT64 texture packs. The desktop editor and the optional local MCP server use the same decoder and project format.

![Conker Studio showing the model library, a running pose and mesh parts](conker-studio/docs/screenshots/models.png)

| [Cutscenes](conker-studio/STUDIO.md#workspace-details) | [Scenes](conker-studio/STUDIO.md#workspace-details) | [Scripts](conker-studio/STUDIO.md#workspace-details) |
| --- | --- | --- |
| [![Conker speaking in a cutscene above its timeline of cameras and characters](conker-studio/docs/screenshots/cutscenes.png)](conker-studio/docs/screenshots/cutscenes.png) | [![The path of Franky the Pitchfork through the Barn Boys level](conker-studio/docs/screenshots/scenes.png)](conker-studio/docs/screenshots/scenes.png) | [![The event script of a training level as pseudocode](conker-studio/docs/screenshots/scripts.png)](conker-studio/docs/screenshots/scripts.png) |
| Play a cutscene through the game’s camera. Change its cuts, cameras, animations, subtitles and sound times. | Explore a level with its characters, their paths, triggers and collision. | Read event scripts as pseudocode and change their numbers. |
| **[Animation](conker-studio/README.md#animation-workspace)** | **[Textures](conker-studio/STUDIO.md#workspace-details)** | **[Audio](conker-studio/STUDIO.md#workspace-details)** |
| [![Skeleton and translation curve for a run cycle](conker-studio/docs/screenshots/animation.png)](conker-studio/docs/screenshots/animation.png) | [![A compass texture with its points painted gold in the pixel editor](conker-studio/docs/screenshots/textures.png)](conker-studio/docs/screenshots/textures.png) | [![Waveform of the main theme and the scripts that play it](conker-studio/docs/screenshots/audio.png)](conker-studio/docs/screenshots/audio.png) |
| Step through a clip and inspect joint motion. | Paint a replacement pixel by pixel, or straight on a model. | Listen to effects, speech and music, and find what plays them. |

## Game content and ownership

*Conker’s Bad Fur Day* and its game code, artwork and audio belong to Rare and Microsoft. Conker Studio is an independent fan project with no affiliation with or endorsement from Rare or Microsoft.

Bring your own legally obtained US retail ROM. Studio reads it locally. This repository includes format and layout tables, descriptive labels and screenshots showing the editor with a local ROM loaded. It includes no ROM, extracted game assets, HD packs or saves. The [MIT license](LICENSE) covers Studio’s own code and documentation and grants no rights to the game content shown here. Each desktop package includes [third-party notices](conker-studio/README.md#third-party-notices).

Studio uses **mpg123** for MPEG audio. The library and its use are covered by the GNU LGPL 2.1. See the [license and instructions for rebuilding with a modified decoder](conker-studio/MPG123.md). The matching source is included in the Studio source archive on each release.

## Install

Download Studio for your system from [Releases](https://github.com/DevOldSchool/conkers-bfd-tools/releases). You also need your own unmodified US retail ROM in `.z64`, `.v64` or `.n64` format. The `.z64` SHA-1 is `4cbadd3c4e0729dec46af64ad018050eada4f47a`. The other two formats have different file hashes, and Studio checks them after converting the byte order.

The builds are not signed by Microsoft or notarized by Apple, so your system warns you the first time. Compare the SHA-256 of your download with `SHA256SUMS.txt` from the same release before continuing. Use `Get-FileHash` in PowerShell, `shasum -a 256` on macOS or `sha256sum` on Linux.

- **Windows.** Run the `windows-x64.exe` installer, or `windows-arm64.exe` for Windows on ARM. If SmartScreen stops it, choose **More info**, then **Run anyway**. If that is not offered, tick **Unblock** in the file’s Properties and run it again.
- **macOS.** Extract `macos-arm64.zip` for Apple silicon or `macos-x64.zip` for Intel. Move the app to Applications and open it once. When macOS blocks it, choose **Open Anyway** in System Settings → Privacy & Security.
- **Linux.** On Ubuntu 24.04 or newer, run `sudo apt install ./` followed by the name of the downloaded `.deb` file.

On first start choose your ROM, then an HD pack or **Original only**.

An HD texture pack is available separately: see [conkers-bfd-hd-texture-pack](https://github.com/DevOldSchool/conkers-bfd-hd-texture-pack). Download `conkers-hd.rtz` from its latest release and choose it under **File → Open ROM…**. Studio finds it automatically if it is already in the recomp’s `texture_packs` folder.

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

RTZ texture packs and NRM script mods, which hold edits to event scripts and cutscenes, are the supported deployment formats. Scene transforms, mesh changes and audio edits are portable project previews. Studio leaves the ROM and selected source packs untouched. A compatible Recomp is optional for isolated playtesting.

## Builds and releases

[CI](.github/workflows/ci.yml) runs on pull requests and pushes to `main`. One Ubuntu job checks formatting, types, compilation, tests and lockfiles; another fails on ROM data, oversized files, home folder paths and email addresses in the files or commit messages. Report security problems as [SECURITY.md](SECURITY.md) describes. Pushing a feature branch without an open PR does not start a build.

[Release](.github/workflows/release.yml) runs only on version tags and manual dispatch. It builds six desktop packages and one source archive containing Studio and mpg123. Download the `package-*` artifacts from the Actions run within three days. Neither workflow needs a ROM or a private asset repository.

| Platform | x64 and ARM64 downloads |
| --- | --- |
| macOS | ZIP containing the ad hoc signed app |
| Windows | NSIS installer with offline WebView2 installation |
| Linux | Debian package built on Ubuntu 24.04 |

To prepare a release, set the same numeric version in `conker-studio/src-tauri/tauri.conf.json` and `conker-studio/src-tauri/Cargo.toml`, update the package version in `Cargo.lock` and run `python3 scripts/notices.py` from `conker-studio/` to refresh the source link. Merge the reviewed changes into `main`.

- For packages without a draft, choose **Release → Run workflow** and leave **Create a draft** unchecked.
- To draft before tagging, run the workflow on **main** and check **Create a draft**.
- To draft from a tag instead, push a matching tag such as `v0.1.0` at the reviewed commit. A mismatched version fails the run.

Choose one draft method per version. After all six builds pass, the workflow attaches the packages, the combined source archive and `SHA256SUMS.txt` to a draft with generated notes. It refuses to replace an existing draft or release. Review the notes, verify the checksums and test installation before publishing manually. The release workflow does not sign Windows installers or notarize the macOS app.
