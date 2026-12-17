: <<'END_WINDOWS'
@echo off
setlocal
title Pixel Archive - Web Recomp 0.6
echo Requires WSL2 with Ubuntu. Select your original DVD ISO in the next window.
echo The build stays on your PC. The first build downloads tools and may request sudo.
pushd "%~dp0" || exit /b 1
wsl.exe --exec bash "./%~nx0"
set "build_result=%ERRORLEVEL%"
popd
if not "%build_result%"=="0" echo Build stopped. Check WSL2 Ubuntu and the message above.
pause
exit /b %build_result%
END_WINDOWS
set -euo pipefail
# Run inside Ubuntu on WSL2. All game files stay on this machine.
# Without a path, ask Windows to select an ISO. Nothing is scanned or uploaded.
if (( $# == 0 )) && command -v powershell.exe >/dev/null && command -v wslpath >/dev/null; then
  win_path=$(powershell.exe -NoProfile -STA -Command '
    $ErrorActionPreference = "Stop"
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = "PS2 Web Recomp - Select original ISO"
    $dialog.Filter = "PS2 DVD (*.iso)|*.iso"
    if (Test-Path -LiteralPath "E:\") { $dialog.InitialDirectory = "E:\" }
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
      [Console]::Write($dialog.FileName)
    }
    $dialog.Dispose()
  ')
  [[ -n "$win_path" ]] || { echo 'No ISO selected.'; exit 2; }
  set -- "$(wslpath -u "$win_path")"
fi
if [[ $# != 1 ]]; then echo 'Usage: bash Pixel-Recomp-0.6.cmd "/mnt/e/PS2/Game.iso"'; exit 2; fi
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
# CHD v5 records the raw disc SHA-1 separately from its metadata hash.
digests=$(python3 - "$iso" <<'DIGEST'
import hashlib, sys
a,b=hashlib.sha256(),hashlib.sha1(usedforsecurity=False)
with open(sys.argv[1],'rb') as f:
    for data in iter(lambda:f.read(4*1024*1024),b''):
        a.update(data)
        b.update(data)
print(a.hexdigest(),b.hexdigest())
DIGEST
)
read -r iso_hash iso_sha1 <<< "$digests"
repo="$root/$revision/$iso_hash"
mkdir -p "$repo"
exec 9>"$repo/build.lock"
flock -n 9 || { echo 'Build already running'; exit 1; }
need_packages=0
for tool in cmake clang clang++ ninja git g++ curl wget unzip pkg-config; do
  command -v "$tool" >/dev/null || need_packages=1
done
if (( need_packages )) || ! pkg-config --exists sdl2 vulkan || ! dpkg-query -W -f='${Status}' mesa-vulkan-drivers 2>/dev/null | grep -q 'ok installed'; then
sudo apt-get update
sudo apt-get install -y git cmake ninja-build clang g++ python3 curl wget unzip p7zip-full pkg-config libvulkan-dev mesa-vulkan-drivers libsdl2-dev
fi
if [[ ! -d "$repo/source/.git" ]]; then
  git -c core.autocrlf=false clone https://github.com/snuri00/ps2-web-recomp.git "$repo/source"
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
# Check the intro over a longer exploratory run. Only the build-time runner
# receives simulated input. The browser gets no automatic input.
bash scripts/port.sh godofwar2 "$iso" --frames 5400 2>&1 | tee "$repo/build.log"
# Stage a new package. Keep any previous successful output intact.
out=$(mktemp -d "$repo/.staging-XXXXXXXX")
for name in ps2web.html ps2web.js ps2web.wasm ps2web.data; do
  test -s "build/web-godofwar2/$name"
  cp "build/web-godofwar2/$name" "$out/"
done
find build/web-godofwar2 -maxdepth 1 -type f \( -name '*.worker.js' -o -name '*.mjs' \) -exec cp '{}' "$out/" \;
(cd "$out" && find . -maxdepth 1 -type f ! -name SHA256SUMS.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS.txt)
printf '%s  %s\n' "$iso_hash" "$iso" > "$repo/iso-sha256.txt"
python3 - "$out" "$iso" "$iso_hash" "$revision" "$iso_sha1" <<'PYMANIFEST'
import hashlib,json,sys,pathlib,shutil,struct
out,iso,digest,revision,raw_sha1=sys.argv[1:]; out=pathlib.Path(out)
with open(iso,'rb') as f:
    size=f.seek(0,2); f.seek(32768); pvd=f.read(2048)
    f.seek(max(0,size-2048)); tail=f.read(2048)
def digest_file(path):
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()
manifest={'schema':1,'revision':revision,'iso':{'size':size,'sha256':digest,'rawSha1':raw_sha1,'pvdSha256':hashlib.sha256(pvd).hexdigest(),'tailSha256':hashlib.sha256(tail).hexdigest()},'files':{p.name:{'size':p.stat().st_size,'sha256':digest_file(p)} for p in out.iterdir() if p.is_file() and p.name not in ('manifest.json','SHA256SUMS.txt')}}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
# One uncompressed package. The phone can slice individual components on demand.
# Never append the disc, keys, paths, native logs or screenshots.
header=json.dumps(manifest,separators=(',',':')).encode('utf-8')
with (out/'game.ps2web').open('xb') as package:
    package.write(b'PS2WEB1\n'+struct.pack('<I',len(header))+header)
    for name in sorted(manifest['files']):
        with (out/name).open('rb') as f:
            shutil.copyfileobj(f,package,1024*1024)
PYMANIFEST
dest="$repo/web-package"
if [[ -e "$dest" ]]; then
  dest="$repo/web-package-${out##*-}"
fi
mkdir "$dest"
mv "$out/game.ps2web" "$dest/"
mv -T "$out" "$repo/components-${out##*-}"
out="$dest"
if [[ -s games/godofwar2/explore.log ]]; then
  echo "Last native trial (not a browser performance measurement):"
  tail -n 4 games/godofwar2/explore.log
fi
echo "Copy only game.ps2web to your phone. Use it with the matching ISO or DVD CHD."
printf '\nPrivate output: %s\nDo not upload or publish the generated files.\n' "$out"
if command -v wslpath >/dev/null; then
  printf 'Windows Explorer: '
  wslpath -w "$out"
  if command -v explorer.exe >/dev/null; then explorer.exe "$(wslpath -w "$out")" || true; fi
fi
printf 'Open https://moonlitether.github.io/pixel-archive/ps2-recomp/?v=9#recomp and select the disc and game.ps2web.\n'
