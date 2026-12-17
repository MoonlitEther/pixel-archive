// Keep the original OpenAL source available for immediate A/B comparison.
// The worklet uses the same AudioContext and receives copies before scheduling.
export function setupSound(file) {
  const meta=file.metrics.audio={mode:"준비 중",frames:0,rate:0};
  const btn=document.getElementById("sound");
  let ctx, gain, stream, closed=false, mode="adapt", loading=false;
  let unlocking=false, lastTime=0;
  let measureAt=0, startFrames=0;
  const label=()=>{
    const ready=stream && mode==="adapt";
    meta.mode=mode==="mute"?"음소거":ready?"소리 보정":"원음";
    btn.textContent=ctx?.state==="suspended"&&mode!=="mute"?"소리 켜기":meta.mode;
    btn.setAttribute("aria-label",btn.textContent+" · 누르면 소리 모드 전환");
  };
  function route(){
    if(!ctx || closed)return;
    const use=stream && mode==="adapt";
    gain.gain.value=mode==="raw"||(!use&&mode==="adapt")?1:0;
    if(stream){
      stream.disconnect();
      stream.port.postMessage({reset:true});
      if(use)stream.connect(ctx.destination);
    }
    label();
  }
  async function load(){
    if(loading)return;
    loading=true;
    try{
      if(ctx.sampleRate!==44100 || !ctx.audioWorklet)throw Error();
      await ctx.audioWorklet.addModule(new URL("./stretch.js?v=8",import.meta.url));
      if(closed)return;
      stream=new AudioWorkletNode(ctx,"pixel-stretch",{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
      stream.port.onmessage=({data})=>Object.assign(meta,data);
      stream.onprocessorerror=()=>{
        stream?.disconnect();stream=null;
        if(mode!=="mute")mode="raw";
        route();
      };
    }catch{ if(mode!=="mute")mode="raw"; }
    route();
  }
  const unlock=()=>{
    if(ctx?.state==="suspended")ctx.resume().catch(()=>{});
  };
  addEventListener("pointerdown",event=>{
    unlocking=event.target===btn && ctx?.state==="suspended";
    unlock();
  },true);
  addEventListener("keydown",unlock,true);
  btn.onclick=()=>{
    if(unlocking||ctx?.state==="suspended"){unlocking=false;unlock();return}
    mode=mode==="adapt"?"raw":mode==="raw"?"mute":stream?"adapt":"raw";
    route();btn.blur();
  };
  function receive(al,buf){
    if(closed||!buf||buf.numberOfChannels!==2||buf.sampleRate!==44100)return;
    if(!ctx){
      ctx=al.audioCtx;gain=al.gain;
      ctx.addEventListener("statechange",label);
      btn.hidden=false;label();load();
    }
    const now=performance.now();
    if(document.hidden || !lastTime || now-lastTime>2000){
      measureAt=now;startFrames=meta.frames+buf.length;meta.rate=0;
      stream?.port.postMessage({reset:true});
    }
    lastTime=now;
    meta.frames+=buf.length;
    meta.packet=buf.length;
    if(now-measureAt>=900){
      meta.rate=Math.round((meta.frames-startFrames)*100000/44100/(now-measureAt));
      startFrames=meta.frames;measureAt=now;
    }
    if(!stream||mode!=="adapt"||ctx.state!=="running"||document.hidden)return;
    const l=buf.getChannelData(0).slice(),r=buf.getChannelData(1).slice();
    stream.port.postMessage({l,r},[l.buffer,r.buffer]);
  }
  function close(){
    closed=true;stream?.disconnect();stream?.port.close();
    ctx?.close().catch(()=>{});
  }
  return {receive,close};
}
