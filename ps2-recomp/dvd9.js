// Play! d44bfa18, Source/OpticalMedia.cpp, CheckDualLayerDvd.
// An ordinary search checks six bytes per sector, each via a pthread round trip.
// Prefer a second PVD confirmed on the user's disc, without changing disc addresses.
const SECTOR = 2048;
const DVD5 = 2295104;
const playHash = "c7cdaee26e8fd0a3aab50cfe27ac6ec5ca2bfba0cc5962958b07d739c1a73ab3";
function validPVD(data,off=0) {
  if (off+SECTOR>data.length || data[off]!==1 || data[off+1]!==67 || data[off+2]!==68 ||
      data[off+3]!==48 || data[off+4]!==48 || data[off+5]!==49 || data[off+6]!==1) return false;
  const v=new DataView(data.buffer,data.byteOffset+off,SECTOR);
  return v.getUint16(128,true)===SECTOR && v.getUint16(130,false)===SECTOR &&
    data[off+156]>=34 && !!(data[off+181]&2);
}

export async function layerHint(disc,pvd) {
  const count=Math.floor(disc.size/SECTOR);
  if (count<DVD5 || count>0xffffff || !validPVD(pvd)) return 0;
  const view=new DataView(pvd.buffer,pvd.byteOffset,pvd.byteLength);
  const first=view.getUint32(80,true);
  if (first!==view.getUint32(84,false)) return 0;
  const start=Math.floor(count*7/20);
  // Some images include the 16 reserved sectors in the first volume's length.
  for (const lba of new Set([first,first+16,Math.floor(count/2)+16])) {
    if (lba<start || lba>=count) continue;
    const data=await disc.read(lba*SECTOR,(lba+1)*SECTOR);
    if (validPVD(data)) return lba;
  }
  return 0;
}

// Specialize the search start and optional EE clock ratio in a temporary copy of the pinned upstream
// core. Keep Play!'s own signature check and second filesystem setup intact.
// No generated binary, game or disc-derived data is published or persisted.
export async function fastCore(url,lba,half=false) {
  if (!Number.isInteger(lba) || lba<0 || lba>0xffffff) return undefined;
  const r=await fetch(url);
  if (!r.ok) return undefined;
  const data=new Uint8Array(await r.arrayBuffer());
  const digest=await crypto.subtle.digest("SHA-256",data);
  const hex=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
  if (hex!==playHash) return undefined;
  if (half) {
    // CPS2VM::Reset sets EE numerator/denominator at offsets 312/316,
    // then calls ReloadFrameRateLimit, which recalculates IOP and audio timing.
    // Change only that initial 1:1 to 1:2. Never change the frame counter.
    const init=[0x42,0x81,0x80,0x80,0x80,0x10,0x37,3,0xb8,2,0x20,0,0x10,0xed,7];
    if (!init.every((b,i)=>data[0x4d809+i]===b)) return undefined;
    data[0x4d80e]=0x20;
  }
  if (!lba) return WebAssembly.validate(data) ? data : undefined;
  const off=0x1d7c3d;
  // local.get 5 / i32.const 7 / i32.mul / i32.const 20 / i32.div_u
  const expected=[0x20,5,0x41,7,0x6c,0x41,20,0x6e,0x22,3,0xad,0x42,11,0x86];
  if (!expected.every((v,i)=>v===data[off+i])) return undefined;
  // i32.const with a positive four-byte signed LEB128 immediate, then 3 nops.
  data.set([0x41,128|(lba&127),128|((lba>>>7)&127),128|((lba>>>14)&127),lba>>>21,1,1,1],off);
  return WebAssembly.validate(data) ? data : undefined;
}
