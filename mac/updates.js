'use strict';
// Read-only, pinned snapshots of the owner's existing game repositories.
const SGUpdates = (() => {
  const owner='itsjustblaze15-hash';
  const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
  async function snapshot(repo) {
    const ref=await fetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/main`,{cache:'no-store'});
    if(!ref.ok)throw Error('GitHub could not check game updates. Try Reload later.');
    const commit=(await ref.json()).object?.sha;
    if(!/^[a-f0-9]{40}$/.test(commit))throw Error('The game update reference was incomplete.');
    const response=await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${commit}?recursive=1`,{cache:'no-store'});
    if(!response.ok)throw Error('GitHub could not check game updates. Your downloaded games are kept. Try Reload later.');
    const tree=await response.json();
    if(tree.truncated || !/^[a-f0-9]{40}$/.test(tree.sha))throw Error('The game update listing was incomplete.');
    return {base:`https://raw.githubusercontent.com/${owner}/${repo}/${commit}/`,files:new Map(tree.tree.filter(item=>item.type==='blob'&&SGProtocol.safePath(item.path)).map(item=>[item.path,item]))};
  }
  function mime(path) {
    const ext=path.split('.').pop().toLowerCase();
    return ({html:'text/html; charset=utf-8',htm:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',svg:'image/svg+xml',gif:'image/gif',avif:'image/avif',glb:'model/gltf-binary',gltf:'model/gltf+json',wasm:'application/wasm',mp3:'audio/mpeg',ogg:'audio/ogg',wav:'audio/wav',mp4:'video/mp4',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',gz:'application/gzip'})[ext] || 'application/octet-stream';
  }
  const allowed=path=>/\.(?:html?|[mc]?js|css|json|png|jpe?g|webp|svg|gif|avif|gl[bt]f?|bin|wasm|woff2?|ttf|hdr|ktx2|wav|mp3|ogg|mp4|txt|obj|mtl|gz|part(?:-\d+)?|webmanifest)$/i.test(path);
  async function latest(base,previous) {
    const sources=await Promise.all(['SG-Game-Hub','Football-Universe-Simulator','Card-game'].map(snapshot));
    const next=structuredClone(base);
    let catalog=[];
    const catalogFile=sources[0].files.get('catalog.js');
    if(catalogFile){const response=await fetch(sources[0].base+'catalog.js');if(!response.ok)throw Error('The latest game catalog could not load.');const text=await response.text();catalog=JSON.parse(text.slice(text.indexOf('['),text.lastIndexOf(']')+1));}
    for(let i=0;i<next.games.length;i++){
      if(next.games[i].webMacPinned)continue;
      const original=next.games[i],old=previous?.games.find(game=>game.id===original.id)||original;
      const web=catalog.find(game=>game.id===original.id);
      const external=original.id==='fus'?1:original.id==='gp'?2:0,source=sources[external];
      let prefix,entry,root;
      if(external){prefix=`external/${original.id}/`;root='';entry=prefix+'index.html';}
      else {
        root=`games/${original.id}/`;prefix='published/';
        const candidate=[web?.macPlay,root+'mac.html',root+'index.html'].find(path=>typeof path==='string'&&path.startsWith(root)&&source.files.has(path));
        if(!candidate)continue;
        entry=prefix+candidate;
      }
      const selected=[...source.files.keys()].filter(path=>allowed(path)&&(external || path.startsWith(root)||path.startsWith('games/mobile/')||path.startsWith('phone/')||['games/touch-controls.js','games/touch-controls.css','games/mobile-layout.js'].includes(path)));
      if(!external){for(const path of original.files)if((path.startsWith('published/assets/')||path.includes('/vendor/'))&&source.files.has(path.slice(10)))selected.push(path.slice(10));}
      const paths=[...new Set(selected)].sort();
      if(!paths.some(path=>prefix+path===entry))continue;
      const updatedFiles={};
      for(const path of paths){
        const key=prefix+path,item=source.files.get(path),existing=previous?.files[key]||base.files[key];
        if(existing?.sourceGitSha1===item.sha){updatedFiles[key]=existing;continue;}
        const hash=await digest(item.sha);
        updatedFiles[key]={bytes:item.size,mime:mime(path),encoding:'gzip',sourceGitSha1:item.sha,parts:[{path,sourceBase:source.base,gitSha1:item.sha,sha256:hash,bytes:item.size}]};
      }
      // Keep the offline return page and artwork from the compressed release.
      for(const path of original.files)if(path.startsWith('art/')||path==='published/index.html'||path.includes('/vendor/'))if(!updatedFiles[path])updatedFiles[path]=base.files[path];
      const fileNames=Object.keys(updatedFiles).sort();
      const same=entry===old.entry&&fileNames.length===old.files.length&&fileNames.every(path=>old.files.includes(path)&&(previous?.files[path]||base.files[path])?.sourceGitSha1===updatedFiles[path].sourceGitSha1);
      const game={...original,entry,files:fileNames};
      if(same){game.revision=old.revision;}else game.revision=await digest(JSON.stringify(fileNames.map(path=>[path,updatedFiles[path].sourceGitSha1||updatedFiles[path].parts])));
      Object.assign(next.files,updatedFiles);
      game.downloadBytes=SGProtocol.partsFor(next,game).reduce((sum,part)=>sum+part.bytes,0);
      next.games[i]=game;
    }
    return SGProtocol.validate(next);
  }
  return {latest};
})();
