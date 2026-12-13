#!/usr/bin/env bash
# Builds EmulatorJS-format WASM core data files for PIXEL ARCHIVE 06 PLAY.
#   build-core.sh <core> <variant> [source-archive-url]
# variant: all (normal+legacy+thread+thread-legacy) | web (normal+legacy only)
# Run from the repository root with emsdk already sourced.
set -euo pipefail

CORE="${1:?core}"
VARIANT="${2:-web}"
SRC_URL="${3:-}"

ROOT="$PWD"
BLD="$ROOT/ejsbuild"
OUT="$BLD/output"
mkdir -p "$OUT"

MIN_EJS="4.2.3"

log() { echo "::group::$*"; }
endlog() { echo "::endgroup::"; }

# Rewrite build.json inside every produced data archive so that the site's
# EmulatorJS 4.2.3 accepts it (the current build system stamps 4.3.0).
fix_build_json() {
  local f
  for f in "$@"; do
    [ -f "$f" ] || continue
    printf '{\n  "minimumEJSVersion": "%s",\n  "version": "2.0.3"\n}\n' "$MIN_EJS" > "$ROOT/build.json"
    ( cd "$ROOT" && 7z d -bso0 -bsp0 "$f" build.json >/dev/null 2>&1 || true )
    ( cd "$ROOT" && 7z a -bso0 -bsp0 -t7z "$f" ./build.json >/dev/null )
    echo "fixed build.json in $f"
  done
}

# ---------------------------------------------------------------- upstream path
build_upstream() {
  local name="$1"
  log "Building $name from EmulatorJS/build"
  ( cd "$BLD" && bash build.sh --core="$name" )
  endlog
  fix_build_json "$OUT/$name-wasm.data" "$OUT/$name-legacy-wasm.data" \
                 "$OUT/$name-thread-wasm.data" "$OUT/$name-thread-legacy-wasm.data"
}

# ------------------------------------------------------------- custom source path
# core source gets unpacked into ejsbuild/compile/<name>
prepare_retroarch() {
  ( cd "$BLD/compile"
    [ -d RetroArch ] || git clone --depth 1 https://github.com/EmulatorJS/RetroArch.git RetroArch
    cd RetroArch && [ -d EmulatorJS ] || git clone --depth 1 https://github.com/EmulatorJS/EmulatorJS.git EmulatorJS )
}

core_entry() {   # print the cores.json entry for a core
  python3 - "$BLD/cores.json" "$1" <<'PY'
import json,sys
data=json.load(open(sys.argv[1]))
for x in data:
    if x["name"]==sys.argv[2]:
        print(json.dumps(x, ensure_ascii=False)); break
else:
    sys.exit("no core entry for "+sys.argv[2])
PY
}

build_custom() {
  local name="$1" src="$2" makefile makefile_path
  local entry; entry="$(core_entry "$name")"
  makefile="$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(d["makeoptions"]["makescript"])' "$entry")"
  makefile_path="$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(d["makeoptions"]["buildpath"])' "$entry")"

  prepare_retroarch

  if [ ! -d "$BLD/compile/$name" ]; then
    log "Fetching source for $name"
    mkdir -p "$BLD/compile/src-$name"
    local archive="$BLD/compile/src-$name/src.archive"
    curl -L --retry 3 --retry-delay 5 -o "$archive" "$src"
    case "$src" in
      *".tar.gz"*|*".tgz"*) tar -xzf "$archive" -C "$BLD/compile/src-$name" ;;
      *) ( cd "$BLD/compile/src-$name" && 7z x -y "$archive" >/dev/null ) ;;
    esac
    # a single top level directory becomes the core source dir
    local inner
    inner="$(find "$BLD/compile/src-$name" -mindepth 1 -maxdepth 1 -type d | head -1)"
    if [ -n "$inner" ]; then mv "$inner" "$BLD/compile/$name"
    else mv "$BLD/compile/src-$name" "$BLD/compile/$name"; fi
    rm -rf "$BLD/compile/src-$name"
    endlog
  fi

  cd "$BLD/compile/$name/$makefile_path"
  log "Compiling $name ($makefile)"
  emmake make -f "$makefile" clean || true
  emmake make -j"$(nproc)" -f "$makefile" platform=emscripten
  endlog

  mkdir -p "$BLD/compile/RetroArch/emulatorjs/core-temp/normal"
  mv ./*.bc "$BLD/compile/RetroArch/emulatorjs/core-temp/normal/"

  if [ "$VARIANT" = "all" ] || [ "$VARIANT" = "web" ]; then
    cd "$BLD/compile/RetroArch/emulatorjs"
    log "Linking $name (webgl2)"
    mv core-temp/normal/*.bc ./
    emmake ./build-emulatorjs.sh --clean
    rm -f ./*.bc
    endlog

    log "Compiling $name (legacy)"
    cd "$BLD/compile/$name/$makefile_path"
    emmake make -f "$makefile" clean || true
    emmake make -j"$(nproc)" -f "$makefile" platform=emscripten EMULATORJS_LEGACY=1
    mkdir -p "$BLD/compile/RetroArch/emulatorjs/core-temp/legacy"
    mv ./*.bc "$BLD/compile/RetroArch/emulatorjs/core-temp/legacy/"
    cd "$BLD/compile/RetroArch/emulatorjs"
    mv core-temp/legacy/*.bc ./
    emmake ./build-emulatorjs.sh --clean --legacy
    rm -f ./*.bc
    endlog
  fi

  cd "$BLD"
  local license
  license="$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(d.get("license") or "")' "$entry")"
  if [ -n "$license" ] && [ -f "$BLD/compile/$name/$license" ]; then
    cp "$BLD/compile/$name/$license" "$BLD/license.txt"
  else
    printf 'GPL — see %s\n' "$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(d["repo"])' "$entry")" > "$BLD/license.txt"
  fi
  printf '%s\n' "$entry" > "$BLD/core.json"

  local data
  for data in "$BLD/EmulatorJS/data/cores/$name"*-wasm.data; do
    [ -f "$data" ] || continue
    ( cd "$BLD" && 7z a -bso0 -bsp0 -t7z "$data" ./core.json ./license.txt >/dev/null )
    cp "$data" "$OUT/"
  done
  fix_build_json "$OUT/$name-wasm.data" "$OUT/$name-legacy-wasm.data"
}

case "$CORE" in
  bluemsx|pcsx_rearmed|fbneo|mame2003_plus)
    if [ -n "$SRC_URL" ]; then
      build_custom "$CORE" "$SRC_URL"
    else
      build_upstream "$CORE"
    fi
    ;;
  *)
    echo "unknown core: $CORE" >&2; exit 1 ;;
esac

log "Output"
ls -l "$OUT"
endlog
