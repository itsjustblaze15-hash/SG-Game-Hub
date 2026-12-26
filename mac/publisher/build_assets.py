"""Build SG's content-addressed offline library on a GitHub runner."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import gzip, hashlib, io, json, mimetypes, os, posixpath, re, shutil, subprocess, tarfile, urllib.request
from PIL import Image

REPO = Path(os.environ.get('GITHUB_WORKSPACE', '.')).resolve()
TEMP = Path(os.environ.get('RUNNER_TEMP', '/tmp')) / 'sg-web-build'
ASSETS = TEMP / 'asset-repo'
PAYLOAD = TEMP / 'payload'
SOURCE_URL = os.environ.get('SG_TRANSFER_URL', '').rstrip('/')
REMOTE = 'https://github.com/itsjustblaze15-hash/SG-Game-Hub.git'
BRANCH = 'mac-offline-assets'
CHUNK = 8 * 1024 * 1024
ALLOWED = {'.html','.htm','.js','.mjs','.css','.json','.png','.jpg','.jpeg','.webp','.svg','.gif','.avif','.glb','.gltf','.bin','.wasm','.woff','.woff2','.ttf','.hdr','.ktx2','.wav','.mp3','.ogg','.mp4','.txt','.obj','.mtl','.gz','.part','.webmanifest'}

def run(*args, cwd=None, **kwargs):
    return subprocess.run(args, cwd=cwd, check=True, **kwargs)

def safe(path):
    return path and not any(part.startswith('.') or part in ('', 'node_modules') for part in path.split('/')) and not any(c in path for c in ('\\','\0',':','?','#'))

def mime(path):
    ext = Path(path).suffix.lower()
    return {'.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.gz':'application/gzip','.part':'application/octet-stream','.avif':'image/avif','.webmanifest':'application/manifest+json'}.get(ext, mimetypes.guess_type(path)[0] or 'application/octet-stream')

def recipe(data, path):
    compressed = gzip.compress(data, compresslevel=6, mtime=0)
    parts = []
    for start in range(0, len(compressed), CHUNK):
        chunk = compressed[start:start+CHUNK]
        digest = hashlib.sha256(chunk).hexdigest()
        target = ASSETS / 'objects' / (digest + '.bin')
        if not target.exists(): target.write_bytes(chunk)
        parts.append({'path':'objects/' + digest + '.bin','sha256':digest,'bytes':len(chunk)})
    return {'bytes':len(data),'mime':mime(path),'encoding':'gzip','parts':parts}

def unpack(record):
    chunks = b''.join((ASSETS / part['path']).read_bytes() for part in record['parts'])
    return gzip.decompress(chunks) if record['encoding'] == 'gzip' else chunks

TEMP.mkdir(parents=True, exist_ok=True)
exists = subprocess.run(['git','ls-remote','--heads',REMOTE,'refs/heads/'+BRANCH],capture_output=True,text=True,check=True).stdout.strip()
if exists:
    run('git','clone','--depth','1','--branch',BRANCH,REMOTE,str(ASSETS))
    previous = json.loads((ASSETS/'asset-index.json').read_text())
    base_files = previous['baseFiles']
    native_games = previous['nativeGames']
else:
    ASSETS.mkdir(parents=True); (ASSETS/'objects').mkdir()
    run('git','init','--initial-branch',BRANCH,cwd=ASSETS)
    run('git','remote','add','origin',REMOTE,cwd=ASSETS)
    if not SOURCE_URL: raise RuntimeError('The first publication needs the approved game-file transfer.')
    archive = TEMP / 'approved-game-files.tar.gz'
    print('Downloading the approved game-only export onto the GitHub runner.',flush=True)
    run('curl','--fail','--location','--retry','2','--max-time','1800',SOURCE_URL+'/game-files.tar.gz','--output',str(archive))
    PAYLOAD.mkdir()
    with tarfile.open(archive,'r:gz') as stream: stream.extractall(PAYLOAD, filter='data')
    archive.unlink()
    manifest_bytes=(PAYLOAD/'_transfer-manifest.json').read_bytes()
    expected=os.environ.get('SG_APPROVED_MANIFEST_SHA256')
    if not expected or hashlib.sha256(manifest_bytes).hexdigest()!=expected:raise RuntimeError('The transfer does not match the explicitly approved game-file list.')
    source_manifest=json.loads(manifest_bytes)
    expected_paths={item['path'] for item in source_manifest['files']}|{'_transfer-manifest.json'}
    actual_paths={path.relative_to(PAYLOAD).as_posix() for path in PAYLOAD.rglob('*') if path.is_file()}
    if expected_paths!=actual_paths:raise RuntimeError('The transfer includes an unexpected file or is incomplete.')
    native_games = source_manifest['games']
    for item in source_manifest['files']:
        if not safe(item['path']) or (PAYLOAD/item['path']).is_symlink(): raise RuntimeError('Unsafe input path')
        path=PAYLOAD/item['path']
        digest=hashlib.sha256()
        with path.open('rb') as source:
            for block in iter(lambda:source.read(1024*1024),b''):digest.update(block)
        if path.stat().st_size!=item['bytes'] or digest.hexdigest()!=item['sha256']:raise RuntimeError('A source game file failed verification: '+item['path'])
    print('Verified all approved source files; no executable, saves or credentials were transferred.',flush=True)
    # Replace the old nested Minecraft CDN import with the already-included licensed dependency.
    library=PAYLOAD/'bundled/minecraft-kingdoms/vendor/three.module.js'
    for index in (PAYLOAD/'bundled').rglob('*.html'):
        text=index.read_text(errors='replace')
        dependency='https://cdn.jsdelivr.net/npm/three@0.166.1/build/three.module.js'
        if dependency in text:
            folder=index.parent/'vendor';folder.mkdir(exist_ok=True)
            shutil.copyfile(library,folder/'three.module.js')
            index.write_text(text.replace(dependency,'./vendor/three.module.js'))
    base_files={}
    for path in sorted(PAYLOAD.rglob('*')):
        if path.is_file() and not path.name.startswith('_'):
            relative=path.relative_to(PAYLOAD).as_posix()
            base_files[relative]=recipe(path.read_bytes(),relative)
    print('Compressed the base game library into verified, reusable chunks.',flush=True)

# Recreate only the small ALIVE project on the runner. No browser or model is installed on the user's Mac.
alive=TEMP/'alive'
alive.mkdir(exist_ok=True)
for path, value in base_files.items():
    if path.startswith('alive-src/'):
        target=alive/path.removeprefix('alive-src/');target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(unpack(value))
for path in alive.rglob('*.ts'):
    source=path.read_text().replace("import {randomUUID} from 'node:crypto';",'const randomUUID=()=>crypto.randomUUID();')
    path.write_text(source)
shutil.copyfile(REPO/'mac/publisher/alive-offline.ts',alive/'src/offline-sim.ts')
main=alive/'src/main.ts';source=main.read_text()
source="import {offlineAPI} from './offline-sim';\n"+source
source=re.sub(r"async function api\(path:string,body\?:unknown,method=body===undefined\?'GET':'POST'\)\{[^\n]+\}","async function api(path:string,body?:unknown,method=body===undefined?'GET':'POST'):Promise<any>{return offlineAPI(path,body,method);}",source,count=1)
source=source.replace("}else if(active==='settings')renderSettings(el,w.config);","}else if(active==='settings')el.innerHTML='<h2>Offline simulation</h2><p>This edition runs on your device. It uses reactive simulation rules, not a cloud AI service. No connection, model download or API key is needed.</p><p>Your worlds and memories stay in this browser.</p>';")
main.write_text(source)
(alive/'package.json').write_text(json.dumps({'name':'sg-alive-offline','private':True,'type':'module','dependencies':{'three':'0.180.0','zod':'3.24.2'},'devDependencies':{'vite':'6.3.0'}}))
(alive/'vite.config.mjs').write_text("export default {base:'./',build:{outDir:'dist'}}")
run('npm','install','--no-audit','--no-fund',cwd=alive)
run('npx','vite','build',cwd=alive)

files={path:value for path,value in base_files.items() if path.startswith('bundled/')}
for path in (alive/'dist').rglob('*'):
    if path.is_file():files['alive/'+path.relative_to(alive/'dist').as_posix()]=recipe(path.read_bytes(),path.name)

# Use the same published versions as the iPhone site, including the separate FUS and GP repositories.
catalog_text=(REPO/'catalog.js').read_text()
catalog=json.loads(catalog_text[catalog_text.index('['):catalog_text.rindex(']')+1])
published={item['id']:item for item in catalog}
for folder in ('games','phone','assets'):
    for path in (REPO/folder).rglob('*'):
        if path.is_file() and (path.suffix.lower() in ALLOWED or re.search(r'\.part-\d+$',path.name)):
            virtual='published/'+path.relative_to(REPO).as_posix();files[virtual]=recipe(path.read_bytes(),virtual)
for game, repository in [('fus','Football-Universe-Simulator'),('gp','Card-game')]:
    source=TEMP/('external-'+game)
    run('git','clone','--depth','1','https://github.com/itsjustblaze15-hash/'+repository+'.git',str(source))
    for path in source.rglob('*'):
        relative=path.relative_to(source).as_posix()
        if path.is_file() and safe(relative) and not relative.startswith('_') and path.suffix.lower() in ALLOWED:
            virtual='external/'+game+'/'+relative;files[virtual]=recipe(path.read_bytes(),virtual)
files['published/index.html']=recipe(b'<!doctype html><html><head><title>SG</title></head><body><script>parent.postMessage({type:"SG_RETURN"},location.origin)</script></body></html>','index.html')

poster_special={'foamfall':'poster-foamfall-v2.png','ben10-open-world':'poster-ben10.png'}
for item in native_games:
    name=item['id'];source=None
    web=published.get(name,{})
    if web.get('cover') and (REPO/web['cover']).is_file():source=(REPO/web['cover']).read_bytes()
    else:
        candidates=[poster_special.get(name,''),'poster-'+name+'.png','poster-'+name+'.jpg','poster-'+item['art']+'.png']
        for candidate in candidates:
            value=base_files.get('art-source/'+candidate)
            if value:source=unpack(value);break
    if source:
        picture=Image.open(io.BytesIO(source)).convert('RGB');picture.thumbnail((1200,800))
        output=io.BytesIO();picture.save(output,'WEBP',quality=78,method=5)
        files['art/'+name+'.webp']=recipe(output.getvalue(),name+'.webp')

web_games=[]
for item in native_games:
    game=dict(item);name=game['id'];web=published.get(name,{})
    entry=None;prefix=None
    if name=='alive':entry='alive/index.html';prefix='alive/'
    elif name in ('fus','gp'):entry='external/'+name+'/index.html';prefix='external/'+name+'/'
    elif web.get('play') and str(web['play']).startswith('games/'+name+'/'):
        choices=[web.get('macPlay'),'games/'+name+'/mac.html','games/'+name+'/index.html',str(web['play']).split('?')[0]]
        for candidate in choices:
            if candidate and 'published/'+candidate in files:entry='published/'+candidate;prefix='published/games/'+name+'/';break
    if not entry and 'bundled/'+name+'/index.html' in files:entry='bundled/'+name+'/index.html';prefix='bundled/'+name+'/'
    if not entry:raise RuntimeError('A listed game has no complete offline edition: '+name)
    dependencies=[path for path in files if path.startswith(prefix)]
    if prefix.startswith('published/'):
        dependencies += [path for path in files if path.startswith(('published/games/mobile/','published/phone/')) or path=='published/index.html']
        # Small common interface assets plus any explicitly referenced root artwork.
        dependencies += [path for path in files if path in {
            'published/assets/sg-logo.png','published/assets/sg-180.png','published/assets/sg-192.png',
            'published/assets/sg-512.png','published/assets/ai-chatgpt.png','published/assets/ai-claude.png'}]
        for dependency in list(dependencies):
            physical=REPO/dependency.removeprefix('published/')
            if physical.suffix.lower() not in ('.html','.js','.mjs','.css') or not physical.is_file():continue
            for link in re.findall(r'''["']((?:\.\.?/)+assets/[^"'?#<>\s]+)''',physical.read_text(errors='replace')):
                target=posixpath.normpath(posixpath.join(posixpath.dirname(dependency),link))
                if target in files:dependencies.append(target)
    art='art/'+name+'.webp'
    if art in files:dependencies.append(art)
    game.update({'name':web.get('name',game['name']),'subtitle':web.get('subtitle',game['subtitle']),
                 'description':web.get('description',game['subtitle']),'macSupported':True,
                 'iPhoneSupported':web.get('iPhoneSupported',False),'entry':entry,'files':sorted(set(dependencies))})
    if name=='alive':game.update(subtitle='LIFE SIM · OFFLINE SIMULATION',description='Explore the living island with an on-device reactive simulation. No cloud service, model download or API key is required.')
    pieces={part['sha256']:part for path in game['files'] for part in files[path]['parts']}
    game['downloadBytes']=sum(part['bytes'] for part in pieces.values())
    game['revision']=hashlib.sha256(json.dumps({'game':game,'files':{path:files[path] for path in game['files']}},sort_keys=True).encode()).hexdigest()
    web_games.append(game)

# Artwork and tiny install icons live in the shell, not in an automatic multi-gigabyte cache.
mac=REPO/'mac';mac.mkdir(exist_ok=True)
for name,size in [('sg-logo.png',180),('icon-192.png',192),('icon-512.png',512)]:
    original=REPO/'assets/sg-logo.png'
    image=Image.open(original).convert('RGBA');image.thumbnail((size,size));image.save(mac/name,optimize=True)
icon=base_files.get('art-source/ssmu-icon.png')
if icon:
    image=Image.open(io.BytesIO(unpack(icon))).convert('RGBA');image.thumbnail((64,64));image.save(mac/'ssmu-icon.png',optimize=True)
else:shutil.copyfile(mac/'sg-logo.png',mac/'ssmu-icon.png')

index={'schema':1,'nativeGames':native_games,'baseFiles':base_files,'files':files,'games':web_games}
(ASSETS/'asset-index.json').write_text(json.dumps(index,separators=(',',':')))
needed={part['path'] for value in [*base_files.values(),*files.values()] for part in value['parts']}
for path in (ASSETS/'objects').glob('*.bin'):
    if path.relative_to(ASSETS).as_posix() not in needed:path.unlink()
run('git','config','user.name','SG build',cwd=ASSETS);run('git','config','user.email','sg-build@users.noreply.github.com',cwd=ASSETS)
run('git','add','objects','asset-index.json',cwd=ASSETS)
changed=subprocess.run(['git','diff','--cached','--quiet'],cwd=ASSETS).returncode!=0
if changed or not exists:run('git','commit','-m','Publish verified offline Mac game files',cwd=ASSETS)
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ASSETS,text=True).strip()
manifest={'schema':1,'version':revision,'assetBase':f'https://raw.githubusercontent.com/itsjustblaze15-hash/SG-Game-Hub/{revision}/','files':files,'games':web_games}
(mac/'offline-manifest.json').write_text(json.dumps(manifest,separators=(',',':')))
print(json.dumps({'games':len(web_games),'virtualFiles':len(files),'compressedObjects':len(needed),'assetRevision':revision}),flush=True)
