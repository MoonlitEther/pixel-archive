const $=id=>document.getElementById(id);
const header=[0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10];
function accepts(body){try{return WebAssembly.validate(new Uint8Array(header.concat([body.length+2,1,body.length],body)))}catch{return false}}
async function checks(){const rows=[["HTTPS",isSecureContext],["Cross-origin isolation",crossOriginIsolated],["SharedArrayBuffer",typeof SharedArrayBuffer==="function"],["JSPI",typeof WebAssembly.Suspending==="function"],["Exception handling",accepts([0,31,64,0,11,11])],["Tail calls",accepts([0,18,0,11])],["SIMD",accepts([0,253,12,...Array(16).fill(0),26,11])]];let gpu=false;try{gpu=!!(await navigator.gpu?.requestAdapter())}catch{}rows.push(["WebGPU adapter",gpu]);$("checks").textContent=rows.map(([n,v])=>(v?"PASS":"FAIL")+" · "+n).join("\n");}
export function rangeResponse(file,method,range){const size=file.size;const headers={"Accept-Ranges":"bytes","Content-Type":"application/octet-stream"};if(method==="HEAD")return new Response(null,{headers:{...headers,"Content-Length":String(size)}});if(method!=="GET")return new Response(null,{status:405});if(!range)return new Response(file,{headers:{...headers,"Content-Length":String(size)}});const m=/^bytes=(\d*)-(\d*)$/.exec(range);const bad=()=>new Response(null,{status:416,headers:{...headers,"Content-Range":"bytes */"+size}});if(!m||(!m[1]&&!m[2])||size===0)return bad();let start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));let end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return bad();return new Response(file.slice(start,end+1),{status:206,headers:{...headers,"Content-Range":"bytes "+start+"-"+end+"/"+size,"Content-Length":String(end-start+1)}});}
$("check").onclick=checks;checks();
let token=0;$("disc").onchange=async()=>{const id=++token,f=$("disc").files[0];if(!f)return;try{const head=rangeResponse(f,"HEAD");const t=performance.now();const response=rangeResponse(f,"GET","bytes=32768-34815");const b=new Uint8Array(await response.arrayBuffer());const iso=b.length===2048&&String.fromCharCode(...b.slice(1,6))==="CD001";const last=rangeResponse(f,"GET","bytes=-2048");const tail=await last.arrayBuffer();if(id!==token)return;$("result").textContent=["파일: "+f.name,"용량: "+head.headers.get("Content-Length")+" bytes","ISO9660 PVD: "+(iso?"확인":"미확인"),"부분 읽기: "+response.status+" / "+b.length+" bytes","끝 영역 읽기: "+last.status+" / "+tail.byteLength+" bytes","검사 시간: "+(performance.now()-t).toFixed(1)+" ms","게임 부팅은 아직 미구현"].join("\n");}catch(e){if(id===token)$("result").textContent="검사 실패: "+e.message}};


const sessions=new Map();
let active=null;
const must=["ps2web.html","ps2web.js","ps2web.wasm","ps2web.data"];
navigator.serviceWorker?.addEventListener("message",e=>{
 const d=e.data,p=e.ports[0];if(!p||d?.type!=="local-recomp-file")return;
 const f=sessions.get(d.session)?.get(d.name);p.postMessage(f||null);p.close();
});
$("prepare").onclick=async()=>{
 $("run").hidden=true;const status=$("linkstatus");status.textContent="검사 중...";
 try{
 if(!crossOriginIsolated||!navigator.serviceWorker?.controller)throw Error("격리된 브라우저 환경이 필요합니다. 페이지를 새로고침하세요.");
 const disc=$("disc").files[0];if(!disc||!disc.name.toLowerCase().endsWith(".iso"))throw Error("원본 ISO를 선택하세요.");
 const map=new Map();for(const f of $("build").files){if(map.has(f.name))throw Error("중복 파일: "+f.name);if(!/^[A-Za-z0-9_.-]+$/.test(f.name))throw Error("지원하지 않는 빌드 파일명: "+f.name);map.set(f.name,f);}
 for(const n of must)if(!map.get(n)?.size)throw Error("필수 빌드 파일 누락: "+n);
 const magic=new Uint8Array(await map.get("ps2web.wasm").slice(0,4).arrayBuffer());if(magic.join(",")!=="0,97,115,109")throw Error("WASM 형식 오류");
 const pvd=new Uint8Array(await disc.slice(32768,34816).arrayBuffer());if(String.fromCharCode(...pvd.slice(1,6))!=="CD001")throw Error("ISO9660 형식을 확인하지 못했습니다.");
 map.set("disc.iso",disc);if(active)sessions.delete(active);active=crypto.randomUUID();sessions.set(active,map);
 const base=new URL("./local/"+active+"/",location.href);
 const h=await fetch(new URL("disc.iso",base),{method:"HEAD",cache:"no-store"});
 const q=await fetch(new URL("disc.iso",base),{headers:{Range:"bytes=32768-34815"},cache:"no-store"});const bytes=new Uint8Array(await q.arrayBuffer());
 if(!h.ok||Number(h.headers.get("Content-Length"))!==disc.size||q.status!==206||q.headers.get("Content-Range")!=="bytes 32768-34815/"+disc.size||bytes.length!==pvd.length||!bytes.every((b,i)=>b===pvd[i]))throw Error("서비스 워커의 로컬 디스크 요청 검증 실패");
 const w=await fetch(new URL("ps2web.wasm",base),{headers:{Range:"bytes=0-3"},cache:"no-store"});if(w.status!==206||new Uint8Array(await w.arrayBuffer()).join(",")!==magic.join(","))throw Error("WASM 연결 검증 실패");
 $("run").href=new URL("ps2web.html",base).href;$("run").hidden=false;status.textContent="로컬 HEAD / Range / WASM 요청 통과. 게임 실행 페이지를 열 수 있습니다. 실제 부팅은 아직 검증되지 않았습니다.";
 }catch(e){if(active)sessions.delete(active);active=null;status.textContent="실패: "+e.message;}
};
