import {createWorld, addObject, event} from '../server/simulation/world';
import {catalog} from '../server/simulation/objects';
import {createAgent, updateBody} from '../server/agents/body';
import {registerSight, visible} from '../server/simulation/perception';
import {moveBody, complete, begin, validatePhysical} from '../server/simulation/interactions';
import {updateEnvironment} from '../server/simulation/environment';
import {assessMind, obviousDecision, applyMindUpdate} from '../server/cognition/mind';
import {remember} from '../server/memory/memory';
import {daylight, terrainHeight, walkable} from '../shared/terrain';
import {decisionSchema, type World, type Agent, type Decision} from '../shared/types';

let world: World = createWorld(), running = false, saveError: string | null = null;
world.config.model = 'SG Offline';
const brain = {state:'ready',message:'Offline simulation · no connection required',models:['SG Offline'],lastDurationMs:0,requestCount:0,lastPrompt:'On-device reactive simulation',trigger:'awakening'};
const database = new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('alive-offline-worlds-v1',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('worlds',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});
async function records():Promise<World[]> {
  const db=await database;
  return new Promise((resolve,reject)=>{
    const request=db.transaction('worlds','readonly').objectStore('worlds').getAll();
    request.onsuccess=()=>resolve(request.result.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));
    request.onerror=()=>reject(request.error);
  });
}
async function save() {
  try {
    world.updatedAt=new Date().toISOString();
    const db=await database;
    await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction('worlds','readwrite');
      transaction.objectStore('worlds').put(structuredClone(world));
      transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);
    });
    saveError=null;
  } catch(error) {saveError='Your browser could not save this world. Free some storage and try Save again.';throw error;}
}
const initialized=(async()=>{
  const saved=await records();
  if(saved[0])world=saved[0];
  world.config.provider='local';world.config.model='SG Offline';
  for(const agent of world.agents)assessMind(world,agent);
})();
function decision(agent:Agent, action:Decision['action'], targetId:string|null=null, position:Decision['position']=null):Decision {
  return decisionSchema.parse({intent:'Explore the island and respond to nearby needs',action,targetId,position,secondaryId:null,
    shortReason:'Chosen by the on-device offline simulation.',confidence:.8,emotion:'curious',name:null,hypothesis:null,preference:null,speech:null});
}
function choose(agent:Agent):Decision {
  const immediate=obviousDecision(world,agent);
  if(immediate)return immediate;
  const seen=visible(world,agent);
  if(agent.trigger.startsWith('Observer said:')){
    const result=decision(agent,'speak');result.speech='I heard you. I am exploring the island and learning from what I can sense.';return result;
  }
  const unknown=seen.find(object=>!agent.memories.some(memory=>memory.relatedObjects.includes(object.id)&&memory.tags.includes('inspect')));
  if(unknown)return decision(agent,'inspect',unknown.id);
  const untouched=seen.find(object=>!agent.knowledge[object.id]?.properties.some(value=>value.startsWith('Contact:')));
  if(untouched)return decision(agent,'touch',untouched.id);
  for(let attempt=0;attempt<16;attempt++){
    const angle=(world.time*.031+world.agents.indexOf(agent)*.9+attempt*.73);
    const position={x:agent.position.x+Math.cos(angle)*(60+attempt*5),y:agent.position.y+Math.sin(angle)*(60+attempt*5)};
    if(walkable(world,position))return decision(agent,'move_to',null,position);
  }
  return decision(agent,'observe');
}
let previous=Date.now(),started=false;
initialized.then(()=>started=true);
setInterval(()=>{
  const now=Date.now(),dt=Math.min(.2,(now-previous)/1000)*(world.config.speed||1);previous=now;
  if(!started||!running)return;
  const light=daylight(world).light;world.time+=dt;
  for(const agent of world.agents){
    if(agent.health<=0)continue;
    updateEnvironment(world,agent,dt,light);updateBody(agent,dt);registerSight(world,agent);
    if(agent.path.length)moveBody(world,agent,dt);
    else if(agent.pending){agent.actionRemaining-=dt;if(agent.actionRemaining<=0)complete(world,agent);}
    if(agent.decisionDue&&!agent.pending&&!agent.path.length){
      try{
        const next=choose(agent);validatePhysical(world,agent,next);applyMindUpdate(world,agent,next);begin(world,agent,next);
        agent.decisions.push({...next,time:world.time,durationMs:0});if(agent.decisions.length>100)agent.decisions.shift();brain.requestCount++;
      }catch{
        try{begin(world,agent,decision(agent,'observe'));}catch{agent.decisionDue=false;}
      }
    }
  }
  if(world.agents.every(agent=>agent.health<=0))running=false;
},50);
setInterval(()=>{if(started)void save().catch(()=>{});},15000);
window.addEventListener('pagehide',()=>{void save().catch(()=>{});});
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.data?.type==='SG_PAUSE'){running=false;void save().catch(()=>{});}});

