const assert=require('node:assert/strict');
const protocol=require('../protocol.js');
const hash='a'.repeat(64),version='b'.repeat(40);
const file={bytes:123,mime:'text/html',encoding:'gzip',parts:[{path:`objects/${hash}.bin`,sha256:hash,bytes:12}]};
const manifest={schema:1,version,assetBase:`https://raw.githubusercontent.com/itsjustblaze15-hash/SG-Game-Hub/${version}/`,files:{'bundled/test/index.html':file},games:[{id:'test',entry:'bundled/test/index.html',files:['bundled/test/index.html']}]};
assert.equal(protocol.validate(manifest),manifest);
assert.equal(protocol.partsFor(manifest,manifest.games[0]).length,1);
assert.deepEqual(protocol.route('https://example.com/SG-Game-Hub/mac/',new URL('https://example.com/SG-Game-Hub/mac/play/test/bundled/test/')),{id:'test',path:'bundled/test/index.html'});
for(const path of ['../escape','/absolute','games//bad','games/.private/key','node_modules/x','games\\escape'])assert.equal(protocol.safePath(path),false,path);
assert.equal(protocol.route('https://example.com/mac/',new URL('https://elsewhere.com/mac/play/test/x.html')),null);
const incomplete=structuredClone(manifest);incomplete.games[0].files=[];assert.throws(()=>protocol.validate(incomplete));
const foreign=structuredClone(manifest);foreign.assetBase='https://evil.example/';assert.throws(()=>protocol.validate(foreign));
const oversized=structuredClone(manifest);oversized.files['bundled/test/index.html'].parts[0].bytes=17*1024*1024;assert.throws(()=>protocol.validate(oversized));
const generated=require('../offline-manifest.json');
protocol.validate(generated);
for(const game of generated.games){assert(generated.files[game.entry]);assert(game.downloadBytes>0);assert(game.files.every(path=>generated.files[path]));}
console.log(`PASS: offline protocol, invalid inputs, traversal, immutable source, and ${generated.games.length} complete game entries.`);
