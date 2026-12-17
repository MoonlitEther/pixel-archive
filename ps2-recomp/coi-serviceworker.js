/*! coi-serviceworker v0.1.7 - Guido Zuidhof and contributors, licensed under MIT */
let coepCredentialless = false;

async function askFile(client,session,name,request) {
 return new Promise(resolve=>{
   const c=new MessageChannel();
   const finish=v=>{
     clearTimeout(timer);
     c.port1.close();
     resolve(v instanceof Blob || (name==="disc.iso" && v?.dvd && Number.isSafeInteger(v.size)) ? v : null);
   };
   const timer=setTimeout(()=>finish(null),name==="disc.iso"?10000:1500);
   c.port1.onmessage=e=>finish(e.data);
   try {
     client.postMessage({type:"local-recomp-file",session,name,method:request.method,range:request.headers.get("Range")},[c.port2]);
   } catch { finish(null); }
 });
}
async function localFile(request,session,name){
 const headers=new Headers({"Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp","Cross-Origin-Resource-Policy":"same-origin","Cache-Control":"no-store","Accept-Ranges":"bytes"});
 const error=(code,body)=>new Response(body,{status:code,headers});
 if(!["GET","HEAD"].includes(request.method))return error(405,null);
 const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
 const base=new URL(self.registration.scope);
 const owners=clients.filter(c=>{const u=new URL(c.url);return u.origin===base.origin&&(u.pathname===base.pathname||u.pathname===base.pathname+"index.html")});
 const file=await Promise.any(owners.map(async c=>{
   const result=await askFile(c,session,name,request);
   if(!result)throw Error("no session");
   return result;
 })).catch(()=>null);
 if(!file)return error(404,null);
 const types={html:"text/html; charset=utf-8",js:"text/javascript",mjs:"text/javascript",wasm:"application/wasm",data:"application/octet-stream",iso:"application/octet-stream",css:"text/css",txt:"text/plain"};
 headers.set("Content-Type",types[name.split(".").pop()]||"application/octet-stream");
 if(name.endsWith(".html"))headers.set("Content-Security-Policy","default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'");
 const size=file.size;
 if(request.method==="HEAD"){headers.set("Content-Length",String(size));return new Response(null,{headers});}
 const range=request.headers.get("Range");
 if(!range){if(name==="disc.iso")return error(400,null);headers.set("Content-Length",String(size));return new Response(file,{headers});}
 const m=/^bytes=(\d*)-(\d*)$/.exec(range);
 const bad=()=>{headers.set("Content-Range","bytes */"+size);return error(416,null)};
 if(!m||(!m[1]&&!m[2])||!size)return bad();
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return bad();
 if(name==="disc.iso" && end-start+1>8*1024*1024)return bad();
 const part=file.dvd?file.part:file.slice(start,end+1);
 if(!(part instanceof Blob)||part.size!==end-start+1)return error(502,null);
 headers.set("Content-Range","bytes "+start+"-"+end+"/"+size);headers.set("Content-Length",String(end-start+1));return new Response(part,{status:206,headers});
}

