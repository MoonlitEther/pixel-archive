import {layerHint} from "./dvd9.js?v=8";
import {visitorDisc,inspectBoot} from "./visitor.js?v=8";
import {openCHD} from "./dvd.js?v=7";
// Returning visitors may still be controlled by the ISO-only worker.
const workerURL = new URL("./coi-serviceworker.js?v=8",location.href).href;
const sw = navigator.serviceWorker;
const upgraded = sw?.controller && sw.controller.scriptURL !== workerURL
  ? sw.register(workerURL,{updateViaCache:"none"}).then(() => {
      if (sw.controller?.scriptURL === workerURL) return true;
      return new Promise(resolve => {
        const check = () => {
          if (sw.controller?.scriptURL === workerURL) finish(true);
        };
        const timer = setTimeout(() => finish(false),12000);
        function finish(ok) { clearTimeout(timer); sw.removeEventListener("controllerchange",check); resolve(ok); }
        sw.addEventListener("controllerchange",check);
        check();
      });
    }).catch(() => false)
  : Promise.resolve(true);
let dvd = null;
function currentDisc() {
  const input = $("disc").files[0];
  if (input && /\.chd$/i.test(input.name)) {
    if (!dvd) dvd = openCHD(input);
    return dvd.ready;
  }
  if (!input || !/\.iso$/i.test(input.name)) throw Error("원본 ISO 또는 DVD 방식의 CHD를 선택하세요.");
  return input;
}
async function readBytes(file,start,end) {
  return new Uint8Array(await (await file.slice(start,end)).arrayBuffer());
}
function interval(range,size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || "");
  if (!m || !(m[1] || m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0,size-Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size-1,Number(m[2])) : size-1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end-start+1 > 8*MiB) return null;
  return {start,end};
}
const $ = id => document.getElementById(id);
const required = ["ps2web.html", "ps2web.js", "ps2web.wasm", "ps2web.data"];
const MiB = 1024 ** 2;
let session = null, frame = null, generation = 0, observer;
let reads = 0, previousStats = "", samples = [], engineError = "";

function accepts(body) {
  const header = [0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10];
  try {
    return WebAssembly.validate(new Uint8Array(header.concat([body.length+2,1,body.length], body)));
  } catch { return false; }
}
function features() {
  return [
    ["보안 연결", isSecureContext],
    ["브라우저 격리", crossOriginIsolated && !!navigator.serviceWorker?.controller],
    ["공유 메모리", typeof SharedArrayBuffer === "function"],
    ["JSPI", typeof WebAssembly.Suspending === "function"],
    ["예외 처리", accepts([0,31,64,0,11,11])],
    ["꼬리 호출", accepts([0,18,0,11])],
    ["SIMD", accepts([0,253,12,...Array(16).fill(0),26,11])]
  ];
}
async function checks() {
  let gpu;
  try { gpu = await navigator.gpu?.requestAdapter({powerPreference:"high-performance"}); } catch {}
  const accelerated = !!gpu && !gpu.info?.isFallbackAdapter && gpu.info?.architecture !== "swiftshader";
  const rows = features(), missing = rows.some(([,v]) => !v);
  $("summary").textContent = missing ? "필수 기능 부족 · 최신 Chrome 또는 Edge에서 다시 확인하세요"
    : accelerated ? "필수 기능 확인 · WebGPU 어댑터 감지" : "WebGPU 가속 미확인 · 게임이 느릴 수 있습니다";
  $("summary").className = missing || !accelerated ? "warn" : "ok";
  $("checks").textContent = [...rows, ["WebGPU 하드웨어 어댑터", accelerated]]
    .map(([n,v]) => (v ? "✓ " : "× ") + n).join("\n");
}
$("check").onclick = checks;
let standard = true, guest = null;
function mode(direct) {
  if (frame || standard === direct) return;
  reset();
  standard = direct;
  $("standard").setAttribute("aria-pressed",String(direct));
  $("custom").setAttribute("aria-pressed",String(!direct));
  $("advanced").hidden = direct;
  $("tips").hidden = !direct;
  $("options").hidden = !direct;
  $("quick-note").hidden = !direct;
  $("custom-note").hidden = direct;
  $("quick").hidden = !direct || !$("disc").files.length;
  if (!direct) checks();
}
function selectMode(direct) {
  history.replaceState(null, "", location.pathname + location.search + (direct ? "" : "#recomp"));
  mode(direct);
}
$("standard").onclick = () => selectMode(true);
$("custom").onclick = () => selectMode(false);
$("switch").onclick = () => selectMode(false);
const selectEngine = () => mode(location.hash !== "#recomp");
addEventListener("hashchange",selectEngine);
selectEngine();
if (crossOriginIsolated) $("disc").disabled = false;
else $("result").textContent = "브라우저 격리 준비 중입니다. 자동으로 새로고침되지 않으면 최신 Chrome 또는 Edge에서 페이지를 다시 열어 주세요.";


