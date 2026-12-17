#!/usr/bin/env bash
set -euo pipefail
# Run inside Ubuntu on WSL2. All game files stay on this machine.
if [[ $# != 1 ]]; then echo 'Usage: bash ps2-recomp-build-v0.4.sh /mnt/c/path/game.iso'; exit 2; fi
iso=$(realpath "$1")
[[ -f "$iso" && "${iso,,}" == *.iso ]] || { echo 'Original ISO required'; exit 2; }
python3 - "$iso" <<'PY'
import sys
with open(sys.argv[1],'rb') as f:
    f.seek(32768)
    if f.read(7)!=b'\x01CD001\x01': raise SystemExit('ISO9660 primary descriptor not found')
PY
root="$HOME/pixel-archive-recomp"
mkdir -p "$root"
# Unique build directory prevents the upstream script from reusing a different disc.
revision=36006f7001ed00bfb3db56916ec21c93274874c9
echo "Checking the disc SHA-256. This may take a few minutes."
iso_hash=$(sha256sum < "$iso" | cut -d' ' -f1)
repo="$root/$revision/$iso_hash"
mkdir -p "$repo"
exec 9>"$repo/build.lock"
flock -n 9 || { echo 'Build already running'; exit 1; }
need_packages=0
for tool in cmake clang clang++ ninja git g++ curl wget unzip pkg-config; do
  command -v "$tool" >/dev/null || need_packages=1
done
if (( need_packages )) || ! pkg-config --exists sdl2 vulkan; then
sudo apt-get update
sudo apt-get install -y git cmake ninja-build clang g++ python3 curl wget unzip p7zip-full pkg-config libvulkan-dev libsdl2-dev
fi
if [[ ! -d "$repo/source/.git" ]]; then
  git clone https://github.com/snuri00/ps2-web-recomp.git "$repo/source"
fi
cd "$repo/source"
git checkout --detach "$revision"
if [[ -L games/godofwar2/disc.iso ]]; then
  ln -sfn "$iso" games/godofwar2/disc.iso
elif [[ -e games/godofwar2/disc.iso ]]; then
  echo 'Unexpected non-symlink disc; refusing to reuse'; exit 1
fi
export EMSDK="$root/emsdk-6.0.11"
# Serialize SDK installation across different game builds.
exec 8>"$root/sdk.lock"
flock 8
# The upstream setup script skips an SDK when emsdk_env.sh exists even after a failed install.
if [[ -x "$EMSDK/emsdk" && ( ! -x "$EMSDK/upstream/emscripten/emcc" || ! -s "$EMSDK/.emscripten" ) ]]; then
  "$EMSDK/emsdk" install 6.0.11
  "$EMSDK/emsdk" activate 6.0.11
fi
bash scripts/setup.sh
flock -u 8
bash scripts/port.sh godofwar2 "$iso" 2>&1 | tee "$repo/build.log"
# Stage a new package. Keep any previous successful output intact.
out=$(mktemp -d "$repo/.staging-XXXXXXXX")
for name in ps2web.html ps2web.js ps2web.wasm ps2web.data; do
  test -s "build/web-godofwar2/$name"
  cp "build/web-godofwar2/$name" "$out/"
done
find build/web-godofwar2 -maxdepth 1 -type f \( -name '*.worker.js' -o -name '*.mjs' \) -exec cp '{}' "$out/" \;
(cd "$out" && find . -maxdepth 1 -type f ! -name SHA256SUMS.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS.txt)
printf '%s  %s\n' "$iso_hash" "$iso" > "$repo/iso-sha256.txt"
python3 - "$out" "$iso" "$iso_hash" "$revision" <<'PYMANIFEST'
import hashlib,json,sys,pathlib
out,iso,digest,revision=sys.argv[1:]; out=pathlib.Path(out)
with open(iso,'rb') as f:
    size=f.seek(0,2); f.seek(32768); pvd=f.read(2048)
    f.seek(max(0,size-2048)); tail=f.read(2048)
def digest_file(path):
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()
manifest={'schema':1,'revision':revision,'iso':{'size':size,'sha256':digest,'pvdSha256':hashlib.sha256(pvd).hexdigest(),'tailSha256':hashlib.sha256(tail).hexdigest()},'files':{p.name:{'size':p.stat().st_size,'sha256':digest_file(p)} for p in out.iterdir() if p.is_file() and p.name not in ('manifest.json','SHA256SUMS.txt')}}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
PYMANIFEST
dest="$repo/private-web"
if [[ -e "$dest" ]]; then
  dest="$repo/private-web-${out##*-}"
fi
mv -T "$out" "$dest"
out="$dest"
printf '\nPrivate output: %s\nDo not upload or publish the generated files.\n' "$out"
if command -v wslpath >/dev/null; then
  printf 'Windows Explorer: '
  wslpath -w "$out"
  if command -v explorer.exe >/dev/null; then explorer.exe "$(wslpath -w "$out")" || true; fi
fi
printf 'Open https://moonlitether.github.io/pixel-archive/ps2-recomp/ and select the original ISO and private build files.\n'
