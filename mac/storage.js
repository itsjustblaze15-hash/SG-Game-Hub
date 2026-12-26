(() => {
  'use strict';
  const id = new URL(document.currentScript.src).searchParams.get('game');
  if (!id || !/^[a-z0-9-]+$/i.test(id)) return;
  const prefix = `sg-mac-game:${id}:`;
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const store = window[name];
      const keys = () => Array.from({length: store.length}, (_, i) => store.key(i)).filter(k => k?.startsWith(prefix));
      const api = {
        getItem: key => store.getItem(prefix + String(key)),
        setItem: (key, value) => store.setItem(prefix + String(key), String(value)),
        removeItem: key => store.removeItem(prefix + String(key)),
        clear: () => keys().forEach(key => store.removeItem(key)),
        key: index => keys()[index]?.slice(prefix.length) ?? null,
      };
      const scoped = new Proxy({}, {
        get: (_, key) => key === 'length' ? keys().length : key in api ? api[key] : typeof key === 'string' ? api.getItem(key) : undefined,
        set: (_, key, value) => { api.setItem(key, value); return true; },
        deleteProperty: (_, key) => { api.removeItem(key); return true; },
        ownKeys: () => keys().map(key => key.slice(prefix.length)),
        getOwnPropertyDescriptor: () => ({configurable: true, enumerable: true}),
      });
      Object.defineProperty(window, name, {configurable: true, value: scoped});
    } catch (error) { console.warn('SG could not isolate game storage', error); }
  }
  if (window.indexedDB) {
    const open = indexedDB.open.bind(indexedDB);
    const remove = indexedDB.deleteDatabase.bind(indexedDB);
    indexedDB.open = (name, version) => version === undefined ? open(prefix + name) : open(prefix + name, version);
    indexedDB.deleteDatabase = name => remove(prefix + name);
    if(indexedDB.databases){
      const databases=indexedDB.databases.bind(indexedDB);
      indexedDB.databases=async()=> (await databases()).filter(database=>database.name?.startsWith(prefix)).map(database=>({...database,name:database.name.slice(prefix.length)}));
    }
  }
  if(window.caches){
    const native=window.caches;
    const api={
      open:name=>native.open(prefix+name),
      delete:name=>native.delete(prefix+name),
      has:name=>native.has(prefix+name),
      keys:async()=> (await native.keys()).filter(name=>name.startsWith(prefix)).map(name=>name.slice(prefix.length)),
      match:async(request,options={})=>{
        if(options.cacheName)return native.match(request,{...options,cacheName:prefix+options.cacheName});
        for(const name of await api.keys()){
          const response=await (await native.open(prefix+name)).match(request,options);
          if(response)return response;
        }
      }
    };
    try{Object.defineProperty(window,'caches',{configurable:true,value:api});}catch{}
  }
  // The SG worker owns offline downloads. Nested game workers must not replace it.
  if (navigator.serviceWorker) {
    const registration = navigator.serviceWorker.getRegistration.bind(navigator.serviceWorker);
    const registrations = navigator.serviceWorker.getRegistrations.bind(navigator.serviceWorker);
    const owner = new URL('./', document.currentScript.src).href;
    const protect=entry=>entry&&new Proxy(entry,{get(target,key){
      if(key==='unregister')return ()=>Promise.resolve(false);
      const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
    }});
    navigator.serviceWorker.register = async () => protect(await registration(owner));
    navigator.serviceWorker.getRegistration = async (...args) => protect(await registration(...args));
    navigator.serviceWorker.getRegistrations = async () => (await registrations()).map(protect);
  }
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.type !== 'SG_PAUSE') return;
    window.sgPrepareToLeave?.();
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
})();
