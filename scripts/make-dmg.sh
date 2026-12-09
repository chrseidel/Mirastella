#!/bin/sh
# Wraps dist/Mirastella-darwin-<arch>/Mirastella.app into a disk image with an Applications shortcut.
# Usage: scripts/make-dmg.sh <arch> <output.dmg>
set -eu
arch="$1"
out="$2"
app="dist/Mirastella-darwin-$arch/Mirastella.app"
[ -d "$app" ] || { echo "missing $app" >&2; exit 1; }
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Mirastella.app"
ln -s /Applications "$stage/Applications"
rm -f "$out"
hdiutil create -volname "Mirastella" -srcfolder "$stage" -ov -format UDZO "$out" >/dev/null
echo "wrote $out"