if (typeof window === 'undefined') {
    // Only public, version-pinned Play! assets are eligible. Never store a
    // local/ URL, a disc, a generated module or a private compilation.
    const engineFiles = new Map([
      ["Play.js","5599ff16ae5e3534f9b779736aedfa20661821d57be7f03e587e31ef8d090317"],
      ["Play.wasm","c7cdaee26e8fd0a3aab50cfe27ac6ec5ca2bfba0cc5962958b07d739c1a73ab3"]
    ].map(([name,hash]) => [new URL("../ps2/emulator/"+name+"?v=0.77-13-gd44bfa18",self.registration.scope).href,hash]));
    // Only for the visitor player and the pinned d44bfa18 glue + core.
    // Register the existing Wasm functions directly for Play!'s JIT. These
    // signatures match Play.wasm's exports and ui_js/Ps2VmJs.cpp exactly.
    // No per-instruction JS trampoline or i64 conversion for these helpers.
    const directURL=new URL("../ps2/emulator/Play.js?v=0.77-13-gd44bfa18&jit=8",self.registration.scope).href;
    const helpers={
        "_EmptyBlockHandler:vi":"Rc",
        "_MemoryUtils_GetByteProxy:iii":"Sc","_MemoryUtils_GetHalfProxy:iii":"Tc",
        "_MemoryUtils_GetWordProxy:iii":"Uc","_MemoryUtils_GetDoubleProxy:jii":"Vc",
        "_MemoryUtils_SetByteProxy:viii":"Wc","_MemoryUtils_SetHalfProxy:viii":"Xc",
        "_MemoryUtils_SetWordProxy:viii":"Yc","_MemoryUtils_SetDoubleProxy:viji":"Zc",
        "_LWL_Proxy:iiii":"_c","_LWR_Proxy:iiii":"$c",
        "_LDL_Proxy:jiji":"ad","_LDR_Proxy:jiji":"bd",
        "_SWL_Proxy:viii":"cd","_SWR_Proxy:viii":"dd",
        "_SDL_Proxy:viji":"ed","_SDR_Proxy:viji":"fd"
    };
    async function directHelpers(response) {
        const text=await response.clone().text();
        const target="let wrappedFct=convertJsFunctionToWasm(fct,fctSig);";
        if(!text.includes(target)) return response;
        const pcm="buf.frequency=freq;buf.audioBuf=audioBuf";
        const tapped=text.replace(pcm,pcm+';if(format===4355 && audioBuf)Module["onSound"]?.(AL.currentCtx,audioBuf)');
        const code='let direct=wasmExports[('+JSON.stringify(helpers)+')[fctName+":"+fctSig]];'+
          'let wrappedFct=direct||convertJsFunctionToWasm(fct,fctSig);';
        // Bind the two pinned EM_ASM callbacks in this worker only. Fall
        // through to Play!'s original proxy for every other request.
        const proxy="if(ENVIRONMENT_IS_PTHREAD){return proxyToMainThread(0,emAsmAddr,sync,...args)}";
        const fast=tapped.replace(proxy,
          'if(ENVIRONMENT_IS_PTHREAD && self.readPlayPage){const result=self.readPlayPage(emAsmAddr,args,wasmMemory);if(result!==undefined)return result}'+proxy);
        return new Response(fast.replace("var pthreadPoolSize=2;","var pthreadPoolSize=6;").replace(target,()=>code)+"\nexport const directJit = true;\n",
          {headers:{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-store"}});
    }
    async function resource(request) {
        const direct=request.url===directURL;
        const key=direct ? request.url.split("&")[0] : request.url;
        const hash=engineFiles.get(key);
        if(!hash || request.method!=="GET" || request.headers.has("Range")) return fetch(request);
        let cache,hit;
        try {
            cache=await caches.open("pixel-archive-ps2-engine-d44bfa18");
            hit=await cache.match(key);
        } catch { /* Private browsing can disallow CacheStorage. */ }
        const response=hit || await fetch(key);
        if(!response.ok) return response;
        const digest=await crypto.subtle.digest("SHA-256",await response.clone().arrayBuffer());
        const sum=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
        if(sum!==hash) {
            if(hit) {
                await cache.delete(key).catch(()=>{});
                return fetch(request,{cache:"reload"});
            }
            return response;
        }
        if(!hit && cache) await cache.put(key,response.clone()).catch(()=>{});
        return direct ? directHelpers(response) : response;
    }

    self.addEventListener("install", () => self.skipWaiting());
    self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

    self.addEventListener("message", (ev) => {
        if (!ev.data) {
            return;
        } else if (ev.data.type === "deregister") {
            self.registration
                .unregister()
                .then(() => {
                    return self.clients.matchAll();
                })
                .then(clients => {
                    clients.forEach((client) => client.navigate(client.url));
                });
        } else if (ev.data.type === "coepCredentialless") {
            coepCredentialless = ev.data.value;
        }
    });

    self.addEventListener("fetch", function (event) {
        const r = event.request;
        const u=new URL(r.url), scope=new URL(self.registration.scope);
        if(u.origin===scope.origin && u.pathname.startsWith(scope.pathname+'local/')) {
            const m=/^([a-f0-9-]{36})\/([A-Za-z0-9_.-]+)$/.exec(u.pathname.slice(scope.pathname.length+6));
            event.respondWith(m?localFile(r,m[1],m[2]):Promise.resolve(new Response(null,{status:404})));return;
        }
        if (r.cache === "only-if-cached" && r.mode !== "same-origin") {
            return;
        }

        const request = (coepCredentialless && r.mode === "no-cors")
            ? new Request(r, {
                credentials: "omit",
            })
            : r;
        event.respondWith(
            resource(request)
                .then((response) => {
                    if (response.status === 0) {
                        return response;
                    }

                    const newHeaders = new Headers(response.headers);
                    newHeaders.set("Cross-Origin-Embedder-Policy",
                        coepCredentialless ? "credentialless" : "require-corp"
                    );
                    if (!coepCredentialless) {
                        newHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");
                    }
                    newHeaders.set("Cross-Origin-Opener-Policy", "same-origin");

                    return new Response(response.body, {
                        status: response.status,
                        statusText: response.statusText,
                        headers: newHeaders,
                    });
                })
                .catch((e) => console.error(e))
        );
    });

} else {
    (() => {
        const reloadedBySelf = window.sessionStorage.getItem("coiReloadedBySelf");
        window.sessionStorage.removeItem("coiReloadedBySelf");
        const coepDegrading = (reloadedBySelf == "coepdegrade");

        // You can customize the behavior of this script through a global `coi` variable.
        const coi = {
            shouldRegister: () => !reloadedBySelf,
            shouldDeregister: () => false,
            coepCredentialless: () => true,
            coepDegrade: () => true,
            doReload: () => window.location.reload(),
            quiet: false,
            ...window.coi
        };

        const n = navigator;
        const controlling = n.serviceWorker && n.serviceWorker.controller;

        // Record the failure if the page is served by serviceWorker.
        if (controlling && !window.crossOriginIsolated) {
            window.sessionStorage.setItem("coiCoepHasFailed", "true");
        }
        const coepHasFailed = window.sessionStorage.getItem("coiCoepHasFailed");

        if (controlling) {
            // Reload only on the first failure.
            const reloadToDegrade = coi.coepDegrade() && !(
                coepDegrading || window.crossOriginIsolated
            );
            n.serviceWorker.controller.postMessage({
                type: "coepCredentialless",
                value: (reloadToDegrade || coepHasFailed && coi.coepDegrade())
                    ? false
                    : coi.coepCredentialless(),
            });
            if (reloadToDegrade) {
                !coi.quiet && console.log("Reloading page to degrade COEP.");
                window.sessionStorage.setItem("coiReloadedBySelf", "coepdegrade");
                coi.doReload("coepdegrade");
            }

            if (coi.shouldDeregister()) {
                n.serviceWorker.controller.postMessage({ type: "deregister" });
            }
        }

        // If we're already coi: do nothing. Perhaps it's due to this script doing its job, or COOP/COEP are
        // already set from the origin server. Also if the browser has no notion of crossOriginIsolated, just give up here.
        if (window.crossOriginIsolated !== false || !coi.shouldRegister()) return;

        if (!window.isSecureContext) {
            !coi.quiet && console.log("COOP/COEP Service Worker not registered, a secure context is required.");
            return;
        }

        // In some environments (e.g. Firefox private mode) this won't be available
        if (!n.serviceWorker) {
            !coi.quiet && console.error("COOP/COEP Service Worker not registered, perhaps due to private mode.");
            return;
        }

        n.serviceWorker.register(window.document.currentScript.src).then(
            (registration) => {
                !coi.quiet && console.log("COOP/COEP Service Worker registered", registration.scope);

                // Reload only after the worker is activated. Reloading on
                // updatefound is too early: the next document would miss
                // COOP/COEP, and coiReloadedBySelf would block another try.
                const reload = (reason) => {
                    // clients.claim() sets controller without making the current
                    // document cross-origin isolated. Reload once the worker is
                    // active so the next document is fetched with COOP/COEP.
                    if (window.crossOriginIsolated) return;
                    !coi.quiet && console.log("Reloading page to make use of COOP/COEP Service Worker.", reason);
                    window.sessionStorage.setItem("coiReloadedBySelf", reason);
                    coi.doReload();
                };
                const watched = new WeakSet();
                const watch = (worker) => {
                    if (!worker || watched.has(worker)) return;
                    watched.add(worker);
                    const poke = () => {
                        if (worker.state === "activated") reload("activated");
                    };
                    worker.addEventListener("statechange", poke);
                    poke();
                };

                registration.addEventListener("updatefound", () => watch(registration.installing));
                watch(registration.installing || registration.waiting || registration.active);
            },
            (err) => {
                !coi.quiet && console.error("COOP/COEP Service Worker failed to register:", err);
            }
        );
    })();
}
