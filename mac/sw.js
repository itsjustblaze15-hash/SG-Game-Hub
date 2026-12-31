'use strict';
importScripts('./protocol.js','./updates.js');
const BUILD = 'mac-web-2026123102';
const SHELL = `sg-mac-shell-${BUILD}`;
const DATA = 'sg-mac-game-data-v1';
const META = 'sg-mac-downloads-v1';
const ART = 'sg-mac-art-v1';
const scope = self.registration.scope;
const url = path => new URL(path, scope).href;
const key = hash => url(`__chunks/${hash}`);
const receiptKey = id => url(`__ready/${id}`);
let queue = Promise.resolve();

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await cache.addAll(['./','colossus-lan.html','colossus-lan.js','offline.js','storage.js','protocol.js','updates.js','manifest.webmanifest','ai-chatgpt.png','ai-claude.png','sg-logo.png','icon-192.png','icon-512.png'].map(path=>new Request(url(path),{cache:'reload'})));
  const manifest = await fetchManifest();
  await (await caches.open(META)).put(url('__manifest'), new Response(JSON.stringify(manifest)));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('sg-mac-shell-') && name !== SHELL) await caches.delete(name);
  await self.clients.claim();
})()));
async function fetchManifest() {
  const response = await fetch(url(`offline-manifest.json?check=${Date.now()}`), {cache:'no-store'});
  if (!response.ok) throw Error('The SG library could not be checked. Your downloaded games are kept.');
  return SGProtocol.validate(await response.json());
}
async function currentManifest() {
  const response = await (await caches.open(META)).match(url('__manifest'));
  if (!response) throw Error('Connect once so SG can load its game catalog.');
  return SGProtocol.validate(await response.json());
}
async function receipts() {
  const cache = await caches.open(META);
  const chunks = new Set((await (await caches.open(DATA)).keys()).map(request=>new URL(request.url).pathname.split('/').pop()));
  const results = [];
  for (const request of await cache.keys()) if (new URL(request.url).pathname.includes('/__ready/')) {
    const response = await cache.match(request);
    const receipt = await response.json();
    if (Object.values(receipt.files).every(file=>file.parts.every(part=>chunks.has(part.sha256)))) results.push(receipt);
    else await cache.delete(request);
  }
  return results;
}
async function notify(data) {
  for (const client of await self.clients.matchAll({type:'window'})) client.postMessage(data);
}
async function verifiedPart(manifest, part, added) {
  const cache = await caches.open(DATA);
  if (await cache.match(key(part.sha256))) return;
  const response = await fetch(new URL(part.path, part.sourceBase || manifest.assetBase), {cache:'no-store'});
  if (!response.ok) throw Error('A game file could not download. Connect and try again.');
  const buffer = await response.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(v=>v.toString(16).padStart(2,'0')).join('');
  const gitHash=part.gitSha1 ? [...new Uint8Array(await crypto.subtle.digest('SHA-1',await new Blob([new TextEncoder().encode(`blob ${buffer.byteLength}\0`),buffer]).arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join('') : null;
  if (buffer.byteLength !== part.bytes || (part.gitSha1 ? gitHash !== part.gitSha1 : hash !== part.sha256)) throw Error('A game file was incomplete. Your previous download is kept.');
  let body=buffer;
  if(part.gitSha1){
    body=await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  }
  await cache.put(key(part.sha256), new Response(body));
  added.push(part.sha256);
}
async function download(id, manifest) {
  const game = manifest.games.find(game => game.id === id);
  if (!game) throw Error('This game is not in the published library.');
  const data = await caches.open(DATA);
  const all = SGProtocol.partsFor(manifest, game);
  const missing = [];
  for (const part of all) if (!await data.match(key(part.sha256))) missing.push(part);
  const required = missing.reduce((sum, part) => sum + part.bytes, 0);
  if (navigator.storage?.estimate) {
    const estimate = await navigator.storage.estimate();
    if (estimate.quota && estimate.quota - (estimate.usage || 0) < required + 8*1024*1024) {
      throw Error('Not enough space for this game. Remove a downloaded game or free some storage first.');
    }
  }
  const added = [];
  let loaded = 0;
  try {
    // Sequential chunks keep memory and temporary storage bounded on smaller Macs.
    for (const part of missing) {
      await verifiedPart(manifest, part, added);
      loaded += part.bytes;
      await notify({type:'SG_DOWNLOAD', id, loaded, total:required});
    }
    const files = Object.fromEntries(game.files.map(path => [path, manifest.files[path]]));
    const receipt = {version:game.revision || manifest.version, game, files, assetBase:manifest.assetBase};
    await (await caches.open(META)).put(receiptKey(id), new Response(JSON.stringify(receipt)));
    await collectUnused();
    return {id, ready:true};
  } catch (error) {
    const needed = await neededChunks();
    for (const hash of added) if (!needed.has(hash)) await data.delete(key(hash));
    if (error.name === 'QuotaExceededError') throw Error('Not enough free storage. Existing downloaded games and saves were kept.');
    throw error;
  }
}
async function neededChunks() {
  const hashes = new Set();
  for (const receipt of await receipts()) for (const file of Object.values(receipt.files)) for (const part of file.parts) hashes.add(part.sha256);
  return hashes;
}
async function collectUnused() {
  const needed = await neededChunks();
  const cache = await caches.open(DATA);
  for (const request of await cache.keys()) if (!needed.has(new URL(request.url).pathname.split('/').pop())) await cache.delete(request);
}
async function handle(message) {
  if (message.type === 'LIST') return {manifest:await currentManifest(), ready:await receipts()};
  if (message.type === 'DOWNLOAD') return download(message.id, await currentManifest());
  if (message.type === 'REMOVE') {
    await (await caches.open(META)).delete(receiptKey(message.id));
    for(const name of await caches.keys())if(name.startsWith(`sg-mac-game:${message.id}:`))await caches.delete(name);
    await collectUnused();
    return {removed:message.id};
  }
  if (message.type === 'UPDATE') {
    const next = await SGUpdates.latest(await fetchManifest(),await currentManifest());
    const downloaded = await receipts();
    let count = 0;
    for (const receipt of downloaded) {
      const published = next.games.find(game => game.id === receipt.game.id);
      if (published && receipt.version !== (published.revision || next.version)) {
        await download(receipt.game.id, next); count++;
      }
    }
    await (await caches.open(META)).put(url('__manifest'),new Response(JSON.stringify(next)));
    return {updated:count, manifest:next, ready:await receipts()};
  }
  throw Error('Unknown SG request.');
}
self.addEventListener('message', event => {
  if (!event.ports[0]) return;
  const work = queue.then(()=>handle(event.data));
  queue = work.catch(()=>{});
  event.waitUntil(work.then(result=>event.ports[0].postMessage({ok:true,result}),error=>event.ports[0].postMessage({ok:false,error:error.message})));
});
async function fileStream(receipt, file) {
  const data = await caches.open(DATA);
  let index = 0;
  let reader;
  const compressed = new ReadableStream({
    async pull(controller) {
      while (true) {
        if (!reader) {
          if (index >= file.parts.length) { controller.close(); return; }
          const part = file.parts[index++];
          const response = await data.match(key(part.sha256));
          if (!response) { controller.error(Error('A downloaded game file is missing. Download this game again while online.')); return; }
          // Git-backed object chunks are already gzip data before verifiedPart wraps them.
          // Unwrap each cached transport layer before joining the game's gzip stream.
          let body = response.body;
          if (part.gitSha1 && (part.path === `objects/${part.sha256}.bin` || file.encoding === 'identity')) {
            body = body.pipeThrough(new DecompressionStream('gzip'));
          }
          if (part.offset !== undefined) {
            body = new Blob([await new Response(body).arrayBuffer()]).slice(part.offset,part.offset+part.length).stream();
          }
          reader = body.getReader();
        }
        const next = await reader.read();
        if (next.done) { reader = null; continue; }
        controller.enqueue(next.value); return;
      }
    },
    cancel() { reader?.cancel(); }
  });
  return file.encoding === 'gzip' ? compressed.pipeThrough(new DecompressionStream('gzip')) : compressed;
}
function injectStorage(stream, id) {
  let buffer = '', injected = false;
  const lan = id === 'colossus' ? `<script src="${url('colossus-lan.js')}"></script>` : '';
  const browserDefaults = id === 'colossus' ? `<script>try{const k="colossus.settings.v1";const p=JSON.parse(localStorage.getItem(k)||"{}");if(!p.quality){Object.assign(p,{quality:"medium",adaptive:true,res:0.75,shadows:1,crowd:0.5});localStorage.setItem(k,JSON.stringify(p));}}catch(e){}</script>` : '';
  const worldsDefaults = id === 'colossus-worlds-collide' ? `<script>try{const k="worlds.settings.v1";const p=JSON.parse(localStorage.getItem(k)||"{}");if(!p.quality){Object.assign(p,{quality:"medium",adaptive:true,res:0.75,shadows:1});localStorage.setItem(k,JSON.stringify(p));}}catch(e){}</script>` : '';
  const script = lan + `<script src="${url('storage.js')}?game=${encodeURIComponent(id)}"></script>` + browserDefaults + worldsDefaults;
  return stream.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
    transform(text, controller) {
      if (injected) { controller.enqueue(text); return; }
      buffer += text;
      const match = /<head\b[^>]*>/i.exec(buffer) || /<!doctype[^>]*>/i.exec(buffer);
      if (match || buffer.length > 8192) {
        const at = match ? match.index + match[0].length : 0;
        controller.enqueue(buffer.slice(0,at) + script + buffer.slice(at));
        injected = true; buffer = '';
      }
    },
    flush(controller) { if (!injected) controller.enqueue(script + buffer); }
  })).pipeThrough(new TextEncoderStream());
}
async function gameResponse(route, request) {
  const response = await (await caches.open(META)).match(receiptKey(route.id));
  if (!response) return new Response('<h1>Download this game while online first.</h1>', {status:503,headers:{'Content-Type':'text/html'}});
  const receipt = await response.json();
  const file = receipt.files[route.path];
  if (!file) return new Response('This game file is not included.', {status:404});
  let stream = await fileStream(receipt, file);
  const range=request?.headers.get('Range');
  if(range && file.mime.startsWith('video/')){
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(match){
      const buffer=await new Response(stream).arrayBuffer();
      const start=Number(match[1]||0),end=Math.min(buffer.byteLength-1,match[2]?Number(match[2]):buffer.byteLength-1);
      if(start>end)return new Response('',{status:416});
      return new Response(buffer.slice(start,end+1),{status:206,headers:{'Content-Type':file.mime,'Content-Length':String(end-start+1),'Content-Range':`bytes ${start}-${end}/${buffer.byteLength}`,'Accept-Ranges':'bytes'}});
    }
  }
  if (file.mime.startsWith('text/html')) stream = injectStorage(stream,route.id);
  return new Response(stream,{headers:{'Content-Type':file.mime,'Cache-Control':'no-store'}});
}
async function artResponse(id) {
  const manifest = await currentManifest();
  const ready = await (await caches.open(META)).match(receiptKey(id));
  const receipt = ready ? await ready.json() : null;
  const path = `art/${id}.webp`;
  const file = receipt?.files[path] || manifest.files[path];
  if (!file) return new Response('',{status:404});
  const art = await caches.open(ART);
  const cacheKey = url(`__art/${id}/${file.parts[0].sha256}`);
  const cached = await art.match(cacheKey);
  if(cached)return cached;
  let stream;
  const data = await caches.open(DATA);
  if ((await Promise.all(file.parts.map(part=>data.match(key(part.sha256))))).every(Boolean)) stream=await fileStream(receipt,file);
  else {
    const buffers=[];
    for(const part of file.parts){
      const response=await fetch(new URL(part.path,part.sourceBase || receipt?.assetBase || manifest.assetBase));
      if(!response.ok)throw Error('Cover image unavailable.');
      const bytes=await response.arrayBuffer();
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(value=>value.toString(16).padStart(2,'0')).join('');
      if(hash!==part.sha256 || bytes.byteLength!==part.bytes)throw Error('Cover download was incomplete.');
      buffers.push(part.offset === undefined ? bytes : bytes.slice(part.offset,part.offset+part.length));
    }
    stream=new Blob(buffers).stream();
    if(file.encoding==='gzip')stream=stream.pipeThrough(new DecompressionStream('gzip'));
  }
  const blob=await new Response(stream).blob();
  const response=new Response(blob,{headers:{'Content-Type':file.mime,'Content-Length':String(blob.size)}});
  await art.put(cacheKey,response.clone());
  let total=0;
  const keys=await art.keys();
  for(const request of [...keys].reverse()){
    const item=await art.match(request);total+=Number(item.headers.get('Content-Length') || 0);
    if(total>8*1024*1024)await art.delete(request);
  }
  return response;
}
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const requestURL = new URL(event.request.url);
  const route = SGProtocol.route(scope, requestURL);
  if (route) { event.respondWith(gameResponse(route,event.request)); return; }
  const artPrefix=new URL(scope).pathname+'art/';
  if(requestURL.origin===new URL(scope).origin && requestURL.pathname.startsWith(artPrefix)){
    const id=requestURL.pathname.slice(artPrefix.length);
    if(/^[a-z0-9-]+$/i.test(id)){event.respondWith(artResponse(id).catch(()=>new Response('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="100%" height="100%" fill="#10243e"/></svg>',{headers:{'Content-Type':'image/svg+xml'}})));return;}
  }
  if (!requestURL.href.startsWith(scope)) {
    if(requestURL.origin!==new URL(scope).origin)return;
    event.respondWith((async()=>{
      const client=await self.clients.get(event.clientId);
      const game=client && SGProtocol.route(scope,new URL(client.url));
      if(game){
        const response=await (await caches.open(META)).match(receiptKey(game.id));
        if(response){
          const receipt=await response.json();
          const path=requestURL.pathname.replace(/^\/SG-Game-Hub\//,'').replace(/^\//,'');
          const folder=receipt.game.entry.slice(0,receipt.game.entry.lastIndexOf('/')+1);
          for(const candidate of [folder+path,'published/'+path])if(receipt.files[candidate])return gameResponse({id:game.id,path:candidate},event.request);
        }
      }
      return fetch(event.request);
    })());
    return;
  }
  event.respondWith((async()=>{
    const shell = await caches.open(SHELL);
    const canonical = (requestURL.pathname.endsWith('/') || requestURL.href===url('index.html')) ? url('./') : requestURL.origin + requestURL.pathname;
    const cached = await shell.match(canonical);
    return cached || fetch(event.request);
  })());
});
