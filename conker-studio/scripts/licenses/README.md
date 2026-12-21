# Supplemental license sources

The generator reads license and copyright files from installed npm packages and Cargo registry sources. It reuses workspace licenses for subcrates that omit them. These files cover other missing texts and embedded libraries.

The desktop notices retain copyright holders, years, license terms and disclaimers. They omit optional contact addresses and the trailing contributor directories in the two `r-efi` AUTHORS files. The local dlopen2 notice also omits the contact fields. The release archive preserves original upstream decoder sources, including their own notices.

| File | Source |
| --- | --- |
| [dlopen2-LICENSE.txt](dlopen2-LICENSE.txt) | [dlopen2 workspace](https://github.com/OpenByteDev/dlopen2/blob/cc80e4a0a90d499b677fdf7743699b4b3a43a989/LICENSE) |
| [webview2-rs-LICENSE.txt](webview2-rs-LICENSE.txt) | [webview2-rs bindings](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE) |
| [MIT.txt](MIT.txt) | [NDK workspace MIT terms](https://github.com/rust-mobile/ndk/blob/49bbbba16c58ff63cb8a0ad0eca5a9fb7ecaec25/LICENSE-MIT), also used with attribution for [objc2](https://github.com/madsmtm/objc2/blob/d7d2fa23ceaa5e6096c923b081040e5d81b3b9df/LICENSE.md) and the [audio wrappers](https://github.com/eshaz/wasm-audio-decoders/tree/8f2428c1cd96b54dab74836c8471ff75fe35cbee) |
| [emscripten.txt](emscripten.txt) | [Emscripten runtime](https://github.com/emscripten-core/emscripten/blob/main/LICENSE) |
| [mpg-COPYING.txt](mpg-COPYING.txt) | [mpg123 revision embedded in mpg123-decoder 1.0.3](https://github.com/madebr/mpg123/blob/08247b317163175e62035893af3ff9e71a5dfefd/COPYING) |

For audio updates, check the npm package’s Git revision and the corresponding `modules/mpg123` submodule. Update the source links and version checks in [notices.py](../notices.py). The JavaScript wrapper and compiled decoder have separate licenses. Review [the relinking instructions](../../MPG123.md), the SHA-256 values in [the wrapper manifest](decoder-sources.json) and the library and compiled module digests in [the source packager](../mpg123_source.py). Verify that the new wrapper commit matches the installed npm files and points at the selected mpg123 submodule. Rebuild with a modified library before shipping a new decoder.
