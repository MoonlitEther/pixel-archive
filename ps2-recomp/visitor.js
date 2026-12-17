// Use a bounded, session-only cache for the 2 KiB sector requests made by Play!.
// All offsets are full JS Numbers. Disc content is never put into CacheStorage.
const sector = 2048, block = 128 * 1024;
export function visitorDisc(disc) {
  const pages = new Map();
  // Two decoded pages shared only with this session's Play! threads.
  // A hit avoids both synchronous UI-thread calls (read and completion).
  let shared=null;
  try {
    shared={tag:new Int32Array(new SharedArrayBuffer(16)),
      pages:new Uint8Array(new SharedArrayBuffer(block*2))};
  } catch { /* Use the async page cache alone. */ }
  const metrics = {mainReads:0,waitMs:0,misses:0,bytes:0,error:"",
    get hits(){return shared ? Atomics.load(shared.tag,0) : 0},
    get reads(){return this.mainReads+this.hits}
  };
  function publish(index,bytes){
    if(!shared || bytes.length!==block)return;
    const slot=index&1;
    if(Atomics.load(shared.tag,slot+1)===index+1)return;
    Atomics.store(shared.tag,slot+1,0);
    shared.pages.set(bytes,slot*block);
    Atomics.store(shared.tag,slot+1,index+1);
  }
  async function page(index) {
    const at = index*block, end = Math.min(at+block,disc.size);
    let entry = pages.get(index);
    if (entry) pages.delete(index);
    else {
      metrics.misses++;
      entry = (async () => {
        const data = disc.readBuffer ? await disc.readBuffer(at,end) : await disc.slice(at,end).arrayBuffer();
        if (data.byteLength !== end-at) throw Error("디스크 일부를 읽지 못했습니다.");
        return new Uint8Array(data);
      })();
      if (pages.size >= 64) pages.delete(pages.keys().next().value);
    }
    pages.set(index,entry);
    try { const data=await entry; publish(index,data); return data; }
    catch (e) { pages.delete(index); metrics.error=e.message; throw e; }
  }
  async function read(at,end) {
    if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(end) || end < at || end-at > 8*1024*1024)
      throw Error("디스크 요청 범위가 잘못되었습니다.");
    end = Math.min(disc.size,end);
    const started=performance.now();
    const out = new Uint8Array(Math.max(0,end-at));
    metrics.mainReads++;
    if (end-at===6 && at%sector===0 && disc.size>=2295104*sector) {
      metrics.scanAt=at;
    } else { metrics.scanAt=null; }
    metrics.bytes+=out.length;
    let offset = 0;
    while (at < end) {
      const data = await page(Math.floor(at/block)), local = at%block;
      const n = Math.min(end-at,data.length-local);
      out.set(data.subarray(local,local+n),offset);
      at+=n; offset+=n;
    }
    metrics.waitMs+=performance.now()-started;
    return out;
  }
  return {
    name:"disc.iso",size:disc.size,metrics,read,shared,
    slice(start,end) { return {arrayBuffer:async () => (await read(start,end)).buffer}; }
  };
}

const decoder = new TextDecoder("ascii");
const u32 = (bytes,p) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(p,true);
function record(bytes,p,size) {
  if (bytes[p] < 34 || p+bytes[p] > bytes.length || bytes[p+32]+33 > bytes[p])
    throw Error("ISO 폴더 정보가 손상되었습니다.");
  const at = (u32(bytes,p+2)+bytes[p+1])*sector, n = u32(bytes,p+10);
  if (at+n > size) throw Error("파일이 잘렸거나 ISO의 기록 범위가 잘못되었습니다.");
  return {at,n,dir:!!(bytes[p+25]&2)};
}
async function findFile(disc,folder,name) {
  if (!folder.dir || !folder.n || folder.n>4*1024*1024) throw Error("ISO 폴더 크기 또는 형식 오류입니다.");
  const data = await disc.read(folder.at,folder.at+folder.n);
  for (let p=0;p<data.length;) {
    const n=data[p];
    if (!n) { p += sector-p%sector; continue; }
    if (n<34 || p+n>data.length) break;
    const entry=decoder.decode(data.subarray(p+33,p+33+data[p+32])).split(";")[0];
    if (entry.toUpperCase()===name.toUpperCase()) return record(data,p,disc.size);
    p+=n;
  }
  throw Error(name === "SYSTEM.CNF" ? "SYSTEM.CNF가 없습니다. PS2 게임 DVD인지 확인하세요." : "디스크에서 부팅 파일을 찾지 못했습니다.");
}
export async function inspectBoot(disc,pvd) {
  const root=record(pvd,156,disc.size);
  const conf=await findFile(disc,root,"SYSTEM.CNF");
  const text=decoder.decode(await disc.read(conf.at,conf.at+Math.min(conf.n,16384)));
  const boot=/^\s*BOOT2\s*=\s*cdrom0?:[\\/]*([^;\r\n\0]+)/im.exec(text);
  if (!boot) throw Error("PS2용 BOOT2 경로를 찾지 못했습니다.");
  const path=boot[1].trim().split(/[\\/]+/);
  if (path.length>8 || path.some(x=>!x || x===".." || x===".")) throw Error("지원하지 않는 부팅 경로입니다.");
  let elf=root;
  for(const name of path) elf=await findFile(disc,elf,name);
  const h=await disc.read(elf.at,elf.at+Math.min(elf.n,52));
  if (elf.dir || h.length<52 || h.slice(0,6).join()!=="127,69,76,70,1,1" || h[18]!==8 || h[19]!==0)
    throw Error("PS2 실행 파일을 확인하지 못했습니다. 원본 디스크 상태를 확인하세요.");
  return path.at(-1);
}