async function sha(blob) {
  const result = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(result), x => x.toString(16).padStart(2,"0")).join("");
}
async function inspect(disc) {
  const pvd = await readBytes(disc,32768,34816);
  if (pvd.length !== 2048 || pvd.slice(0,7).join() !== "1,67,68,48,48,49,1")
    throw Error("ISO9660 디스크 정보를 확인할 수 없습니다.");
  return pvd;
}
const component = /^(?:ps2web\.(?:html|js|wasm|data)|[\w.-]+\.(?:worker\.js|mjs))$/;
async function openBuild(input) {
  const files = new Map();
  if (input.some(f => /\.ps2web$/i.test(f.name))) {
    if (input.length !== 1) throw Error("개인 빌드에서 .ps2web 파일 하나만 선택하세요.");
    const file = input[0];
    const header = await readBytes(file,0,12);
    if (header.length !== 12 || new TextDecoder().decode(header.subarray(0,8)) !== "PS2WEB1\n")
      throw Error("개인 빌드 파일 형식이 다릅니다.");
    const size = new DataView(header.buffer).getUint32(8,true);
    let offset = 12+size;
    if (!size || size > MiB || offset >= file.size) throw Error("개인 빌드 헤더 크기 오류");
    const manifest = file.slice(12,offset);
    let meta;
    try { meta = JSON.parse(await manifest.text()); }
    catch { throw Error("개인 빌드 헤더가 손상됐습니다."); }
    if (meta?.schema !== 1 || !meta.iso || !meta.files || typeof meta.files !== "object" ||
        Array.isArray(meta.files) || Object.keys(meta.files).length > 32)
      throw Error("개인 빌드 목록이 잘못됐습니다.");
    files.set("manifest.json",manifest);
    for (const name of Object.keys(meta.files).sort()) {
      const n = meta.files[name]?.size;
      if (!component.test(name) || !Number.isSafeInteger(n) || n<=0 || n>512*MiB || offset+n>file.size)
        throw Error("개인 빌드 구성 또는 크기 오류 · "+name);
      files.set(name,file.slice(offset,offset+n));
      offset+=n;
    }
    if (offset!==file.size) throw Error("개인 빌드 전체 크기 불일치");
  } else {
    for (const f of input) {
      if (files.has(f.name)) throw Error("중복 파일 · "+f.name);
      if (!component.test(f.name) && !["manifest.json","SHA256SUMS.txt"].includes(f.name))
        throw Error("개인 빌드 파일만 선택하세요 · "+f.name);
      files.set(f.name,f);
    }
  }
  return files;
}

async function verify(files, disc, id) {
  const manifest = files.get("manifest.json");
  if (!manifest) return "manifest.json 없음 · ISO와 빌드의 일치 여부는 미확인";
  if (manifest.size > MiB) throw Error("manifest.json 크기 오류");
  const m = JSON.parse(await manifest.text());
  if (m?.schema !== 1 || !m.iso || !m.files) throw Error("지원하지 않는 manifest.json입니다.");
  const hasHash = !!(disc.rawSha1 && m.iso.rawSha1);
  if (hasHash && disc.rawSha1 !== m.iso.rawSha1)
    throw Error("CHD 헤더의 원본 디스크 SHA-1이 개인 빌드와 다릅니다. 같은 ISO로 만든 CHD를 선택하세요.");
  if (disc.size !== m.iso.size || await sha(await disc.slice(32768,34816)) !== m.iso.pvdSha256 ||
      await sha(await disc.slice(-2048)) !== m.iso.tailSha256)
    throw Error("빌드를 만들 때 사용한 ISO와 다릅니다. 원본과 지역판을 확인하세요.");
  for (const name of new Set([...Object.keys(m.files), ...files.keys()])) {
    if (["manifest.json","SHA256SUMS.txt"].includes(name)) continue;
    if (id !== generation) return;
    const f = files.get(name);
    if (!f || !m.files[name] || f.size !== m.files[name].size) throw Error("빌드 구성 또는 크기 불일치 · " + name);
    $("linkstatus").textContent = "SHA-256 검증 중 · " + name;
    if (await sha(f) !== m.files[name].sha256) throw Error("빌드 해시 불일치 · " + name);
  }
  if (hasHash) return "빌드 SHA-256 일치 · CHD 헤더의 원본 SHA-1과 디스크 표본 일치";
  return "빌드 SHA-256 일치 · ISO 용량과 앞뒤 표본 일치 (전체 ISO 해시 제외)";
}

