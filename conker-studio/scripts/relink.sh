#!/bin/sh
# Run inside the extracted mpg123 source download with Emscripten 4.0.7.
set -eu
target=src/mpg123-decoder/src/EmscriptenWasm.tmp.js
make mpg123-configure
make -B "$target"
test -s "$target"
# Studio uses the main-thread API. Keep emcc's single-file payload intact
# instead of recompressing it with the upstream Zopfli/Rollup build.
{
  echo 'export default function EmscriptenWASM() {'
  cat "$target"
  echo
  echo 'this.instantiate = () => this;'
  echo '}'
} > EmscriptenWasm.js
