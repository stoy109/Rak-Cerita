#!/usr/bin/env bash
set -euo pipefail
image="$(realpath "${1:-dist-desktop/Panggung-Cerita-x86_64.AppImage}")"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
export XDG_DATA_HOME="$tmp/data" XDG_CONFIG_HOME="$tmp/config" XDG_CACHE_HOME="$tmp/cache"
export PATH=/usr/bin:/bin
"$image" --appimage-extract >/dev/null
lib="$tmp/squashfs-root/usr/lib/panggung"
"$lib/bun" --version
"$lib/codexbar/CodexBarCLI" --version
"$lib/codexbar/CodexBarCLI" usage --help > "$tmp/usage-help"
grep -q cursor "$tmp/usage-help"
test -x squashfs-root/usr/bin/panggung-cerita
test -s "$lib/public/bookshelf.js"
test -s "$lib/skills/genres/_fallback.id.md"
PANGGUNG_DESKTOP_SMOKE=1 timeout 60s "$image" --appimage-extract-and-run | tee "$tmp/result"
grep -q '^PANGGUNG_SMOKE_OK$' "$tmp/result"
test -f "$XDG_DATA_HOME/id.panggungcerita.desktop/library/peron-nol/world_bible.md"