// Only the running player gets this hook. The upstream runtime asks for 256 KiB at a time.
// Keep byte offsets as Numbers, including offsets beyond the first 4 GiB.
function attachDisc(player) {
  if (!session || player !== frame?.contentWindow || player.location.pathname !== session.url.pathname) return;
  const file = session.files.get("disc.iso");
  const normal = player.fetch.bind(player);
  const target = new URL("disc.iso", player.location.href).href;
  const headers = {"Accept-Ranges":"bytes", "Content-Type":"application/octet-stream",
                   "Cache-Control":"no-store", "Content-Length":String(file.size)};
  player.fetch = async (input, init) => {
    const req = input instanceof player.Request ? input : null;
    if (new URL(req?.url ?? input, player.location.href).href !== target) return normal(input,init);
    const method = (init?.method || req?.method || "GET").toUpperCase();
    if (method === "HEAD") return new player.Response(null,{headers});
    if (method !== "GET") return new player.Response(null,{status:405});
    const range = new player.Headers(init?.headers ?? req?.headers).get("Range");
    const span = interval(range,file.size);
    if (!span) return new player.Response(null,{status:416,headers:{"Content-Range":"bytes */"+file.size}});
    const {start,end} = span, length = end-start+1;
    let part;
    try { part = file.compressed ? await file.slice(start,end+1) : file.slice(start,end+1); }
    catch (e) { engineError = "디스크 읽기 실패 · "+start+" · "+e.message; $("live").textContent = engineError; throw e; }
    reads++;
    return new player.Response(part,{status:206,headers:{
      ...headers, "Content-Range":'bytes '+start+'-'+end+'/'+file.size, "Content-Length":String(length)
    }});
  };
  $("live").textContent = (file.compressed ? "CHD" : "ISO") + " 직접 연결 · 엔진 로딩 중";
}
window.pixelConnectDisc = attachDisc;

async function playerHTML(html) {
  if (html.size > 8*MiB) throw Error("ps2web.html 크기를 확인하세요.");
  const source = await html.text();
  // Insert before the engine template, without modifying its script tag or saved files.
  const pos = source.search(/<(?:template|script)\b/i);
  if (pos < 0) throw Error("실행 스크립트를 찾지 못했습니다.");
  const bridge = '<style>#invite{display:none!important}</style><script>parent.pixelConnectDisc(window)</script>';
  return new Blob([source.slice(0,pos),bridge,source.slice(pos)], {type:"text/html"});
}

