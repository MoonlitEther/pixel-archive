const $ = id => document.getElementById(id);
const required = ["ps2web.html", "ps2web.js", "ps2web.wasm", "ps2web.data"];
const MiB = 1024 ** 2;
let session = null, frame = null, generation = 0, observer;
let reads = 0, previousStats = "", samples = [];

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
checks();

async function sha(blob) {
  const result = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(result), x => x.toString(16).padStart(2,"0")).join("");
}
async function inspect(disc) {
  if (!disc || !/\.iso$/i.test(disc.name)) throw Error("압축을 푼 원본 ISO를 선택하세요.");
  const pvd = new Uint8Array(await disc.slice(32768,34816).arrayBuffer());
  if (pvd.length !== 2048 || pvd.slice(0,7).join() !== "1,67,68,48,48,49,1")
    throw Error("ISO9660 디스크 정보를 확인할 수 없습니다.");
  return pvd;
}
async function verify(files, disc, id) {
  const manifest = files.get("manifest.json");
  if (!manifest) return "manifest.json 없음 · ISO와 빌드의 일치 여부는 미확인";
  if (manifest.size > MiB) throw Error("manifest.json 크기 오류");
  const m = JSON.parse(await manifest.text());
  if (m?.schema !== 1 || !m.iso || !m.files) throw Error("지원하지 않는 manifest.json입니다.");
  if (disc.size !== m.iso.size || await sha(disc.slice(32768,34816)) !== m.iso.pvdSha256 ||
      await sha(disc.slice(-2048)) !== m.iso.tailSha256)
    throw Error("빌드를 만들 때 사용한 ISO와 다릅니다. 원본과 지역판을 확인하세요.");
  for (const name of new Set([...Object.keys(m.files), ...files.keys()])) {
    if (["manifest.json","SHA256SUMS.txt"].includes(name)) continue;
    if (id !== generation) return;
    const f = files.get(name);
    if (!f || !m.files[name] || f.size !== m.files[name].size) throw Error("빌드 구성 또는 크기 불일치 · " + name);
    $("linkstatus").textContent = "SHA-256 검증 중 · " + name;
    if (await sha(f) !== m.files[name].sha256) throw Error("빌드 해시 불일치 · " + name);
  }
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
    const match = /^bytes=(\d*)-(\d*)$/.exec(range || "");
    const invalid = () => new player.Response(null,{status:416,headers:{"Content-Range":"bytes */"+file.size}});
    if (!match || !(match[1] || match[2])) return invalid();
    const start = match[1] ? Number(match[1]) : Math.max(0,file.size-Number(match[2]));
    const end = match[1] && match[2] ? Math.min(file.size-1,Number(match[2])) : file.size-1;
    const length = end-start+1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || length < 1 || length > 8*MiB) return invalid();
    reads++;
    return new player.Response(file.slice(start,end+1),{status:206,headers:{
      ...headers, "Content-Range":'bytes '+start+'-'+end+'/'+file.size, "Content-Length":String(length)
    }});
  };
  $("live").textContent = "ISO 직접 연결 · 엔진 로딩 중";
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

navigator.serviceWorker?.addEventListener("message", e => {
  const d = e.data, port = e.ports[0];
  if (!port || d?.type !== "local-recomp-file") return;
  port.postMessage(session?.id === d.session ? session.files.get(d.name) || null : null);
  port.close();
});
function reset() {
  ++generation;
  session = null;
  $("run").hidden = true;
  $("prepare").disabled = false;
  $("linkstatus").textContent = "";
  $("report").textContent = "";
}
$("disc").onchange = async () => {
  reset();
  const f = $("disc").files[0];
  $("result").textContent = "";
  if (!f) return;
  try {
    await inspect(f);
    if (f === $("disc").files[0]) $("result").textContent = (f.size / 2**30).toFixed(2) + " GiB · ISO9660 확인";
  } catch (e) { if (f === $("disc").files[0]) $("result").textContent = e.message; }
};
$("build").onchange = reset;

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
    const disc = $("disc").files[0], files = new Map();
    for (const f of $("build").files) {
      if (files.has(f.name)) throw Error("중복 파일 · "+f.name);
      if (!/^(?:ps2web\.(?:html|js|wasm|data)|[\w.-]+\.(?:worker\.js|mjs)|manifest\.json|SHA256SUMS\.txt)$/.test(f.name))
        throw Error("private-web 폴더의 빌드 파일만 선택하세요 · "+f.name);
      files.set(f.name,f);
    }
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
    if (!head.ok || Number(head.headers.get("Content-Length")) !== disc.size) throw Error("디스크 용량 인식 오류");
    const offsets = [disc.size-2048];
    if (disc.size >= 2**32+1024) offsets.push(2**32-1024);
    await Promise.all([probe(iso,disc.size,32768,pvd), probe(new URL("ps2web.wasm",url),files.get("ps2web.wasm").size,0,magic),
      ...offsets.map(async at => probe(iso,disc.size,at,new Uint8Array(await disc.slice(at,at+2048).arrayBuffer())))]);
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
    if (/^Halted/i.test(state)) { $("live").textContent = state; return; }
    if (match && data !== previousStats && !document.hidden) {
      samples.push([Number(match[1]),Number(match[2])]);
      if (samples.length > 60) samples.shift();
    }
    previousStats = data;
    $("live").textContent = match ? '게임 '+match[1]+' FPS · 표시 '+match[2]+' FPS · 읽기 '+reads+'회'
      : doc.getElementById("start")?.disabled === false ? "준비 완료 · Start를 누르세요" : state;
  };
  observer = new MutationObserver(update);
  for (const el of [stats,doc.getElementById("start"),doc.getElementById("status")])
    if (el) observer.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled"]});
  update();
}
$("run").onclick = () => {
  if (!session || frame) return;
  reads = 0; previousStats = ""; samples = [];
  $("launcher").hidden = true;
  $("player").hidden = false;
  document.body.classList.add("playing");
  $("live").textContent = "플레이어 여는 중…";
  frame = document.createElement("iframe");
  frame.title = "PS2 Web Recomp";
  frame.allow = "fullscreen; gamepad; autoplay; cross-origin-isolated";
  frame.src = session.url.href;
  frame.onload = watchEngine;
  $("player").append(frame);
};
$("stop").onclick = () => {
  if (frame.contentWindow.Module?.running && !confirm("저장하지 않은 진행 상황은 사라집니다. 플레이어를 닫을까요?")) return;
  observer?.disconnect();
  frame.remove(); frame = null;
  $("player").hidden = true;
  document.body.classList.remove("playing");
  $("launcher").hidden = false;
  const avg = col => (samples.reduce((v,s) => v+s[col],0)/samples.length).toFixed(1);
  $("report").textContent = "직접 읽기 요청 "+reads+"회 · " + (samples.length ?
    "최근 "+samples.length+"회 측정 평균 · 게임 "+avg(0)+" FPS / 화면 표시 "+avg(1)+" FPS" : "측정된 게임 프레임 없음");
  $("run").focus();
};
