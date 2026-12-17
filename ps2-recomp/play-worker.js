// Same service worker scope as quick.html, so the pthread gets COEP on first visit.
import "../ps2/emulator/Play.js?v=0.77-13-gd44bfa18&jit=8";

// d44bfa18 invokes a read and polls its completion on the same pthread.
// The parent is the sole page writer. A changed tag invalidates a read
// before Play! can consume it. The normal reader then fills the same range.
self.addEventListener("message",({data})=>{
  if(data?.cmd!=="load" || !data.readCache)return;
  const {tag,pages}=data.readCache, block=131072;
  let done=false;
  self.readPlayPage=(call,args,memory)=>{
    if(call===213615 && done){done=false;return 1}
    if(call!==213469)return;
    done=false;
    const dst=args[0]>>>0, at=(args[1]>>>0)+(args[2]>>>0)*4294967296, n=args[3]>>>0;
    if(!Number.isSafeInteger(at)||n<=6||n>block||at%block+n>block||dst+n>memory.buffer.byteLength)return;
    const index=Math.floor(at/block), slot=index&1;
    if(Atomics.load(tag,slot+1)!==index+1)return;
    const from=slot*block+at%block;
    new Uint8Array(memory.buffer,dst,n).set(pages.subarray(from,from+n));
    if(Atomics.load(tag,slot+1)!==index+1)return;
    Atomics.add(tag,0,1);
    done=true;
    return 0;
  };
},{once:true});