navigator.serviceWorker?.addEventListener("message", async e => {
  const d = e.data, port = e.ports[0];
  if (!port || d?.type !== "local-recomp-file") return;
  const file = session?.id === d.session ? session.files.get(d.name) : null;
  try {
    if (!file?.compressed) { port.postMessage(file || null); return; }
    const span = d.method === "GET" && interval(d.range,file.size);
    const part = span ? await file.slice(span.start,span.end+1) : null;
    port.postMessage({dvd:true,size:file.size,part});
  } catch (e) { port.postMessage(null); }
  finally { port.close(); }
});
function reset() {
  ++generation;
  session = null;
  $("run").hidden = true;
  $("prepare").disabled = false;
  $("linkstatus").textContent = "";
  $("report").textContent = "";
  $("quick").disabled = false;
}
$("disc").onchange = async () => {
  reset();
  dvd?.close(); dvd = null;
  $("quick").hidden=true;
  const f = $("disc").files[0], id = generation;
  $("result").textContent = "";
  if (!f) return;
  try {
    $("result").textContent = "디스크 확인 중…";
    const disc = await currentDisc();
    await inspect(disc);
    if (f === $("disc").files[0]) $("result").textContent = (disc.compressed ?
      "DVD CHD · " + Math.max(0.01, f.size / MiB).toFixed(2) + " MiB 압축 파일 · 원본 " : "ISO · ") +
      (disc.size / MiB).toFixed(1) + " MiB · ISO9660 확인";
    if (id === generation && standard && f === $("disc").files[0]) await launchVisitor();
  } catch (e) { if (f === $("disc").files[0]) $("result").textContent = e.message; }
};
$("build").onchange = reset;
$("preset").onchange = () => {
  $("description").textContent = {
    direct:"소리 보정은 자동으로 켜집니다. EE를 낮춰도 오프닝이 진행되지 않을 수 있습니다.",
    balance:"PS2 CPU를 75%로 설정하고 소리 보정을 적용합니다. 동작이 느려지거나 영상이 어긋나면 기본으로 돌리세요.",
    half:"PS2 CPU의 가상 클럭을 절반으로 줄입니다. 움직임이 더 느려지거나 소리·영상이 어긋나면 기본으로 되돌리세요.",
    stock:"호환성 문제를 비교할 때 사용하세요. 연산 최적화와 클럭 조정을 끕니다."
  }[$("preset").value];
};
$("quick").onclick = launchVisitor;
window.pixelVisitorDisc = win => win === frame?.contentWindow && standard ? guest?.disc : null;
async function launchVisitor() {
  if (!standard || frame || $("quick").disabled) return;
  const id = ++generation;
  $("quick").disabled = true;
  $("report").textContent = "PS2 부팅 파일 확인 중…";
  try {
    const disc = await currentDisc();
    const input = visitorDisc(disc);
    const pvd = await inspect(disc);
    const serial = await inspectBoot(input,pvd);
    input.layer = await layerHint(input,pvd);
    if (id !== generation) return;
    input.direct = $("preset").value !== "stock" && await upgraded;
    input.clock = ({half:50,balance:75})[$("preset").value] || 100;
    if (id !== generation) return;
    guest = {disc:input,serial,format:disc.compressed ? "CHD" : "ISO"};
    $("report").textContent = "";
    openPlayer();
  } catch (e) {
    if (id === generation) {
      guest = null;
      $("report").textContent = "실행 준비 실패 · "+e.message;
      $("quick").hidden = false;
    }
  } finally { if (id === generation) $("quick").disabled = false; }
}

// A busy pthread can stall before it has made even one disc request.
// Never restart during a read, a DVD scan, or after Starting / first frame.
let bootTimer;
window.pixelBootSent = win => {
  if (!standard || frame?.contentWindow!==win || !guest) return;
  const count=guest.disc.metrics.reads;
  const pending=()=>frame?.contentWindow===win && guest?.disc.metrics.reads===count &&
    frame.contentDocument?.getElementById("status")?.dataset.kind==="pending" &&
    !frame.contentDocument?.getElementById("log")?.textContent.includes("Starting");
  const check=()=>{
    if (!pending()) return;
    if (document.hidden) { bootTimer=setTimeout(check,8000); return; }
    if (guest.retried) {
      guest.stallReads=count;
      $("live").textContent="엔진 응답 없음 · 페이지를 새로고침하세요";
      return;
    }
    guest.retried=true;
    detachPlayer();
    openPlayer();
  };
  bootTimer=setTimeout(check,8000);
};
window.pixelVisitorReady = win => {
  if (standard && frame?.contentWindow === win) watchVisitor();
};
function watchVisitor() {
  observer?.disconnect();
  const doc = frame.contentDocument, status = doc?.getElementById("status"), fps = doc?.getElementById("fps");
  if (!status || !fps) {
    $("live").textContent = status?.textContent || "Play! 화면 로딩 실패 · 닫고 다시 시도하세요";
    return;
  }
  let previousRead=guest.disc.metrics.reads, previousWait=guest.disc.metrics.waitMs;
  let previousAudio=0;
  const update = events => {
    const state = status.dataset.kind;
    const rate = Number.parseInt(fps.textContent,10);
    const {disc,format} = guest;
    if (state==="error" || disc.metrics.error) {
      $("live").textContent = disc.metrics.error || status.textContent;
      return;
    }
    const audio=disc.metrics.audio;
    if (events.some(e => e.target===fps)) {
      const ms=Number(fps.dataset.ms), frames=Number(fps.dataset.frames);
      if (state==="running" && !document.hidden && Number.isFinite(rate) && ms>0 && Number.isFinite(frames)) {
        samples.push([frames,ms,disc.metrics.waitMs-previousWait,disc.metrics.reads-previousRead,(audio?.frames??0)-previousAudio]);
      }
      previousAudio=audio?.frames??0;
      previousWait=disc.metrics.waitMs;
      previousRead=disc.metrics.reads;
      if (samples.length>60) samples.shift();
    }
    const boot = disc.metrics.scanAt ? "DVD 2층 탐색 중 · "+Math.floor(100*disc.metrics.scanAt/disc.size)+"% 지점" : guest.retried ? "엔진 재시도 중…" : "부팅 중…";
    if (state==="pending" && disc.metrics.reads===guest.stallReads) return;
    guest.mode = status.dataset.jit==="direct" ? "EE "+(disc.metrics.clock||100)+"%" : "호환";
    const speed=audio?.rate ? " · 속도 약 "+audio.rate+"%" : "";
    $("live").textContent = format+" · "+guest.mode+" · "+(state==="running" ? fps.textContent+speed : boot);
  };
  observer = new MutationObserver(update);
  for (const node of [fps,status]) observer.observe(node,{childList:true,subtree:true});
  update([]);
}


