/* PIXEL ARCHIVE v1.35 — pa-stream: the rom is read from the disk where the browser
   already keeps it, and only the bytes the core asks for pass through the page.
   ---------------------------------------------------------------------------
   Why this exists
   EmulatorJS hands a game archive to a worker to unzip it, so the whole file is
   first pulled into an ArrayBuffer, then structured-cloned into that worker, then
   every entry is posted back. On a 470MB DOS pack that is the file held three
   times at once (measured: ~950MB above an idle page) and past a few hundred
   megabytes the browser refuses the clone outright ("Data cannot be cloned, out
   of memory"). v1.29–v1.34 unpacked the big archives in the page instead; the
   archive itself was still fully read into memory.

   This module never makes that array. It reads the archive in 4MB slices
   (blob.slice → the bytes stay on disk, never in the JS heap), inflates each
   entry as a stream (DecompressionStream) and writes it into the core's
   filesystem in 4MB pieces, so the page's peak is a handful of megabytes no
   matter how big the disc is. The only full-size copy left is the one the core
   itself needs to run the game.

   v1.38: large DOS, PSP and Saturn discs use a local Blob adapter with
   a shared 8 MiB read cache when synchronous local ranges pass a byte probe.
   The browser controls storage for an inflated Blob. Normal files use MEMFS.

   OPFS (Origin Private File System) is used as the staging store for big picks:
   the picked file is written to the browser's own disk storage in 4MB chunks
   (a worker with a SyncAccessHandle, so nothing is buffered in the page), and the
   rest of the pipeline reads from there. Previous staged packs are deleted before
   a new one is written, and one session never leaves more than one pack behind.

   Public:  PA_STREAM.mount(ejs, blob, opts) -> Promise<fileName>
            PA_STREAM.purge()                -> Promise
            PA_STREAM.stats()                -> last run's counters
*/
(function () {
  'use strict';

  var VERSION = '140';
  var SLICE = 4 * 1024 * 1024;        /* how much is read from disk at a time */
  var WRITE = 4 * 1024 * 1024;        /* how much is handed to the core FS at a time */
  var STAGE_MIN = 32 * 1024 * 1024;   /* picks this big are staged in OPFS first */
  var STAGE_DIR = 'pa-stage';
  var HAS_DECOMP = (typeof DecompressionStream === 'function');
  var HAS_OPFS = !!(navigator.storage && navigator.storage.getDirectory);

  var SID = (function () {
    try {
      var s = sessionStorage.getItem('pa-stage-sid');
      if (!s) { s = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); sessionStorage.setItem('pa-stage-sid', s); }
      return s;
    } catch (e) { return 's' + Math.random().toString(36).slice(2, 8); }
  })();
  var last = { bytes: 0, ms: 0, staged: false, entries: 0, ms: 0 };
  var worker = null, workerSeq = 0, workerWait = {};

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function ext(n) { var m = /\.([a-z0-9]{1,5})$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; }
  function base(n) { return String(n || 'game').replace(/\.[a-z0-9]{1,5}$/i, '') || 'game'; }
  function latin1(u8) { var s = '', i; for (i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return s; }
  function u32(dv, p) { return dv.getUint32(p, true) >>> 0; }

  /* ---------------------------------------------------------------- sources */
  /* A source is anything that can hand back a byte range as a stream/Uint8Array:
     the picked File itself (no copy — the browser reads it off disk) or the copy
     staged in OPFS. */
  function wrapBlob(blob) {
    return {
      blob: blob, size: blob.size,
      durable: false,
      name: blob.name || 'game',
      read: function (off, len) {
        var end = Math.min(off + len, blob.size);
        if (end <= off) return Promise.resolve(new Uint8Array(0));
        return blob.slice(off, end).arrayBuffer().then(function (b) { return new Uint8Array(b); });
      },
      stream: function (off, len) {
        var end = Math.min(off + len, blob.size);
        if (blob.stream) return blob.slice(off, end).stream();
        return new ReadableStream({
          start: function (c) {
            blob.slice(off, end).arrayBuffer().then(function (b) { c.enqueue(new Uint8Array(b)); c.close(); },
              function (e) { c.error(e); });
          }
        });
      },
      close: function () {}
    };
  }

  function workerOnce() {
    if (worker) return worker;
    var src = 'self.onmessage=async function(e){var d=e.data;var w=self;try{'
      + 'var root=await navigator.storage.getDirectory();'
      + 'var dir=await root.getDirectoryHandle(d.dir,{create:true});'
      + 'if(d.cmd==="open"){var fh=await dir.getFileHandle(d.name,{create:true});'
      + 'var ah=await fh.createSyncAccessHandle();ah.truncate(0);w.ah=ah;w.pos=0;w.postMessage({id:d.id,ok:true});}'
      + 'else if(d.cmd==="write"){w.ah.write(new Uint8Array(d.buf),{at:w.pos});w.pos+=d.buf.byteLength;w.postMessage({id:d.id,ok:true});}'
      + 'else if(d.cmd==="close"){w.ah.flush();w.ah.close();w.postMessage({id:d.id,ok:true});}'
      + 'else if(d.cmd==="list"){var out=[];for await (var h of dir.values()){out.push(h.name);}w.postMessage({id:d.id,ok:true,names:out});}'
      + 'else if(d.cmd==="del"){try{await dir.removeEntry(d.name);}catch(x){}w.postMessage({id:d.id,ok:true});}'
      + '}catch(err){w.postMessage({id:d.id,ok:false,err:String(err&&err.message||err)});}};';
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = function (e) {
      var d = e.data || {}, w = workerWait[d.id];
      if (!w) return;
      delete workerWait[d.id];
      if (d.ok) w.res(d); else w.rej(new Error(d.err || 'OPFS 오류'));
    };
    return worker;
  }
  function call(msg, transfer) {
    var w = workerOnce(), id = ++workerSeq;
    return new Promise(function (res, rej) {
      workerWait[id] = { res: res, rej: rej };
      msg.id = id; msg.dir = STAGE_DIR;
      try { w.postMessage(msg, transfer || []); } catch (e) { delete workerWait[id]; rej(e); }
    });
  }

  function opfsDir() { return navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle(STAGE_DIR, { create: true }); }); }

  /* delete every staged pack that this page session did not write */
  function purge() {
    if (!HAS_OPFS) return Promise.resolve();
    return opfsDir().then(function (dir) {
      return dir.keys ? new Promise(function (res) {
        var it = dir.keys(), step = function () {
          it.next().then(function (r) {
            if (r.done) return res();
            var n = r.value;
            if (n.indexOf(SID) !== 0) { dir.removeEntry(n).catch(function () {}).then(step); } else step();
          }, function () { res(); });
        };
        step();
      }) : Promise.resolve();
    }).catch(function () {});
  }

  /* this session's own previous pack: one game at a time, never two copies */
  function purgeOwn() {
    if (!HAS_OPFS) return Promise.resolve();
    return opfsDir().then(function (dir) {
      if (!dir.keys) return;
      return new Promise(function (res) {
        var it = dir.keys(), step = function () {
          it.next().then(function (r) {
            if (r.done) return res();
            var n = r.value;
            if (n.indexOf(SID) === 0) { dir.removeEntry(n).catch(function () {}).then(step); } else step();
          }, function () { res(); });
        };
        step();
      });
    }).catch(function () {});
  }

  function roomFor(size) {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(true);
    return navigator.storage.estimate().then(function (e) {
      var free = (e.quota || 0) - (e.usage || 0);
      return free > size * 1.4;
    }).catch(function () { return true; });
  }

  /* write the picked file to the browser's own storage, 4MB at a time */
  function stageBlob(blob, name, onBytes) {
    var id = SID + '-' + Date.now().toString(36) + '-' + String(name).replace(/[^\w.\-]+/g, '_').slice(-40);
    var t0 = now(), sent = 0;
    return call({ cmd: 'open', name: id }).then(function () {
      return new Promise(function (resolve, reject) {
      (function next(off) {
        if (off >= blob.size) return resolve();
        blob.slice(off, Math.min(off + SLICE, blob.size)).arrayBuffer().then(function (buf) {
          return call({ cmd: 'write', buf: buf }, [buf]).then(function () {
            sent += Math.min(SLICE, blob.size - off);
            if (onBytes) onBytes(sent, blob.size);
            next(off + SLICE);
          });
        }).catch(reject);
      })(0);
      });
    }).then(function () {
      return call({ cmd: 'close' });
    }).then(function () {
      return opfsDir().then(function (dir) { return dir.getFileHandle(id); });
    }).then(function (fh) { return fh.getFile(); }).then(function (file) {
      last.staged = true;
      last.ms = Math.round(now() - t0);
      return {
        blob: file, size: file.size,
        durable: true,
        name: name,
        id: id,
        read: function (off, len) {
          var end = Math.min(off + len, file.size);
          if (end <= off) return Promise.resolve(new Uint8Array(0));
          return file.slice(off, end).arrayBuffer().then(function (b) { return new Uint8Array(b); });
        },
        stream: function (off, len) {
          var end = Math.min(off + len, file.size);
          if (file.stream) return file.slice(off, end).stream();
          return wrapBlob(file).stream(off, len);
        },
        close: function () { call({ cmd: 'del', name: id }).catch(function () {}); }
      };
    });
  }

  function stageOpen(name) { return call({ cmd: 'open', name: name }); }

  /* --------------------------------------------------------------- zip index */
  function zipIndex(src) {
    var tail = Math.min(src.size, 66560);
    return src.read(src.size - tail, tail).then(function (t) {
      var dv = new DataView(t.buffer, t.byteOffset, t.byteLength), eocd = -1, i;
      for (i = t.length - 22; i >= 0 && i >= t.length - 66560; i--) {
        if (dv.getUint32(i, true) === 0x06054b50 && i+22+dv.getUint16(i+20,true)===t.length) { eocd = i; break; }
      }
      if (eocd < 0) return { fail: 'zip 아님' };
      var count = dv.getUint16(eocd + 10, true), cdSize = u32(dv, eocd + 12), cdOff = u32(dv, eocd + 16);
      if (count === 0xffff || cdOff === 0xffffffff) return { fail: 'zip64' };
      if (!count) return { fail: '빈 zip' };
      if (cdSize>67108864 || cdOff+cdSize>src.size) throw Error('ZIP 목록 크기 오류');
      return src.read(cdOff, cdSize).then(function (cd) {
        var d = new DataView(cd.buffer, cd.byteOffset, cd.byteLength), p = 0, list = [];
        while (p + 46 <= cd.length) {
          if (d.getUint32(p, true) !== 0x02014b50) break;
          var flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true);
          var crc = d.getUint32(p + 16, true), csize = u32(d, p + 20), usize = u32(d, p + 24);
          var nl = d.getUint16(p + 28, true), el = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true);
          var lho = u32(d, p + 42, true);
          var nb = cd.subarray(p + 46, p + 46 + nl);
          var name = '';
          try {
            name = new TextDecoder('utf-8', { fatal: !!(flags & 0x0800) || false }).decode(nb);
          } catch (e) { name = latin1(nb); }
          if (!(flags & 0x0800)) {
            /* names that are not valid utf-8 are cp949 on Korean packs: try it */
            try {
              var u = new TextDecoder('utf-8', { fatal: true }).decode(nb);
              name = u;
            } catch (e2) {
              try { name = new TextDecoder('euc-kr').decode(nb); } catch (e3) { name = latin1(nb); }
            }
          }
          if (flags & 1) throw Error('암호화된 ZIP을 먼저 풀어 주세요.');
          name=name.replace(/\\/g,'/');
          if (/(^|\/)\.\.(\/|$)|\x00/.test(name)) throw Error('잘못된 ZIP 경로');
          if (method !== 0 && method !== 8) return { fail: '압축방식 ' + method };
          if (csize === 0xffffffff || usize === 0xffffffff) return { fail: 'zip64' };
          list.push({ name: name, method: method, crc: crc, csize: csize, usize: usize, lho: lho });
          p += 46 + nl + el + cl;
        }
        if (list.length!==count || p>cd.length) throw Error('ZIP 목록이 잘렸습니다.');
        return { entries: list };
      });
    });
  }

  /* the local header says where an entry's data really starts */
  function dataStart(src, e) {
    if (e.data || e.dataOff!=null) return Promise.resolve(e);
    return src.read(e.lho, 30).then(function (h) {
      if (h.length < 30 || !(h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04)) throw new Error('지역 헤더 오류');
      var nlen = h[26] | (h[27] << 8), xlen = h[28] | (h[29] << 8);
      e.dataOff = e.lho + 30 + nlen + xlen;
      if (e.dataOff+e.csize>src.size || (e.method===0 && e.csize!==e.usize)) throw Error('ZIP 파일 크기 오류');
      return e;
    });
  }

  function entryStream(src, e) {
    var raw = e.packed ? new ReadableStream({start:function(c){c.enqueue(e.packed);c.close();}}) :
      src.stream(e.dataOff, e.csize);
    if (e.method === 0) return raw;
    return raw.pipeThrough(new DecompressionStream('deflate-raw'));
  }

  /* ------------------------------------------------------------------- FS io */
  function mkdirp(FS, path) {
    var parts = String(path).split('/'), cur = '', i;
    for (i = 0; i < parts.length - 1; i++) {
      if (!parts[i]) continue;
      cur += '/' + parts[i];
      try { if (!FS.analyzePath(cur).exists) FS.mkdir(cur); } catch (e) {}
    }
  }

  // The core calls read() synchronously. Read local Blob ranges only, and
  // enable this adapter only after a byte-for-byte browser capability check.
  // The DOS planner has already checked the local headers. Let the first
  // compressed disc inflate concurrently with loading the emulator core.
  // DOS only. Fill the final MEMFS backing store directly from the ZIP
  // stream. No second image, grow/copy loop, or synchronous XHR per sector.
  async function nativeImage(src,e,progress) {
    var bytes;
    try { bytes=new Uint8Array(e.usize); }
    catch (_) { return imageBlob(src,e,progress); }
    var input=entryStream(src,e).getReader(), used=0, start=now();
    try {
      for (;;) {
        var chunk=await input.read();
        if (chunk.done) break;
        if (used+chunk.value.length>bytes.length) throw Error('디스크 압축 해제 크기 초과');
        bytes.set(chunk.value,used);
        used+=chunk.value.length;
        if (now()-start>24) {
          progress(used);
          await new Promise(function(r){setTimeout(r,0);});
          start=now();
        }
      }
      if (used!==bytes.length) throw Error('디스크 압축 해제 크기 불일치');
      return bytes;
    } catch (err) {
      input.cancel().catch(function(){});
      throw err;
    }
  }

  function prepareDisc(blob,items,economy) {
    if (typeof TransformStream!=='function' || /[?&]pa=mem\b/.test(location.search)) return;
    var ram=navigator.deviceMemory || 2;
    var budget=(ram>=8?832:ram>=4?320:96)*1048576;
    var total=items.reduce(function(n,e){return n+(e.usize||e.data?.byteLength||0);},0);
    var native=!economy && total<=budget && !/[?&]disc=paged\b/.test(location.search);
    if (!native && !canPage()) return;
    var first;
    items.forEach(function(e){
      if (e.data || e.usize<DISK_MIN || e.usize>0x7fffffff ||
          !/\.(iso|bin|mdf|img|chd)$/i.test(e.name)) return;
      e.nativeDisc=native;
      if (!first && (native || e.method===8)) first=e;
    });
    if (!first) return;
    first.pending=(native?nativeImage:imageBlob)(wrapBlob(blob),first,function(n){
      if(first.report)first.report(n);
    }).catch(function(error){return {error:error};});
  }

  function mountNative(FS,path,bytes) {
    mkdirp(FS,path);
    var f=FS.open(path,'w');
    try {
      if (f.node && typeof f.node.usedBytes==='number' && 'contents' in f.node) {
        f.node.contents=bytes;
        f.node.usedBytes=bytes.length;
      } else if (FS.write(f,bytes,0,bytes.length,0)!==bytes.length) {
        throw Error('디스크 메모리 쓰기 실패');
      }
    } finally { FS.close(f); }
    return bytes.length;
  }

  var PAGE = 128 * 1024, DISK_MIN = 24 * 1048576, checked;
  function localRange(blob, start, length) {
    var url = URL.createObjectURL(blob.slice(start,start+length));
    try {
      var req = new XMLHttpRequest();
      req.open('GET',url,false);
      req.overrideMimeType('text/plain; charset=x-user-defined');
      req.send(null);
      var raw = req.responseText;
      if (req.status !== 200 || raw.length !== length) throw Error('디스크 부분 읽기 실패');
      var bytes = new Uint8Array(length);
      for (var i=0; i<length; i++) bytes[i]=raw.charCodeAt(i) & 255;
      return bytes;
    } finally { URL.revokeObjectURL(url); }
  }
  function canPage() {
    if (checked !== undefined) return checked;
    checked=false;
    try {
      var probe = Uint8Array.from({length:256},function(_,i){return i;});
      var got = localRange(new Blob([probe]),0,256);
      checked = got.every(function(v,i){return v===i;});
    } catch (_) {}
    return checked;
  }
  function discReader(FS, ejs, stats) {
    var cache = new Map(), serial = 0, core='';
    try { core=String(ejs.getCore()).toLowerCase(); } catch (_) {}
    function eligible(path,size) {
      if (size < DISK_MIN || size > 0x7fffffff || /[?&]pa=mem\b/.test(location.search)) return false;
      if (!/^(dosbox_pure|ppsspp|yabause|mednafen_saturn|saturn)$/.test(core)) return false;
      return /\.(iso|cso|chd|bin|img|mdf|pbp)$/i.test(path) && canPage();
    }
    function attach(path,blob) {
      // Reject unsupported Blob types before changing the filesystem.
      try { localRange(blob,0,16); localRange(blob,blob.size-16,16); }
      catch (_) { return false; }
      mkdirp(FS,path);
      var st = FS.open(path,'w'), node=st.node;
      FS.close(st);
      if (!node || !node.stream_ops || typeof node.usedBytes !== 'number' || !node.node_ops) return false;
      var id=++serial, dirty=new Map(), original=blob.size;
      function page(k) {
        var tag=id+':'+k;
        if (dirty.has(k)) return dirty.get(k);
        var bytes=cache.get(tag);
        if (bytes) cache.delete(tag);
        else {
          var n=Math.min(PAGE,original-k*PAGE);
          bytes=n>0 ? localRange(blob,k*PAGE,n) : new Uint8Array(PAGE);
          stats.fetches++; stats.fetched+=Math.max(0,n);
          if (cache.size>=64) cache.delete(cache.keys().next().value);
        }
        cache.set(tag,bytes);
        stats.cachePages=cache.size;
        return bytes;
      }
      function transfer(buf,off,len,pos,write) {
        var end=write ? pos+len : Math.min(node.usedBytes,pos+len), start=pos;
        while (pos<end) {
          var k=Math.floor(pos/PAGE), at=pos%PAGE, n=Math.min(end-pos,PAGE-at);
          var a=page(k);
          if (write && !dirty.has(k)) {
            var copy=new Uint8Array(PAGE); copy.set(a); a=copy;
            dirty.set(k,a); cache.delete(id+':'+k);
          }
          if (write) a.set(buf.subarray(off,off+n),at);
          else {
            var part=a.subarray(at,at+n);
            buf.set(part,off);
            if (part.length<n) buf.fill(0,off+part.length,off+n);
          }
          pos+=n; off+=n;
        }
        if (write) node.usedBytes=Math.max(node.usedBytes,pos);
        return pos-start;
      }
      var ops=node.stream_ops, attrs=node.node_ops;
      node.usedBytes=original;
      node.stream_ops=Object.assign({},ops,{
        read:function(s,b,o,n,p){return transfer(b,o,n,p,false);},
        write:function(s,b,o,n,p){return transfer(b,o,n,p,true);},
        allocate:function(s,o,n){node.usedBytes=Math.max(node.usedBytes,o+n);}
      });
      // A truncation must not expose discarded bytes after a later extension.
      node.node_ops=Object.assign({},attrs,{setattr:function(nd,attr){
        if (attr.size!==undefined) {
          var size=attr.size;
          if (size<nd.usedBytes) {
            original=Math.min(original,size);
            dirty.forEach(function(a,k){
              if(k*PAGE>=size)dirty.delete(k);
              else if((k+1)*PAGE>size)a.fill(0,size%PAGE);
            });
            cache.clear();
          }
          nd.usedBytes=size;
          attr=Object.assign({},attr); delete attr.size;
        }
        return attrs.setattr(nd,attr);
      }});
      stats.discBytes+=original;
      return true;
    }
    return {eligible:eligible,attach:attach};
  }

  // Deflated images cannot seek until inflated. Spool to a browser-managed
  // Blob, count actual output and stop if the advertised length is exceeded.
  function imageBlob(src,e,progress) {
    if (e.method===0) return Promise.resolve(src.blob.slice(e.dataOff,e.dataOff+e.csize));
    var written=0;
    var checkedStream=entryStream(src,e).pipeThrough(new TransformStream({
      transform:function(chunk,controller){
        written+=chunk.byteLength;
        if (written>e.usize) throw Error('디스크 압축 해제 크기 초과');
        progress(written);
        controller.enqueue(chunk);
      },
      flush:function(){ if (written!==e.usize) throw Error('디스크 압축 해제 크기 불일치'); }
    }));
    return new Response(checkedStream).blob();
  }

  function writeStream(FS, path, stream, onBytes, buf, limit) {
    mkdirp(FS, path);
    var st = null;
    try { st = FS.open(path, 'w'); } catch (e) { return Promise.reject(e); }
    var reader = stream.getReader ? stream.getReader() : null;
    var fill = 0, pos = 0;
    var lastYield = now();   /* v1.36b — yield by time, not once per chunk */
    if (!reader) { try { FS.close(st); } catch (x) {} return Promise.reject(new Error('스트림 없음')); }
    function flush() {
      if (!fill) return;
      try { FS.write(st, buf, 0, fill, pos); } catch (e) { throw e; }
      pos += fill; fill = 0;
      if (onBytes) onBytes(pos);
    }
    return new Promise(function (resolve, reject) {
      (function pump() {
        reader.read().then(function (r) {
          if (r.done) {
            try { flush(); FS.close(st); } catch (e) { return reject(e); }
            return resolve(pos);
          }
          var v = r.value, off = 0;
          try {
            if (pos+fill+v.length>limit) throw Error("ZIP 압축 해제 크기 초과");
            while (off < v.length) {
              var n = Math.min(WRITE - fill, v.length - off);
              buf.set(v.subarray(off, off + n), fill);
              fill += n; off += n;
              if (fill === WRITE) flush();
            }
          } catch (e) { try { FS.close(st); } catch (x) {} return reject(e); }
          /* v1.36b — a setTimeout(0) per 16~64KB chunk was clamped to >=4ms and
             added tens of seconds on a 500MB pack. Give the thread back only
             after 30ms of work so the progress line still paints. */
          var t = now();
          if (t - lastYield >= 30) { lastYield = t; setTimeout(pump, 0); }
          else pump();
        }, function (e) { try { FS.close(st); } catch (x) {} reject(e); });
      })();
    });
  }

  function writeBytes(FS, path, bytes) {
    mkdirp(FS, path);
    try { FS.writeFile(path, bytes); } catch (e) { throw e; }
  }

  /* copy one source range into a file in the core FS, 4MB at a time */
  function copyTo(FS, path, src, from, len, onBytes) {
    mkdirp(FS, path);
    var st = null;
    try { st = FS.open(path, 'w'); } catch (e) { return Promise.reject(e); }
    var off = 0, lastYield = now();
    return new Promise(function (resolve, reject) {
      (function step() {
        if (off >= len) { try { FS.close(st); } catch (e) {} return resolve(off); }
        var n = Math.min(SLICE, len - off);
        src.read(from + off, n).then(function (b) {
          try { FS.write(st, b, 0, b.length, off); } catch (e) { try { FS.close(st); } catch (x) {} return reject(e); }
          off += b.length;
          if (onBytes) onBytes(off);
          var t = now();
          if (t - lastYield >= 30) { lastYield = t; setTimeout(step, 0); }
          else step();
        }).catch(function (e) { try { FS.close(st); } catch (x) {} reject(e); });
      })();
    });
  }

  /* ------------------------------------------------------------- which file */
  /* the same pick EmulatorJS makes once it has unpacked the archive */
  function pickFile(ejs, names) {
    var exts = ejs.extensions || [];
    function sup(e) { return exts.indexOf(e) >= 0; }
    var iso = null, supported = null, cue = null, sel = null;
    /* v1.37c — DOSBox Pure is handed its own configuration, never the disc.
       A DOS pack that carries a CD (DOSBOX.CONF + GAME.ISO / tracks .cue) has
       `iso` among the core's extensions, so the old order below answered with
       the .iso: dosbox_pure then booted the disc on its own and the game's
       start-up file was never run (the red "press a key" screen or its own
       Z:\\> shell). The launcher the archive ships is the only thing that knows
       how to mount and start the pack, so with a DOS core it wins outright. */
    var core = '';
    try { core = String(ejs.getCore() || '').toLowerCase(); } catch (e) { core = ''; }
    if (core.indexOf('dosbox') === 0) {
      var conf = null, bat = null, confN = 0, batN = 0;
      names.forEach(function (n) {
        var p = String(n || '').replace(/\\/g, '/').replace(/^\/+/, '');
        var b = p.split('/').pop();
        if (/^dosbox\.conf$/i.test(b)) { confN++; if (p.indexOf('/') < 0 && conf === null) conf = n; }
        else if (/^dosbox\.bat$/i.test(b)) { batN++; if (p.indexOf('/') < 0 && bat === null) bat = n; }
      });
      /* root first; a pack with exactly one deeper launcher still gets it */
      if (conf) return conf;
      if (bat) return bat;
      if (confN === 1) {
        for (var ci = 0; ci < names.length; ci++) {
          if (/^dosbox\.conf$/i.test(String(names[ci]).replace(/\\/g, '/').split('/').pop())) return names[ci];
        }
      }
      if (batN === 1) {
        for (var bi = 0; bi < names.length; bi++) {
          if (/^dosbox\.bat$/i.test(String(names[bi]).replace(/\\/g, '/').split('/').pop())) return names[bi];
        }
      }
    }
    names.forEach(function (n) {
      var e = ext(n);
      if (supported === null && sup(e)) supported = n;
      if (iso === null && ['iso', 'cso', 'chd', 'elf'].indexOf(e) >= 0) iso = n;
      if (['cue', 'ccd', 'toc', 'm3u'].indexOf(e) >= 0) {
        if (ejs.getCore() === 'psx') {
          if (sel !== 'm3u') { if (cue === null || e === 'm3u') { cue = n; sel = e; } }
        } else if (['cue', 'ccd'].indexOf(sel) < 0) {
          if (cue === null || ['cue', 'ccd'].indexOf(e) >= 0) { cue = n; sel = e; }
        }
      }
    });
    var out = supported !== null ? supported : names[0];
    if ((core === 'yabause' || core === 'mednafen_saturn' || core === 'saturn') && cue && sel==='cue') out=cue;
    else if (iso !== null && (sup('iso') || sup('cso') || sup('chd') || sup('elf'))) out = iso;
    else if (sup('cue') || sup('ccd') || sup('toc') || sup('m3u')) {
      if (cue !== null) out = cue;
      else {
        var noCue = ejs.config.disableCue;
        if (noCue === undefined) noCue = ['pcsx_rearmed', 'genesis_plus_gx', 'picodrive', 'mednafen_pce', 'smsplus',
          'vice_x64', 'vice_x64sc', 'vice_x128', 'vice_xvic', 'vice_xplus4', 'vice_xpet', 'puae'].indexOf(ejs.getCore()) >= 0;
        if (!noCue) {
          try { out = ejs.gameManager.createCueFile(names); } catch (e) { out = cue || out; }
        }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ public */
  function looksZip(src, name) {
    var e = ext(name);
    if (e === 'zip' || e === 'dosz') return Promise.resolve(true);
    if (['7z', 'rar', 'gz', 'tgz', 'chd', 'iso', 'bin', 'cue', 'cso', 'pbp', 'img', 'mds', 'ccd', 'nes', 'sfc', 'smc', 'gba', 'md', 'gen', 'pce', 'ws', 'wsc', 'ngp', 'ngc', 'gb', 'gbc', 'z64', 'n64', 'v64', 'sms', 'gg', 'rom', 'dsk', 'cas', 'm3u'].indexOf(e) >= 0) return Promise.resolve(false);
    return src.read(0, 4).then(function (b) {
      return !!(b.length === 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04);
    }).catch(function () { return false; });
  }

  /* v1.35 — a File the user picked is already held on disk by the browser (a
     slice reads those bytes without them entering the JS heap), so copying it to
     OPFS first would only add seconds: measured 3.3s for a 470MB pack, with the
     same peak memory. OPFS is used when the huge blob is one this page built in
     memory instead, and `?pa=stage` forces it for a comparison run. */
  var FORCE_STAGE = /[?&]pa=stage\b/.test(location.search);
  function prepare(blob, opts) {
    var durable = FORCE_STAGE || !(typeof File === 'function' && blob instanceof File);
    var want = (blob.size >= STAGE_MIN) && HAS_OPFS && durable && opts.stage !== false;
    if (!want) return Promise.resolve(wrapBlob(blob));
    return roomFor(blob.size).then(function (ok) {
      if (!ok) return wrapBlob(blob);
      return purge()
        .then(function () { return purgeOwn(); })
        .then(function () {
          return stageBlob(blob, opts.name || blob.name || 'game', opts.onBytes);
        })
        .catch(function () { return wrapBlob(blob); });
    });
  }

  /**
   * Write the whole game into the emulator's filesystem without ever holding it
   * in memory, then hand EmulatorJS the file name to boot.
   * opts: { name, onStage(text), onProgress(written,total,note) }
   */
  function mount(ejs, blob, opts) {
    opts = opts || {};
    if (!ejs || !blob) return Promise.reject(new Error('롬 데이터 없음'));
    var FS = ejs.gameManager && ejs.gameManager.FS;
    if (!FS) return Promise.reject(new Error('코어 파일시스템 없음'));
    if (!HAS_DECOMP) return Promise.reject(new Error('이 브라우저에는 DecompressionStream 이 없습니다'));
    if (blob.size > 0x7fffffff) return Promise.reject(new Error('2GB 넘는 파일은 지원하지 않습니다'));

    // EmulatorJS 4.2.3 populates the disc picker BEFORE setupSettingsMenu.
    // With >1 image it re-selects the already mounted disc, tries to write
    // allSettings.disk while allSettings is undefined and aborts startGame.
    // Ignore just this initial echo. Keep later user disc changes intact.
    if (!ejs.allSettings && typeof ejs.menuOptionChanged==='function' && !ejs.paDiskGuard) {
      var changed=ejs.menuOptionChanged;
      ejs.paDiskGuard=true;
      ejs.menuOptionChanged=function(key,value){
        if (key==='disk' && !this.allSettings) return;
        return changed.apply(this,arguments);
      };
    }

    var stats=last={bytes:0,ms:0,staged:false,entries:0,discBytes:0,ramBytes:0,fetches:0,fetched:0,cachePages:0};
    var reader=discReader(FS,ejs,stats);
    var name = opts.name || blob.name || 'game';
    var t0 = now(), wrote = 0, total = 0, lastYield = now(), lastUi = 0;
    var note = function (t) { if (opts.onStage) try { opts.onStage(t); } catch (e) {} };
    var prog = function (n) {
      if (opts.onProgress) try { opts.onProgress(n, total || blob.size, name); } catch (e) {}
    };

    var planned=opts.items;
    var source=planned ? Promise.resolve(wrapBlob(blob)) : prepare(blob, { name: name, onBytes: function (n) {
        if (opts.onStage) try { opts.onStage('브라우저 저장소에 옮기는 중… ' + Math.min(99, Math.round(100 * n / (blob.size || 1))) + '%'); } catch (e) {}
      } });
    return source.then(function (src) {
        return looksZip(src, name).then(function (isZip) {
          var arcade = (function () { try { var g = ejs.getCore(true); return g === 'arcade' || g === 'mame'; } catch (e) { return false; } })();
          if (!isZip || arcade) {
            /* a single image (or the romset zip an arcade core opens itself) */
            var fn = '';
            try { fn = ejs.getBaseFileName(true) || name; } catch (e) { fn = name; }
            if (!/\.[a-z0-9]{1,5}$/i.test(fn)) fn = name;
            total = src.size;
            lastUi = 0;
            note('롬을 코어에 넣는 중… 0%');
            if (reader.eligible(fn,src.size) && reader.attach('/'+fn,src.blob)) {
              wrote=total; prog(total); return fn;
            }
            return copyTo(FS, '/' + fn, src, 0, src.size, function (n) {
              prog(n);
              if (opts.onStage) {
                var tn = now();
                if (tn - lastUi >= 120) {
                  lastUi = tn;
                  note('롬을 코어에 넣는 중… ' + Math.min(99, Math.round(100 * n / src.size)) + ' %');
                }
              }
            }).then(function () { return fn; });
          }
          var index=planned ? Promise.resolve({entries:planned}) : zipIndex(src);
          return index.then(function (idx) {
            if (!idx || idx.fail) return { fallback: idx && idx.fail };
            var jobs = idx.entries.filter(function (e) {
              if (!e.name || /\/$/.test(e.name)) return false;
              if (/^__MACOSX\//i.test(e.name)) return false;
              var bn = e.name.split('/').pop();
              return bn.charAt(0) !== '.';
            });
            /* every entry has to go in: a parent set, a BIOS inside the pack and
               the CD's own tracks are all opened by the core by name */
            total = 0;
            jobs.forEach(function(e){
              if (/(^|[\\/])\.\.([\\/]|$)|\x00/.test(e.name)) throw Error('잘못된 ZIP 경로');
              if (e.data) e.usize=e.data.byteLength;
              total+=e.usize;
            });
            var made = [], i = 0, workBuffer;
            lastYield = now(); lastUi = 0;
            function step() {
              if (i >= jobs.length) return Promise.resolve();
              var e = jobs[i++];
              var path = '/' + e.name.replace(/^\/+/, '');
              if (e.name.slice(-1) === '/') return step();
              /* v1.36b — onBytes(n) is the byte count inside THIS file, not the
                 new bytes. Keep the running base and add n, or a 4MB+8MB+12MB…
                 sum raced to 99% early on a large first entry. */
              var fileBase = wrote;
              return dataStart(src, e).then(function () {
                function progress(n) {
                  var cur = fileBase + n;
                  if (opts.onStage || opts.onProgress) {
                    var tn = now();
                    if (tn - lastUi >= 120) {
                      prog(cur);
                      lastUi = tn;
                      note('롬 압축을 푸는 중… ' + Math.min(99, Math.round(100 * cur / (total || 1))) + '%' + (total > 1048576 ? ' · ' + Math.round(total / 1048576) + 'MB' : ''));
                    }
                  }
                }
                if (e.data) {writeBytes(FS,path,e.data);return e.usize;}
                if (e.packed && e.usize<=262144) {
                  if (!e.method) {writeBytes(FS,path,e.packed);return e.usize;}
                  return new Response(entryStream(src,e)).arrayBuffer().then(function(b){
                    if (b.byteLength!==e.usize) throw Error('ZIP 압축 해제 크기 불일치');
                    writeBytes(FS,path,new Uint8Array(b));
                    return b.byteLength;
                  });
                }
                if (e.nativeDisc || (reader.eligible(path,e.usize) && (e.method===0 || typeof TransformStream==='function'))) {
                  var disc=e.pending || (e.nativeDisc?nativeImage:imageBlob)(src,e,progress);
                  e.report=progress;
                  return disc.then(function(file){
                    delete e.pending;delete e.report;
                    if (file.error) throw file.error;
                    if (file instanceof Uint8Array) {
                      stats.ramBytes+=mountNative(FS,path,file);
                      stats.discBytes+=file.length;
                      progress(file.length);
                      return file.length;
                    }
                    if (reader.attach(path,file)) {progress(file.size); return file.size;}
                    return copyTo(FS,path,wrapBlob(file),0,file.size,progress);
                  });
                }
                if (!workBuffer) workBuffer=new Uint8Array(WRITE);
                return writeStream(FS, path, entryStream(src, e), progress, workBuffer,e.usize);
              }).then(function (writtenBytes) {
                if (writtenBytes!==e.usize) throw Error('압축 해제 크기 불일치 · '+e.name);
                wrote = fileBase + writtenBytes;
                if (i===jobs.length || now()-lastUi>=120) {prog(wrote);lastUi=now();}
                made.push(e.name.replace(/^\/+/, ''));
                var ty = now();
                if (ty - lastYield >= 30) { lastYield = ty; return new Promise(function (r) { setTimeout(r, 0); }).then(step); }
                return step();
              });
            }
            return step().then(function () {
              if (!made.length) return { fallback: '빈 압축' };
              var fn = '';
              try { fn = pickFile(ejs, made) || made[0]; } catch (e) { fn = made[0]; }
              last.entries = made.length;
              return fn;
            });
          });
        });
      })
      .then(function (res) {
        if (res && res.fallback) return { fallback: res.fallback };
        stats.bytes = wrote; stats.ms = stats.ms || Math.round(now() - t0);
        return { fileName: res };
      }).catch(function(err){
        if (err && /ZIP|압축|헤더/.test(err.message)) err.invalidArchive=true;
        throw err;
      });
  }

  window.PA_STREAM = {
    version: VERSION,
    mount: mount,
    prepareDisc: prepareDisc,
    purge: purge,
    stageBlob: stageBlob,
    source: wrapBlob,
    stats: function () { return { version: VERSION, sid: SID, staged: last.staged, stageMs: last.ms, entries: last.entries, opfs: HAS_OPFS, discBytes:last.discBytes, ramBytes:last.ramBytes, fetched:last.fetched, fetches:last.fetches, cachePages:last.cachePages }; }
  };
})();
