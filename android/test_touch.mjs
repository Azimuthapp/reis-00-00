// Exercise the actual web assets in the APK with Chromium's multitouch input.
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const folder = mkdtempSync(path.join(tmpdir(), 'azimuth-touch-'));
const apk = process.argv[2] || fileURLToPath(new URL('../Azimuth-Games-Reis-00-00-test.apk', import.meta.url));
execFileSync('python',['-c','import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); z.extractall(sys.argv[2], [n for n in z.namelist() if n.startswith("assets/")])',apk,folder]);
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless','--remote-debugging-port=0','--no-first-run','--disable-extensions','--disable-background-networking',
   '--user-data-dir='+path.join(folder,'profile'),'about:blank'],{stdio:'ignore',windowsHide:true});
let nextId = 0, sessionId, endpoint;
const waiting = new Map(), errors = [];
for (let i=0;i<100;i++) {
  try {
    const [port,route] = readFileSync(path.join(folder,'profile','DevToolsActivePort'),'utf8').trim().split(/\r?\n/);
    endpoint = 'ws://127.0.0.1:'+port+route; break;
  } catch { await delay(100); }
}
assert.ok(endpoint,'Chrome did not start');
const socket = new WebSocket(endpoint);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
socket.onmessage = ({data}) => {
  const message=JSON.parse(data);
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  waiting.get(message.id)?.(message);
};
async function cdp(method,params={},session=sessionId) {
  const id = ++nextId;
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => {waiting.delete(id); reject(Error('Timed out: '+method));},10000);
    waiting.set(id, msg => {
      clearTimeout(timer); waiting.delete(id);
      if(msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
    });
    socket.send(JSON.stringify({id,method,params,sessionId:session||undefined}));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function until(expression) {
  for (let i=0;i<120;i++) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw Error('Condition failed: '+expression+' '+JSON.stringify(await evaluate("({mode:game.mode,flight:game.jetHeld,gun:game.fight?.keyboard,rocket:game.fight?.reload,held:[...document.querySelectorAll('.held')].map(b=>b.id)})"))+' '+errors);
}
async function point(id, finger=1) {
  const [x,y] = await evaluate("(()=>{const e=document.getElementById("+JSON.stringify(id)+");e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
  return {x,y,id:finger};
}
const touch = (type,touchPoints) => cdp('Input.dispatchTouchEvent',{type,touchPoints});
async function tap(id) {
  await touch('touchStart',[await point(id)]); await touch('touchEnd',[]);
}
try {
  const target = (await cdp('Target.getTargets')).targetInfos.find(t=>t.type==='page');
  ({sessionId} = await cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true}));
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:740,height:360,deviceScaleFactor:2,mobile:true});
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await cdp('Page.navigate',{url:pathToFileURL(path.join(folder,'assets/index.html')).href});
  await until("document.querySelector('.coverArt')?.naturalWidth>0 && !document.getElementById('launchScreen').hidden");
  await until("$('studioIntro').classList.contains('assembled') && !$('studioIntro').hidden && $('studioParticles').width>1");
  await until("document.getElementById('action')?.disabled===false");
  assert.equal(await evaluate("$('studioIntro').hidden && $('launchScreen').hidden"),true);
  assert.equal(await evaluate('touchLayout.matches'),true);
  await evaluate(`const originalConnect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(node,...rest){
      if(node===this.context.destination){
        window.mixMeter=this.context.createAnalyser();
        originalConnect.call(this,window.mixMeter);
      }
      return originalConnect.call(this,node,...rest);
    }`);
  await tap('action'); await until("$('atlas').open");
  await tap('launchPort'); await until("game.mode==='play' && game.fight.open");
  await until("window.mixMeter && (()=>{const a=new Float32Array(mixMeter.fftSize);mixMeter.getFloatTimeDomainData(a);return a.some(v=>Math.abs(v)>.001)})()");
  const center=await point('helmPad',1), gun=await point('gunPad',2);
  const flight={...center,y:center.y-33};
  await touch('touchStart',[center]); await touch('touchMove',[flight]); await touch('touchStart',[flight,gun]);
  await until('game.jetHeld && game.fight.stickFire && game.lift>0 && game.jetFuel<100');
  const raisedGun={...gun,x:gun.x+18,y:gun.y-32};
  await touch('touchMove',[flight,raisedGun]); await until('game.jetHeld && game.fight.stickFire && game.fight.angle>.7');
  const angle=await evaluate('game.fight.angle');
  await touch('touchEnd',[flight]); await until('!game.jetHeld && game.fight.stickFire');
  assert.equal(await evaluate('game.fight.angle'),angle);
  await touch('touchEnd',[]); await until('!game.fight.stickFire');
  await tap('ammoPad'); await until("game.fight.ammo===1 && $('ammoPad').textContent==='Веер'");
  await tap('ammoPad'); await until("game.fight.ammo===2 && $('ammoPad').textContent==='Комета'");
  await touch('touchStart',[center]); await touch('touchMove',[{...center,x:center.x+32}]); await until('game.boost>0'); await touch('touchEnd',[]);
  await tap('hornPad'); await until('game.fight.horn>0');
  await touch('touchStart',[center]); await touch('touchMove',[{...center,x:center.x-32}]); await until('game.braking');
  await touch('touchCancel',[]); await until('!game.braking');
  const launcher=await point('rocketPad');
  await touch('touchStart',[launcher]); await until("$('rocketPad').getAttribute('aria-pressed')==='true'");
  // Seed a stationary target to make the aiming assertion independent of desktop rendering speed.
  const aim={id:1,x:490,y:180};
  await evaluate("game.fight.foes.push({...art.aim(490,180),kind:'drone',hp:30,max:30,r:35,age:0,wait:9,home:art.aim(490,180).y,sprite:0})");
  await touch('touchMove',[aim]); await until('!!game.fight.rocketAim'); await touch('touchEnd',[]);
  await until("game.fight.reload>0 && $('rocketPad').getAttribute('aria-pressed')==='false'");
  await evaluate("game.objects.unshift({type:'dock',at:game.distance+780,name:'Маяк проверки'})");
  await until("!$('delivery').hidden");
  await touch('touchStart',[gun]);
  const star=await point('delivery',3);
  await touch('touchStart',[gun,star]); await until("game.lights===1 && game.fight.stickFire && $('delivery').hidden");
  await touch('touchEnd',[]);
  await tap('pause'); await until("game.mode==='pause'");
  await tap('action'); await until("game.mode==='play' && !game.jetHeld && !game.braking");
  assert.equal(await evaluate("gameBack() && game.mode==='pause'"),true);
  assert.equal(await evaluate("shipyard.buy('hull')"),true);
  await cdp('Page.reload');
  await until("typeof loaded!=='undefined' && loaded && game.mode==='menu'");
  assert.equal(await evaluate("shipyard.read().ranks.hull"),1);
  assert.equal(await evaluate("Array.from({length:100},(_,i)=>voyages.plan(i)).every((p,i)=>p.port===i && p.size>0 && p.objects.length>0)"),true);
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1200,height:720,deviceScaleFactor:1,mobile:false});
  await until("!touchLayout.matches && getComputedStyle($('touchDeck')).display==='none'");
  await evaluate("$('action').click();$('launchPort').click()");
  await until("game.mode==='play' && game.fight.open");
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:700,y:300,button:'left',buttons:1,clickCount:1});
  await until('game.fight.mouse');
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:700,y:300,button:'left',buttons:0,clickCount:1});
  await until('!game.fight.mouse');
  assert.deepEqual(errors,[]);
  console.log('PASS: offline menu, atlas, play, multi-touch flight + gun, independent release, boost, horn, brake cancel, targeted rocket, delivery, pause/resume/back, upgrade persistence, 100 route plans, desktop gun');
} finally {
  await cdp('Browser.close',{},null).catch(()=>{});
  socket.close();
  await Promise.race([new Promise(r=>browser.once('exit',r)),delay(1500)]);
  try { rmSync(folder,{recursive:true,force:true,maxRetries:2,retryDelay:300}); } catch { /* A browser background process can briefly retain its temporary profile. */ }
}
