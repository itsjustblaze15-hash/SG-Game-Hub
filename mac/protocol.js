(function (root) {
  'use strict';
  const safePath = path => typeof path === 'string' && path.length > 0 && !/[\\\x00?#:]/.test(path)
    && path.split('/').every(part => part && !part.startsWith('.') && part !== 'node_modules');
  const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  function validate(manifest) {
    const local = ['127.0.0.1','localhost'].includes(root.location?.hostname)
      && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/__test_assets\/$/.test(manifest?.assetBase || '');
    if (manifest?.schema !== 1 || typeof manifest.version !== 'string'
        || (!local && !/^https:\/\/raw\.githubusercontent\.com\/itsjustblaze15-hash\/SG-Game-Hub\/[a-f0-9]{40}\/$/.test(manifest.assetBase))
        || !manifest.files || !Array.isArray(manifest.games)) throw Error('The SG download catalog is invalid.');
    const ids = new Set();
    for (const [path, file] of Object.entries(manifest.files)) {
      if (!safePath(path) || !Array.isArray(file.parts) || !file.parts.length || !Number.isSafeInteger(file.bytes) || file.bytes < 0
          || !['gzip', 'identity'].includes(file.encoding) || typeof file.mime !== 'string') throw Error('The SG file catalog is invalid.');
      for (const part of file.parts) {
        if (!sha(part.sha256) || part.path !== `objects/${part.sha256}.bin` || !Number.isSafeInteger(part.bytes)
            || part.bytes < 0 || part.bytes > 16 * 1024 * 1024) throw Error('An SG download entry is invalid.');
      }
    }
    for (const game of manifest.games) {
      if (!/^[a-z0-9-]+$/i.test(game.id) || ids.has(game.id) || !Array.isArray(game.files)
          || !game.files.includes(game.entry) || game.files.some(path => !manifest.files[path])) throw Error('An SG game entry is incomplete.');
      ids.add(game.id);
    }
    return manifest;
  }
  function partsFor(manifest, game) {
    const parts = new Map();
    for (const path of game.files) for (const part of manifest.files[path].parts) parts.set(part.sha256, part);
    return [...parts.values()];
  }
  function route(scope, url) {
    if (url.origin !== new URL(scope).origin) return null;
    const start = new URL(scope).pathname + 'play/';
    if (!url.pathname.startsWith(start)) return null;
    const parts = decodeURIComponent(url.pathname.slice(start.length)).split('/');
    const id = parts.shift();
    let path = parts.join('/');
    if (url.pathname.endsWith('/')) path += 'index.html';
    return /^[a-z0-9-]+$/i.test(id) && safePath(path) ? {id, path} : null;
  }
  root.SGProtocol = {safePath, validate, partsFor, route};
  if (typeof module !== 'undefined') module.exports = root.SGProtocol;
})(typeof self !== 'undefined' ? self : globalThis);