async function probe(url, size, start, expected) {
  const end = start + expected.length - 1;
  const r = await fetch(url,{headers:{Range:'bytes='+start+'-'+end},cache:"no-store"});
  if (r.status !== 206 || r.headers.get("Content-Range") !== 'bytes '+start+'-'+end+'/'+size)
    throw Error("부분 읽기 응답 오류 · " + start);
  const actual = new Uint8Array(await r.arrayBuffer());
  if (actual.length !== expected.length || !actual.every((b,i) => b === expected[i])) throw Error("읽은 데이터 불일치 · " + start);
}
$("prepare").onclick = async () => {
  reset();
  const id = generation, status = $("linkstatus");
  $("prepare").disabled = true;
  status.textContent = "파일 확인 중…";
  try {
    const missing = features().filter(([,v]) => !v).map(([n]) => n);
    if (missing.length) throw Error("필수 기능 미지원 · "+missing.join(", ")+"\n최신 Chrome 또는 Edge에서 새로고침하세요.");
    const disc = await currentDisc();
    const files = await openBuild([...$("build").files]);
    if (id !== generation) return;
    if (disc.compressed && !await upgraded && sw?.controller?.scriptURL !== workerURL) throw Error("CHD 지원 업데이트가 필요합니다. 새로고침하세요.");
    const pvd = await inspect(disc);
    for (const n of required) if (!files.get(n)?.size) throw Error("필수 파일 누락 · "+n);
    const magic = new Uint8Array(await files.get("ps2web.wasm").slice(0,8).arrayBuffer());
    if (magic.join() !== "0,97,115,109,1,0,0,0") throw Error("WASM 형식 오류");
    const detail = await verify(files,disc,id);
    if (id !== generation) return;
    files.delete("manifest.json"); files.delete("SHA256SUMS.txt");
    files.set("ps2web.html",await playerHTML(files.get("ps2web.html")));
    files.set("disc.iso",disc);
    if (id !== generation) return;
    const key = crypto.randomUUID();
    const url = new URL("./local/"+key+"/ps2web.html?PS2_SCALE=1",location.href);
    session = {id:key, files, url};
    const iso = new URL("disc.iso",url);
    const head = await fetch(iso,{method:"HEAD",cache:"no-store"});
    if (!head.ok || Number(head.headers.get("Content-Length")) !== disc.size) throw Error("디스크 연결 실패 · 새로고침 후 다시 선택하세요");
    const offsets = [disc.size-2048];
    if (disc.size >= 2**32+1024) offsets.push(2**32-1024);
    await Promise.all([probe(iso,disc.size,32768,pvd), probe(new URL("ps2web.wasm",url),files.get("ps2web.wasm").size,0,magic),
      ...offsets.map(async at => probe(iso,disc.size,at,await readBytes(disc,at,at+2048)))]);
    if (id !== generation) return;
    status.textContent = detail + "\n부분 읽기 통과 · " + (offsets.length > 1 ? "4 GiB 경계 및 " : "") + "마지막 섹터 확인";
    $("run").hidden = false;
  } catch(e) {
    if (id === generation) { session = null; status.textContent = "검증 실패 · "+e.message; }
  } finally { if (id === generation) $("prepare").disabled = false; }
};

