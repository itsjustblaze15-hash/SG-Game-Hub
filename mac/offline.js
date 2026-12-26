(() => {
  'use strict';
  const base = new URL('./', location.href);
  let registration, manifest, ready = new Map(), updating = false, playerId = null, installPrompt;
  const historyKey = 'sg-mac-web-history-v1';
  const removedKey = 'sg-mac-web-removed-v1';
  let history = JSON.parse(localStorage.getItem(historyKey) || '{}');
  let removed = new Set(JSON.parse(localStorage.getItem(removedKey) || '[]'));
  const format = bytes => bytes >= 1024**3 ? `${(bytes/1024**3).toFixed(1)} GB` : `${Math.max(0.1,bytes/1024**2).toFixed(1)} MB`;
  const escape = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = message => window.showToast?.(message);
  const style = document.createElement('style');
  style.textContent = `.sg-player{position:fixed;inset:0;z-index:100;background:#071426;display:flex;flex-direction:column}.sg-player[hidden]{display:none}.sg-player-bar{height:54px;display:flex;align-items:center;gap:18px;padding:8px 16px;background:#0b1930;color:#e9f1ff}.sg-player-bar button,.sg-downloads button{background:#19304f;border:1px solid #385477;border-radius:9px;color:#e9f1ff;padding:8px 14px;cursor:pointer}.sg-player-bar strong{flex:1}.sg-player iframe{border:0;width:100%;flex:1;background:#071426}.sg-downloads{color:#e9f1ff;background:#0b1930;border:1px solid #385477;border-radius:18px;padding:24px;width:min(580px,90vw);max-height:85vh}.sg-downloads::backdrop{background:#000a}.sg-downloads h2{margin:0 0 10px}.sg-downloads p{color:#adc0dc;line-height:1.5}.sg-download-row{display:flex;justify-content:space-between;gap:14px;align-items:center;border-top:1px solid #223956;padding:12px 0}.sg-download-row small{display:block;color:#adc0dc}.sg-install{white-space:nowrap;font:inherit;color:inherit;background:#142640;border:1px solid #385477;border-radius:10px;padding:8px 12px;cursor:pointer}.sg-offline-label{color:#72e6a1;font-size:11px}.sg-downloads footer{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}`;
  document.head.append(style);
  const player = document.createElement('section');
  player.className = 'sg-player'; player.hidden = true;
  player.innerHTML = '<div class="sg-player-bar"><button type="button" id="sg-back">‹ Library</button><strong id="sg-playing"></strong><span id="sg-game-state">Ready offline</span><button type="button" id="sg-fullscreen">Full screen</button></div><iframe title="SG game" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>';
  document.body.append(player);
  const frame = player.querySelector('iframe');
  const dialog = document.createElement('dialog'); dialog.className = 'sg-downloads';
  document.body.append(dialog);
  function publish(message = '') {
    if (!manifest) { if(message)toast(message); return; }
    window.receiveLibrary({
      updating,
      message,
      games: manifest.games.filter(game=>!removed.has(game.id)).map(game=>({
        ...game, art:game.art || game.id, kind:'browser', available:navigator.onLine || ready.has(game.id),
        updatedGame:true, offlineReady:ready.has(game.id), lastPlayed:history[game.id] || 0,
        cover:new URL(`art/${game.id}`,base).href,
      })),
    });
  }
  function ask(type, values = {}) {
    return new Promise((resolve,reject)=>{
      const worker = registration?.active;
      if (!worker) {reject(Error('SG is getting ready. Try again in a moment.'));return;}
      const channel = new MessageChannel();
      channel.port1.onmessage = event => {channel.port1.close();event.data.ok ? resolve(event.data.result) : reject(Error(event.data.error));};
      worker.postMessage({type,...values},[channel.port2]);
    });
  }
  async function sync() {
    const data = await ask('LIST'); manifest = data.manifest; ready = new Map(data.ready.map(receipt=>[receipt.game.id,receipt]));
    publish();
  }
  function back() {
    frame.contentWindow?.postMessage({type:'SG_PAUSE'},location.origin);
    player.hidden = true;
    document.title = 'SG · Game Hub';
    publish();
  }
  document.getElementById('sg-back').onclick = back;
  document.getElementById('sg-fullscreen').onclick = ()=>player.requestFullscreen?.();
  async function play(id) {
    const game = manifest.games.find(game=>game.id===id);
    if (!game) return;
    if (updating) {toast('A download is already in progress.');return;}
    try {
      if (!ready.has(id)) {
        if (!navigator.onLine) throw Error('Connect once and download this game before playing offline.');
        updating = true; publish(`Downloading ${game.name} · ${format(game.downloadBytes)}…`);
        await ask('DOWNLOAD',{id});
        updating = false; await sync();
      }
      const downloaded = ready.get(id);
      if (!downloaded) throw Error('This game has not finished downloading.');
      if (playerId !== id) {
        frame.contentWindow?.postMessage({type:'SG_PAUSE'},location.origin);
        frame.src = new URL(`play/${id}/${downloaded.game.entry}`,base).href;
        playerId = id;
      }
      document.getElementById('sg-playing').textContent = game.name;
      document.getElementById('sg-game-state').textContent = 'Ready offline';
      history[id] = Date.now()/1000;
      localStorage.setItem(historyKey,JSON.stringify(history));
      player.hidden = false; frame.focus();
      document.title = `${game.name} · SG`;
    } catch(error) {updating=false;publish(error.message);}
  }
  async function refresh() {
    if (updating) return;
    await registration?.update().catch(()=>{});
    updating = true; publish('Checking for SG updates…');
    try {
      const result = await ask('UPDATE');
      manifest=result.manifest;ready=new Map(result.ready.map(receipt=>[receipt.game.id,receipt]));
      updating=false;
      if (result.updated) {frame.src='about:blank';playerId=null;}
      publish(result.updated ? `${result.updated} downloaded games updated. Ready offline.` : 'SG is up to date. Your downloaded games are ready offline.');
    } catch(error) {updating=false;publish(navigator.onLine ? error.message : 'You’re offline. Your downloaded games are ready to play.');}
  }
  async function showDownloads() {
    if (!manifest) {toast('SG is getting the game catalog ready.');return;}
    const estimate = await navigator.storage?.estimate?.() || {};
    const installed = manifest.games.filter(game=>ready.has(game.id));
    dialog.innerHTML = `<h2>Offline games</h2><p>Only games you choose are downloaded. Removing a download keeps its saves.</p><p>${installed.length} games downloaded${estimate.usage ? ` · ${format(estimate.usage)} stored` : ''}</p><div>${installed.length ? installed.map(game=>`<div class="sg-download-row"><div>${escape(game.name)}<small>${format(game.downloadBytes)}</small></div><button data-remove-download="${game.id}">Remove download</button></div>`).join('') : '<p>No game files downloaded yet. Open a game’s details and choose Download & play.</p>'}</div><footer><button id="sg-restore-library">Show all games</button><button id="sg-close-downloads">Done</button></footer>`;
    dialog.querySelector('#sg-close-downloads').onclick=()=>dialog.close();
    dialog.querySelector('#sg-restore-library').onclick=()=>{removed.clear();localStorage.setItem(removedKey,'[]');publish();dialog.close();};
    for (const button of dialog.querySelectorAll('[data-remove-download]')) button.onclick=async()=>{
      const id=button.dataset.removeDownload;
      if(playerId===id){back();frame.src='about:blank';playerId=null;}
      try{await ask('REMOVE',{id});await sync();await showDownloads();}catch(error){toast(error.message);}
    };
    if(!dialog.open)dialog.showModal();
  }
  window.SGWeb = {send(action,id) {
    if(action==='play')void play(id);
    else if(action==='refresh')void refresh();
    else if(action==='remove') {
      removed.add(id);localStorage.setItem(removedKey,JSON.stringify([...removed]));publish('Hidden from the library. Downloads and saves are kept.');
    } else if(action==='showSSMU') {
      if(!navigator.onLine){toast('SSMU needs an internet connection.');return;}
      frame.src='https://sergo-spiderman-archive.itsjustbiaze.chatgpt.site/';playerId='ssmu';
      document.getElementById('sg-playing').textContent='SSMU';player.hidden=false;
      document.getElementById('sg-game-state').textContent='Online';
    } else if(action==='hideSSMU'&&playerId==='ssmu')back();
  }};
  window.addEventListener('online',()=>publish());
  window.addEventListener('offline',()=>publish('Offline mode · downloaded games are ready.'));
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==frame.contentWindow || event.data?.type!=='SG_RETURN')return;
    back();frame.src='about:blank';playerId=null;
  });
  const downloadButton=document.createElement('button');downloadButton.className='refresh-hub';downloadButton.textContent='↓';downloadButton.title='Offline downloads';downloadButton.setAttribute('aria-label','Offline downloads');downloadButton.onclick=()=>void showDownloads();
  document.getElementById('refresh-hub').before(downloadButton);
  const install=document.createElement('button');install.className='sg-install';install.textContent='Install SG';install.onclick=async()=>{
    if(installPrompt){await installPrompt.prompt();installPrompt=null;return;}
    dialog.innerHTML='<h2>Install SG</h2><p>In Safari, choose <strong>File → Add to Dock</strong>.</p><p>In Chrome, choose <strong>Install SG</strong> from the address bar or browser menu.</p><footer><button id="sg-install-done">Done</button></footer>';
    dialog.querySelector('button').onclick=()=>dialog.close();dialog.showModal();
  };
  document.getElementById('refresh-hub').before(install);
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.data?.type!=='SG_DOWNLOAD')return;
    const game=manifest?.games.find(game=>game.id===event.data.id);
    toast(`Downloading ${game?.name || 'game'} · ${format(event.data.loaded)} / ${format(event.data.total)}`);
  });
  (async()=>{
    if(!('serviceWorker' in navigator))throw Error('Open SG in a current version of Safari or Chrome to use offline games.');
    registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
    if(!registration.active)await new Promise((resolve,reject)=>{
      const worker=registration.installing || registration.waiting;
      if(!worker){reject(Error('SG could not finish its first setup.'));return;}
      worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve();if(worker.state==='redundant')reject(Error('SG setup could not finish. Connect and reload.'));});
    });
    await sync();
    if(!navigator.onLine)publish('Offline mode · downloaded games are ready.');
  })().catch(error=>toast(error.message));
})();
