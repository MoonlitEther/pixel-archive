export function openCHD(file) {
  const worker = new Worker(new URL("./dvd-worker.js?v=7",import.meta.url));
  const pending = new Map();
  let seq = 0, failure;
  function close(reason = Error("디스크 선택이 변경됐습니다.")) {
    if (failure) return;
    failure = reason;
    worker.terminate();
    for (const job of pending.values()) { clearTimeout(job.timer); job.reject(reason); }
    pending.clear();
  }
  worker.onerror = () => close(Error("CHD 디코더를 시작할 수 없습니다. 새로고침 후 다시 시도하세요."));
  worker.onmessage = ({data:{id,error,value}}) => {
    const job = pending.get(id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(id);
    if (error) job.reject(Error(error));
    else job.resolve(value);
  };
  function request(payload) {
    return new Promise((resolve,reject) => {
      if (failure) return reject(failure);
      const id = ++seq;
      const timer = setTimeout(() => close(Error("CHD 읽기 시간 초과 · 파일을 다시 선택하세요.")),45000);
      pending.set(id,{resolve,reject,timer});
      worker.postMessage({id,...payload});
    });
  }
  const ready = request({input:file}).then(({size,rawSha1}) => ({
    size, rawSha1, compressed:true,
    readBuffer(start,end) { return request({at:start,length:end-start}); },
    async slice(start,end = size) {
      if (start < 0) start = size + start;
      return new Blob([await request({at:start,length:end-start})]);
    }
  })).catch(e => { close(e); throw e; });
  return {ready,close};
}