function watchEngine() {
  observer?.disconnect();
  const doc = frame.contentDocument, stats = doc?.getElementById("stats");
  samples = []; previousStats = "";
  if (!stats) { $("live").textContent = "실행 화면을 확인하세요 · 오류 시 닫고 파일을 다시 검증하세요"; return; }
  const update = () => {
    const state = doc.getElementById("status")?.textContent || "";
    const data = stats.textContent;
    const match = /([\d.]+) fps \((\d+) on screen\)/i.exec(data);
    if (/^Halted/i.test(state)) engineError = state;
    if (engineError) { $("live").textContent = engineError; return; }
    if (match && data !== previousStats && !document.hidden) {
      samples.push([Number(match[1]),Number(match[2])]);
      if (samples.length > 60) samples.shift();
    }
    previousStats = data;
    const slow = frame.contentWindow.Module?.gpuHelp;
    $("live").textContent = match ? (slow ? "GPU 가속 미확인 · " : "")+'게임 '+match[1]+' FPS · 표시 '+match[2]+' FPS · 읽기 '+reads+'회'
      : doc.getElementById("start")?.disabled === false ? (slow ? "GPU 가속 미확인 · Start로 시작" : "준비 완료 · Start를 누르세요") : state;
  };
  observer = new MutationObserver(update);
  for (const el of [stats,doc.getElementById("start"),doc.getElementById("status")])
    if (el) observer.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled"]});
  update();
}
$("run").onclick = openPlayer;
function openPlayer() {
  if (frame || (standard ? !guest : !session)) return;
  reads = 0; previousStats = ""; samples = []; engineError = "";
  $("launcher").hidden = true;
  $("player").hidden = false;
  document.body.classList.add("playing");
  $("live").textContent = "플레이어 여는 중…";
  frame = document.createElement("iframe");
  frame.title = standard ? "Play!" : "PS2 Web Recomp";
  frame.allow = "fullscreen; gamepad; autoplay; cross-origin-isolated";
  frame.src = standard ? "./quick.html?v=9" : session.url.href;
  frame.onload = standard ? null : watchEngine;
  $("player").append(frame);
};
function detachPlayer() {
  clearTimeout(bootTimer);
  observer?.disconnect();
  observer=null;
  if (standard) frame.contentWindow.closeVisitor?.();
  frame.remove(); frame = null;
}
$("stop").onclick = () => {
  if (!frame) return;
  if ((frame.contentWindow.Module?.running || frame.contentDocument?.documentElement.dataset.emulator==="running") && !confirm("저장하지 않은 진행 상황은 사라집니다. 플레이어를 닫을까요?")) return;
  detachPlayer();
  $("player").hidden = true;
  document.body.classList.remove("playing");
  $("launcher").hidden = false;
  const avg = col => (samples.reduce((v,s) => v+s[col],0)/samples.length).toFixed(1);
  if (standard) {
    const {disc,format,serial}=guest;
    const seconds = samples.reduce((n,s)=>n+s[1],0)/1000;
    const rate = seconds ? samples.reduce((n,s)=>n+s[0],0)/seconds : 0;
    const sum=col=>samples.reduce((n,s)=>n+s[col],0);
    const io=samples.length ? "\n디스크 읽기 "+sum(3)+"회 · 응답 대기 합계 "+Math.round(sum(2))+" ms" : "";
    const audio=disc.metrics.audio;
    const speed=audio?.frames && seconds>0 && samples.length>1 ?
      " · 추정 속도 "+Math.round(sum(4)/44100/seconds*100)+"%" : "";
    const sound=audio?.frames ? "\n"+audio.mode+(audio.holes!=null ?
      " · 보정 중 소리 공급 중단 "+audio.holes+"회 ("+audio.gapMs+" ms)" : "") : "";
    $("report").textContent = "Play! · "+format+" · "+serial+(disc.metrics.layerHint ? " · DVD 2층 위치 확인" : "")+"\n"+
      (guest.mode || "준비 중")+" · "+(seconds ? "최근 "+seconds.toFixed(1)+"초 평균 "+rate.toFixed(1)+" FPS" : "엔진에서 측정된 프레임 없음")+speed+sound+io+
      (disc.metrics.error ? "\n"+disc.metrics.error : "");
    guest=null;
    $("quick").hidden = false;
    $("quick").focus();
    return;
  }
  $("report").textContent = (engineError ? engineError+"\n" : "")+"직접 읽기 요청 "+reads+"회 · " + (samples.length ?
    "최근 "+samples.length+"회 측정 평균 · 게임 "+avg(0)+" FPS / 화면 표시 "+avg(1)+" FPS" : "측정된 게임 프레임 없음");
  $("run").focus();
};
