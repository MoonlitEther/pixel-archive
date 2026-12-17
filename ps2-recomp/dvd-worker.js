// Decode DVD CHDs in a dedicated worker. Only file slices reach the decoder.
let file, api, logical;
const reader = new FileReaderSync();
// A CHD page often spans many consecutive compressed hunks. Avoid one
// synchronous FileReader trip per hunk. Only the active disc owns this window.
let opened=false, startAt=0, windowBytes=new ArrayBuffer(0);
function read(offset, dst, length) {
  const start = Number(offset);
  if (!Number.isSafeInteger(start) || start < 0 || start + length > file.size) return 0;
  if (opened && length<=65536) {
    if (start<startAt || start+length>startAt+windowBytes.byteLength) {
      const end=Math.min(file.size,start+262144);
      const next=reader.readAsArrayBuffer(file.slice(start,end));
      if (next.byteLength!==end-start) return 0;
      startAt=start;
      windowBytes=next;
    }
    new Uint8Array(api.memory.buffer,dst,length).set(new Uint8Array(windowBytes,start-startAt,length));
    return 1;
  }
  const data = reader.readAsArrayBuffer(file.slice(start,start + length));
  if (data.byteLength !== length) return 0;
  new Uint8Array(api.memory.buffer,dst,length).set(new Uint8Array(data));
  return 1;
}
async function open(input) {
  file = input;
  const head = new DataView(reader.readAsArrayBuffer(file.slice(0,124)));
  if (head.byteLength !== 124 || head.getUint32(0) !== 0x4d436f6d || head.getUint32(4) !== 0x70724844)
    throw Error("CHD 헤더가 없습니다. 파일 형식과 손상 여부를 확인하세요.");
  if (head.getUint32(8) !== 124 || head.getUint32(12) !== 5 || head.getUint32(60) !== 2048)
    throw Error("DVD 방식의 CHD v5만 지원합니다. 원본 ISO로 chdman createdvd를 사용하세요.");
  const hunk = head.getUint32(56);
  logical = Number(head.getBigUint64(32));
  if (logical < 34816 || logical % 2048 || logical > 16 * 2**30 ||
      !hunk || hunk % 2048 || hunk > 524288 || Math.ceil(logical/hunk) > 5000000)
    throw Error("지원 범위를 벗어난 DVD 용량 또는 압축 블록 크기입니다.");
  if (new Uint8Array(head.buffer,104,20).some(x => x)) throw Error("부모 디스크가 필요한 차등 CHD는 지원하지 않습니다.");
  const response = await fetch("./dvd.wasm?v=1");
  if (!response.ok) throw Error("CHD 디코더를 불러오지 못했습니다.");
  const module = await WebAssembly.instantiate(await response.arrayBuffer(),{disc:{read}});
  api = module.instance.exports;
  api._initialize();
  const result = Number(api.openDVD(BigInt(file.size)));
  if (result !== logical) throw Error("DVD CHD를 열지 못했습니다. 파일 형식과 손상 여부를 확인하세요 ("+result+").");
  const rawSha1 = Array.from(new Uint8Array(head.buffer,64,20),x=>x.toString(16).padStart(2,"0")).join("");
  opened=true;
  return {size:logical,rawSha1:/^0+$/.test(rawSha1) ? null : rawSha1};
}
function decode(at,length) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length) || at < 0 ||
      length <= 0 || length > 8388608 || at + length > logical) throw Error("잘못된 CHD 범위입니다.");
  const out = new Uint8Array(length);
  for (let off = 0; off < length; off += 262144) {
    const n = Math.min(262144,length-off);
    const ptr = api.readDVD(BigInt(at+off),n);
    if (ptr <= 0) throw Error("CHD 읽기 오류 · 위치 "+(at+off)+" ("+ptr+")");
    out.set(new Uint8Array(api.memory.buffer,ptr,n),off);
  }
  return out.buffer;
}
self.onmessage = async ({data:{id,input,at,length}}) => {
  try {
    if (input) self.postMessage({id,value:await open(input)});
    else {
      const value = decode(at,length);
      self.postMessage({id,value},[value]);
    }
  } catch (e) { self.postMessage({id,error:e.message}); }
};
