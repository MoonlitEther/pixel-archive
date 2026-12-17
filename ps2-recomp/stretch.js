// Stereo waveform similarity overlap-add at the Play! output rate (44.1 kHz).
// Use a single alignment for both channels. The input clock follows the VM,
// the output clock follows the audio device. Never alter the guest's timing.
const HOP=441, SEARCH=220, MASK=32767, TARGET=2700;
const limit=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));

class PlayStretch extends AudioWorkletProcessor {
  constructor(){
    super();
    this.left=new Float32Array(MASK+1);
    this.right=new Float32Array(MASK+1);
    this.fade=new Float32Array(HOP);
    for(let i=0;i<HOP;i++) this.fade[i]=.5-.5*Math.cos(Math.PI*i/(HOP-1));
    this.out=0; this.holes=0; this.starved=0; this.trimmed=0;
    this.nextReport=sampleRate;
    this.reset();
    this.port.onmessage=({data})=>{
      if(data.reset){ this.reset(); return; }
      const {l,r}=data;
      if(!l?.length||l.length!==r?.length||l.length>MASK)return;
      if(!this.written){this.lastTime=this.out;this.lastWrite=l.length}
      for(let i=0;i<l.length;i++){
        const pos=this.written++ & MASK;
        this.left[pos]=l[i]; this.right[pos]=r[i];
      }
      // Estimate supply across several packets, not from a single late callback.
      const elapsed=this.out-this.lastTime;
      if(elapsed>=8820){
        this.adjust((this.written-this.lastWrite)/elapsed);
        this.lastWrite=this.written; this.lastTime=this.out;
      }
      if(this.written-this.cursor>8500){
        this.cursor=this.written-TARGET;
        this.pos=HOP; this.prev=-1; this.trimmed++;
      }
    };
  }
  reset(){
    this.written=this.cursor=0; this.prev=-1; this.pos=HOP;
    this.active=false; this.begun=false; this.rate=1; this.calibrated=false;
  }
  adjust(v){
    v=limit(v,.19,1.04);
    this.rate=this.calibrated ? .65*this.rate+.35*v : v;
    this.calibrated=true;
  }
  // Choose a correlated overlap near the predicted position. A sparse
  // search and a three-sample refinement keep work off the main thread.
  match(at){
    if(this.prev<0)return at;
    const l=this.left,r=this.right,old=this.prev+HOP;
    const lo=Math.max(0,at-SEARCH),hi=Math.min(at+SEARCH,this.written-2*HOP);
    if(at===old)return at;
    let best=at,bestScore=-Infinity,energy=0;
    for(let i=0;i<HOP;i+=8){
      const a=(old+i)&MASK;
      energy+=l[a]*l[a]+r[a]*r[a];
    }
    if(energy<1e-8)return at;
    for(let pass=0;pass<2;pass++){
      const begin=pass?Math.max(lo,best-3):lo;
      const end=pass?Math.min(hi,best+3):hi;
      for(let j=begin;j<=end;j+=pass?1:4){
        let dot=0,norm=0;
        for(let i=0;i<HOP;i+=8){
          const a=(old+i)&MASK,b=(j+i)&MASK;
          dot+=l[a]*l[b]+r[a]*r[b];
          norm+=l[b]*l[b]+r[b]*r[b];
        }
        const score=dot/Math.sqrt(energy*norm+1e-16)-.00008*Math.abs(at-j);
        if(score>bestScore){best=j;bestScore=score}
      }
    }
    return best;
  }
  startHop(){
    const ahead=this.written-this.cursor;
    if(!this.active){
      if(ahead<TARGET)return false;
      if(!this.calibrated && this.out>this.lastTime)
        this.adjust((this.written-this.lastWrite)/(this.out-this.lastTime));
      this.active=this.begun=true;
    }
    if(ahead<2*HOP){
      this.active=false; this.prev=-1; this.holes++;
      return false;
    }
    const proposed=Math.floor(this.cursor);
    this.start=this.match(proposed);
    let pace=limit(this.rate+(ahead-TARGET)/5200,.18,1.18);
    if(this.rate>.96 && ahead>=1950 && ahead<=3450)pace=1;
    if(ahead<1800)pace=Math.min(pace,.36);
    if(ahead<1350)pace=Math.min(pace,.18);
    this.tail=ahead-pace*HOP<2*HOP;
    this.cursor+=pace*HOP;
    this.pos=0;
    return true;
  }
  process(inputs,outputs){
    const [a,b]=outputs[0];
    if(!b)return true;
    for(let i=0;i<a.length;i++){
      if(this.pos===HOP&&!this.startHop()){
        if(this.begun)this.starved+=a.length-i;
        break;
      }
      const n=this.pos++,u=(this.start+n)&MASK,v=(this.prev+HOP+n)&MASK;
      const w=this.fade[n],f=this.tail?1-w:1;
      a[i]=f*(w*this.left[u]+(this.prev<0?0:(1-w)*this.left[v]));
      b[i]=f*(w*this.right[u]+(this.prev<0?0:(1-w)*this.right[v]));
      if(this.pos===HOP)this.prev=this.tail?-1:this.start;
    }
    this.out+=a.length;
    if(this.out>=this.nextReport){
      this.nextReport+=sampleRate;
      this.port.postMessage({holes:this.holes,gapMs:Math.round(this.starved*1000/sampleRate),
        queueMs:Math.round((this.written-this.cursor)*1000/sampleRate),trimmed:this.trimmed});
    }
    return true;
  }
}
registerProcessor("pixel-stretch",PlayStretch);
