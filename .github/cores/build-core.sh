#!/usr/bin/env bash
# Builds EmulatorJS-format WASM core data files for PIXEL ARCHIVE 06 PLAY.
#   build-core.sh <core> <variant> [source-archive-url-or-path]
# variant: all (normal+legacy+thread+thread-legacy) | web (normal+legacy only)
# Run from the repository root with emsdk already sourced.
set -euo pipefail

CORE="${1:?core}"
VARIANT="${2:-web}"
SRC="${3:-}"

ROOT="$PWD"
BLD="$ROOT/ejsbuild"
OUT="$BLD/output"
mkdir -p "$OUT"

MIN_EJS="4.2.2"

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

build_upstream() {
  local name="$1"
  if [ "$name" = "bluemsx" ]; then
    # The blueMSX fork links its own copy of libretro-common rxml, which the
    # RetroArch frontend already provides -> duplicate symbols at link time.
    # Drop the core's copy; the frontend satisfies the symbols.
    ( mkdir -p "$BLD/compile"; cd "$BLD/compile"
      [ -d "$name" ] || git clone --depth 1 https://github.com/EmulatorJS/blueMSX-libretro.git "$name"
      sed -i 's|^SOURCES_C += \$(LIBRETRO_COMM_DIR)/formats/xml/rxml.c|# patched out by pixel-archive build: rxml comes from the frontend|' "$name/Makefile.common"
      # blueMSX uses rxml only for the optional software database; the core's newer
      # rxml conflicts with the frontend's copy at link time, so stub that import out.
      python3 - "$name/Src/Media/MediaDb.cpp" <<'PYPATCH'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8', errors='replace').read()
start = s.find('static void mediaDbAddFromXmlFile')
if start >= 0:
    end = s.find('\n}\n', start)
    if end > start:
        s = s[:start] + 'static void mediaDbAddFromXmlFile(const char* fileName)\n{\n    (void)fileName; /* rxml import stubbed for the web build */\n}\n' + s[end + 3:]
        open(p, 'w', encoding='utf-8').write(s)
        print('mediaDbAddFromXmlFile stubbed')
PYPATCH
      grep -n 'rxml' "$name/Makefile.common" || true )
  fi
  if [ "$name" = "fbneo" ]; then
    # Upstream FBNeo has no Korean-translated romsets, so Dai Makai-Mura's Korean
    # patch (daimakaik) is rejected with "Romset is unknown.".  Register the
    # translation driver in the driver source and in the pre-generated
    # driverlist.h before compiling.
    ( mkdir -p "$BLD/compile"; cd "$BLD/compile"
      [ -d "$name" ] || git clone --depth 1 https://github.com/EmulatorJS/FBNeo.git "$name" )
    python3 "$ROOT/.github/cores/fbneo-korean.py" "$BLD/compile/$name"
  fi
  log "Building $name from EmulatorJS/build"
  ( cd "$BLD" && bash build.sh --core="$name" )
  endlog
  fix_build_json "$OUT/$name-wasm.data" "$OUT/$name-legacy-wasm.data" \
                 "$OUT/$name-thread-wasm.data" "$OUT/$name-thread-legacy-wasm.data"
}

prepare_retroarch() {
  ( cd "$BLD/compile"
    [ -d RetroArch ] || git clone --depth 1 https://github.com/EmulatorJS/RetroArch.git RetroArch
    cd RetroArch && { [ -d EmulatorJS ] || git clone --depth 1 https://github.com/EmulatorJS/EmulatorJS.git EmulatorJS; } )
}

core_entry() {
  python3 - "$BLD/cores.json" "$1" <<'PY'
import json,sys
for x in json.load(open(sys.argv[1])):
    if x["name"]==sys.argv[2]:
        print(json.dumps(x, ensure_ascii=False)); break
else:
    sys.exit("no core entry for "+sys.argv[2])
PY
}

get_entry() { python3 -c 'import json,sys;d=json.loads(sys.argv[1]);print(d[sys.argv[2]][sys.argv[3]] if sys.argv[2] in d else "")' "$1" "$2" "$3" 2>/dev/null || true; }

build_custom() {
  local name="$1" src="$2" entry makefile makefile_path
  entry="$(core_entry "$name")"
  makefile="$(python3 -c 'import json,sys;print(json.loads(sys.argv[1])["makeoptions"]["makescript"])' "$entry")"
  makefile_path="$(python3 -c 'import json,sys;print(json.loads(sys.argv[1])["makeoptions"]["buildpath"])' "$entry")"

  prepare_retroarch

  if [ ! -d "$BLD/compile/$name" ]; then
    log "Fetching source for $name"
    mkdir -p "$BLD/compile/src-$name"
    local archive="$BLD/compile/src-$name/src.archive"
    if [[ "$src" == *"|"* ]]; then
      # multi part 7z: keep the numbered suffixes, 7z finds the following parts
      local i=0 part
      while IFS= read -r part; do
        i=$((i+1))
        printf -v suffix '%03d' "$i"
        curl -L --retry 3 --retry-delay 5 -o "$BLD/compile/src-$name/src.archive.$suffix" "$part"
      done < <(printf '%s\n' "$src" | tr '|' '\n')
      archive="$BLD/compile/src-$name/src.archive.001"
    else
      case "$src" in
        http*) curl -L --retry 3 --retry-delay 5 -o "$archive" "$src" ;;
        *) cp "${src#file://}" "$archive" ;;
      esac
    fi
    case "$archive" in
      *.tar.gz|*.tgz) tar -xzf "$archive" -C "$BLD/compile/src-$name" ;;
      *.tar.xz)       tar -xJf "$archive" -C "$BLD/compile/src-$name" ;;
      *)              ( cd "$BLD/compile/src-$name" && 7z x -y "$archive" >/dev/null ) ;;
    esac
    # 7z 안에 다시 tar 가 들어 있는 경우가 있다 (DsNo MAME2003+ 배포본)
    local nested round
    for round in 1 2 3; do
      nested="$(find "$BLD/compile/src-$name" -maxdepth 1 -type f \( -name '*.tar' -o -name '*.tar.gz' -o -name '*.tgz' -o -name '*.tar.xz' \) | head -1)"
      [ -n "$nested" ] || break
      echo "unwrapping $nested"
      case "$nested" in
        *.tar.gz|*.tgz) tar -xzf "$nested" -C "$BLD/compile/src-$name" ;;
        *.tar.xz)       tar -xJf "$nested" -C "$BLD/compile/src-$name" ;;
        *)              tar -xf "$nested" -C "$BLD/compile/src-$name" ;;
      esac
      rm -f "$nested"
    done
    # 소스 루트에 바로 Makefile 이 있으면 그 디렉터리가 코어 소스다 (.git 은 무시)
    if [ -f "$BLD/compile/src-$name/$makefile_path/$makefile" ]; then
      mv "$BLD/compile/src-$name" "$BLD/compile/$name"
    else
      local inner
      inner="$(find "$BLD/compile/src-$name" -mindepth 1 -maxdepth 1 -type d -not -name '.*' | head -1)"
      if [ -n "$inner" ]; then mv "$inner" "$BLD/compile/$name"
      else mv "$BLD/compile/src-$name" "$BLD/compile/$name"; fi
      rm -rf "$BLD/compile/src-$name"
    fi
    echo "source dir: $(ls "$BLD/compile/$name" | head -8 | tr '\n' ' ')"
    ls "$BLD/compile/$name" | head -20
    endlog
  fi

  cd "$BLD/compile/$name/$makefile_path"
  log "Compiling $name ($makefile) — webgl2"
  emmake make -f "$makefile" clean || true
  emmake make -j"$(nproc)" -f "$makefile" platform=emscripten
  mkdir -p "$BLD/compile/RetroArch/emulatorjs/core-temp/normal"
  mv ./*.bc "$BLD/compile/RetroArch/emulatorjs/core-temp/normal/"
  cd "$BLD/compile/RetroArch/emulatorjs"
  mv core-temp/normal/*.bc ./
  emmake ./build-emulatorjs.sh --clean
  rm -f ./*.bc
  endlog

  if [ "$VARIANT" = "all" ] || [ "$VARIANT" = "web" ]; then
    log "Compiling $name ($makefile) — legacy (optional)"
    cd "$BLD/compile/$name/$makefile_path"
    if emmake make -j"$(nproc)" -f "$makefile" platform=emscripten EMULATORJS_LEGACY=1 ; then
      mkdir -p "$BLD/compile/RetroArch/emulatorjs/core-temp/legacy"
      mv ./*.bc "$BLD/compile/RetroArch/emulatorjs/core-temp/legacy/"
      cd "$BLD/compile/RetroArch/emulatorjs"
      mv core-temp/legacy/*.bc ./
      emmake ./build-emulatorjs.sh --clean --legacy || echo "legacy link failed (ignored)"
      rm -f ./*.bc
    else
      echo "legacy compile not supported by this core (ignored)"
      emmake make -f "$makefile" clean || true
    fi
    endlog
  fi

  cd "$BLD"
  local license
  license="$(python3 -c 'import json,sys;print(json.loads(sys.argv[1]).get("license") or "")' "$entry")"
  if [ -n "$license" ] && [ -f "$BLD/compile/$name/$license" ]; then
    cp "$BLD/compile/$name/$license" "$BLD/license.txt"
  else
    printf 'GPL — see %s\n' "$(python3 -c 'import json,sys;print(json.loads(sys.argv[1])["repo"])' "$entry")" > "$BLD/license.txt"
  fi
  printf '%s\n' "$entry" > "$BLD/core.json"

  local data
  for data in "$BLD/compile/EmulatorJS/data/cores/$name"*-wasm.data; do
    [ -f "$data" ] || continue
    ( cd "$BLD" && 7z a -bso0 -bsp0 -t7z "$data" ./core.json ./license.txt >/dev/null )
    cp "$data" "$OUT/"
  done
  fix_build_json "$OUT/$name-wasm.data" "$OUT/$name-legacy-wasm.data"
}

run_one() {
  local name="$1" src="$2"
  if [ -n "$src" ]; then build_custom "$name" "$src"; else build_upstream "$name"; fi
}

case "$CORE" in
  all)
    run_one bluemsx ""
    run_one fbneo ""
    run_one mame2003_plus ""
    ;;
  bluemsx|pcsx_rearmed|fbneo|mame2003_plus)
    run_one "$CORE" "$SRC"
    ;;
  *)
    echo "unknown core: $CORE" >&2; exit 1 ;;
esac

log "Output"
ls -l "$OUT"
endlog
