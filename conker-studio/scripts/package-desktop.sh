#!/usr/bin/env bash
# Run from conker-studio after a clean native release build.
set -euo pipefail
shopt -s nullglob

bundle=src-tauri/target/release/bundle
output="packages/Conker-Studio-$VERSION-$PLATFORM-$ARCH"
mkdir packages

one_package() {
  if [[ $# != 1 || ! -s "$1" || ! -f "$1" || -L "$1" ]]; then
    echo "Expected one non-empty $PLATFORM package" >&2
    exit 1
  fi
  printf '%s\n' "$1"
}

case "$ARCH" in
  arm64) cpu=aarch64; deb=arm64 ;;
  x64) cpu=x86_64; deb=amd64 ;;
  *) exit 1 ;;
esac
host=$(rustc -vV | sed -n 's/^host: //p')
case "$PLATFORM" in
  macos)
    test "$host" = "$cpu-apple-darwin"
    app="$bundle/macos/Conker Studio.app"
    test -x "$app/Contents/MacOS/conker-studio"
    test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$VERSION"
    codesign --verify --deep --strict "$app"
    ditto -c -k --norsrc --keepParent "$app" "$output.zip"
    unzip -tq "$output.zip"
    ;;
  windows)
    test "$host" = "$cpu-pc-windows-msvc"
    installer=$(one_package "$bundle"/nsis/*_"$VERSION"_"$ARCH"-setup.exe)
    test "$(head -c 2 "$installer")" = MZ
    cp "$installer" "$output.exe"
    ;;
  linux)
    test "$host" = "$cpu-unknown-linux-gnu"
    package=$(one_package "$bundle"/deb/*.deb)
    test "$(dpkg-deb -f "$package" Architecture)" = "$deb"
    test "$(dpkg-deb -f "$package" Version)" = "$VERSION"
    cp "$package" "$output.deb"
    ;;
  *) exit 1 ;;
esac