export async function offlineAPI(path:string, body:any, method:string) {
  await initialized;
  if(path==='/state')return structuredClone({world,running,brain,catalog,saveError,apiKeyConfigured:false});
  if(path==='/worlds'&&method==='GET')return (await records()).map(saved=>({...saved,beings:saved.agents.length,provider:'local'}));
  if(path==='/brain/check')return brain;
  if(path==='/brain/models')return {models:['SG Offline'],message:'The offline simulation is included. No model download is required.'};
  if(path==='/settings'){
    world.config={...world.config,...body,provider:'local',model:'SG Offline'};await save();return {ok:true};
  }
  if(path==='/control'){
    if(body.action==='save')await save();else running=body.action==='play';return {ok:true};
  }
  if(path==='/worlds'&&method==='POST'){
    running=false;await save();world=createWorld(body?.seed,body?.name,world.config);
    for(const agent of world.agents)assessMind(world,agent);await save();return {id:world.id};
  }
  const load=/^\/worlds\/([^/]+)\/load$/.exec(path);
  if(load){
    const selected=(await records()).find(saved=>saved.id===load[1]);if(!selected)throw Error('World not found.');
    running=false;await save();world=selected;for(const agent of world.agents)assessMind(world,agent);return {ok:true};
  }
  const remove=/^\/worlds\/([^/]+)$/.exec(path);
  if(remove&&method==='DELETE'){
    const db=await database;await new Promise<void>((resolve,reject)=>{
      const transaction=db.transaction('worlds','readwrite');transaction.objectStore('worlds').delete(remove[1]);
      transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);
    });
    if(world.id===remove[1]){running=false;world=createWorld(undefined,undefined,world.config);}
    return {ok:true};
  }
  if(path==='/objects'){
    const placed=addObject(world,body.type,{x:Number(body.x),y:Number(body.y)});event(world,'observer',`Observer placed ${catalog[body.type].label}.`);return {id:placed.id};
  }
  if(path==='/chat'){
    const agent=world.agents.find(agent=>agent.id===(body.agentId||world.agents[0].id));if(!agent)throw Error('Being not found.');
    const text=String(body.text||'').trim().slice(0,400);if(!text)throw Error('Type a message first.');
    remember(world,agent,`The observer said: “${text}”`,undefined,.15,['speech','observer'],{kind:'social',source:'observer',importance:.8});
    agent.trigger=`Observer said: ${text}`;agent.decisionDue=true;event(world,'speech',`Observer → ${agent.name}: “${text}”`);running=true;return {ok:true,running};
  }
  if(path==='/agents'){
    if(world.agents.length>=12)throw Error('The island supports up to 12 beings.');
    const agent=createAgent(String(body.name||'Pip').slice(0,24),1,body.personality||'curious',body.color||'#e5e4cf');
    const origin=world.agents[0].position;
    for(let index=0;index<24;index++){
      const point={x:origin.x+Math.cos(index*Math.PI/12)*(65+index*3),y:origin.y+Math.sin(index*Math.PI/12)*(65+index*3)};
      if(walkable(world,point)){agent.position=point;break;}
    }
    agent.elevation=terrainHeight(world,agent.position.x,agent.position.y);world.agents.push(agent);assessMind(world,agent);
    event(world,'arrival',`${agent.name} awakened on the island.`);return {id:agent.id};
  }
  if(path==='/time'){
    const sky=daylight(world);if(body.dayLength)world.environment.dayLength=Number(body.dayLength);
    world.environment.hourOffset=(sky.day-1)*24+Number(body.hour??sky.hour)-world.time/world.environment.dayLength*24;
    await save();return {ok:true};
  }
  throw Error('This action is not available in the offline edition.');
}
