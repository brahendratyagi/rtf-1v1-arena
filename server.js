const express=require('express');const http=require('http');const {Server}=require('socket.io');const path=require('path');const crypto=require('crypto');
const app=express();const server=http.createServer(app);// v13 connection fix: ping dheere+timeout lamba (mobile/Railway proxy par galat drop na ho),
// connectionStateRecovery: 30s ke andar reconnect par wahi socket id/room wapas mil jata hai
const io=new Server(server,{pingInterval:10000,pingTimeout:30000,transports:['websocket','polling'],
 connectionStateRecovery:{maxDisconnectionDuration:60000,skipMiddlewares:true}});
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(req,res)=>res.json({status:'ok',game:'rtf-1v1-arena',version:15}));
// v15 FF research damage (base stats, sources me thoda farak hai): M500 67/5, Desert Eagle 90/7,
// AC80 71/10 (lagatar dusri hit par +20 bonus, FF additional-damage trait), AWM 150/5 (kuch source 90 kehte hain).
// Headshot har gun 200 = ek goli kill (user rule). Body damage ab FF jaisa zyada hai, purana 20-25 rule gaya.
const WEAPONS={
 revolver:{name:'M500',dmg:67,head:200,rate:650,mag:5,reload:1700},
 pistol:{name:'Desert Eagle',dmg:90,head:200,rate:350,mag:7,reload:1100},
 rifle:{name:'AC80',dmg:71,head:200,rate:450,mag:10,reload:1500},
 awm:{name:'AWM',dmg:150,head:200,rate:1600,mag:5,reload:2600}};
const rooms=new Map();
function code(){let c;do{c=String(Math.floor(100000+Math.random()*900000))}while(rooms.has(c));return c}
const SPAWNS=[{x:8,z:24,yaw:0.32},{x:-8,z:-24,yaw:Math.PI+0.32}];
// Static map obstacles {x,z,hw,hd} — client ke colliders se exact match (container/crate/ramp/platform/barrel)
const OBSTACLES=[ // h = unchai (goli raycast ke liye, client colliders se match)
 {x:-16,z:-14,hw:4.5,hd:1.6,h:5.44},{x:16,z:-14,hw:4.5,hd:1.6,h:2.72},{x:-16,z:14,hw:4.5,hd:1.6,h:2.72},{x:16,z:14,hw:4.5,hd:1.6,h:5.44},
 {x:0,z:-22,hw:1.6,hd:4.5,h:2.72},{x:0,z:22,hw:1.6,hd:4.5,h:2.72},{x:-24,z:0,hw:1.6,hd:4.5,h:2.72},{x:24,z:0,hw:1.6,hd:4.5,h:2.72},
 {x:-8,z:-6,hw:1.2,hd:1.2,h:4.9},{x:8,z:-6,hw:1.2,hd:1.2,h:4.9},{x:-8,z:6,hw:1.2,hd:1.2,h:4.9},{x:8,z:6,hw:1.2,hd:1.2,h:4.9},
 {x:0,z:-11,hw:1.2,hd:1.2,h:4.9},{x:0,z:11,hw:1.2,hd:1.2,h:4.9},{x:-20,z:-20,hw:1.2,hd:1.2,h:4.9},{x:20,z:20,hw:1.2,hd:1.2,h:4.9},
 {x:20,z:-20,hw:1.2,hd:1.2,h:4.9},{x:-20,z:20,hw:1.2,hd:1.2,h:4.9},{x:0,z:0,hw:1.2,hd:1.2,h:4.9},
 {x:-17.4,z:0,hw:2.5,hd:2,h:2.5},{x:17.4,z:0,hw:2.5,hd:2,h:2.5},{x:-13,z:0,hw:2.5,hd:3.5,h:2.5},{x:13,z:0,hw:2.5,hd:3.5,h:2.5},
 {x:-4,z:-16,hw:0.75,hd:0.75,h:1.9},{x:4,z:16,hw:0.75,hd:0.75,h:1.9},{x:-4,z:16,hw:0.75,hd:0.75,h:1.9},{x:4,z:-16,hw:0.75,hd:0.75,h:1.9}];
const ARENA_WALLS=[{x:0,z:-32,hw:32,hd:0.5,h:9},{x:0,z:32,hw:32,hd:0.5,h:9},
 {x:-32,z:0,hw:0.5,hd:32,h:9},{x:32,z:0,hw:0.5,hd:32,h:9}]; // sirf goli raycast ke liye
const PR=0.42; // character radius
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function hitsBox(x,z,o){const cx=clamp(x,o.x-o.hw,o.x+o.hw),cz=clamp(z,o.z-o.hd,o.z+o.hd);
 return (x-cx)*(x-cx)+(z-cz)*(z-cz)<(PR-0.002)*(PR-0.002)}
function glooLocal(x,z,w){const ax=Math.cos(w.yaw),az=-Math.sin(w.yaw),nx=-Math.sin(w.yaw),nz=-Math.cos(w.yaw);
 const dx=x-w.x,dz=z-w.z;return {u:dx*ax+dz*az,v:dx*nx+dz*nz,ax,az,nx,nz}}
function hitsGloo(x,z,w){const l=glooLocal(x,z,w);const cu=clamp(l.u,-2.6,2.6),cv=clamp(l.v,-0.2,0.2);
 return (l.u-cu)*(l.u-cu)+(l.v-cv)*(l.v-cv)<(PR-0.002)*(PR-0.002)}
function hitsAny(x,z,walls){for(const o of OBSTACLES)if(hitsBox(x,z,o))return true;
 for(const w of walls)if(hitsGloo(x,z,w))return true;return false}
// Agar character kisi geometry ke andar phans gaya ho to sabse paas wale kinare se bahar dhakelo
function depenetrate(p,walls){for(let iter=0;iter<3;iter++){let moved=false;
  for(const o of OBSTACLES){if(!hitsBox(p.x,p.z,o))continue;moved=true;
   const cx=clamp(p.x,o.x-o.hw,o.x+o.hw),cz=clamp(p.z,o.z-o.hd,o.z+o.hd);
   if(cx===p.x&&cz===p.z){const px=o.hw+PR-Math.abs(p.x-o.x),pz=o.hd+PR-Math.abs(p.z-o.z);
    if(px<pz)p.x=o.x+Math.sign(p.x-o.x||1)*(o.hw+PR);else p.z=o.z+Math.sign(p.z-o.z||1)*(o.hd+PR)}
   else{const dx=p.x-cx,dz=p.z-cz,d=Math.hypot(dx,dz)||1;p.x=cx+dx/d*PR;p.z=cz+dz/d*PR}}
  for(const w of walls){if(!hitsGloo(p.x,p.z,w))continue;moved=true;const l=glooLocal(p.x,p.z,w);
   let u=l.u,v=l.v;const cu=clamp(u,-2.6,2.6),cv=clamp(v,-0.2,0.2);
   if(cu===u&&cv===v){const pu=2.6+PR-Math.abs(u),pv=0.2+PR-Math.abs(v);
    if(pu<pv)u=Math.sign(u||1)*(2.6+PR);else v=Math.sign(v||1)*(0.2+PR)}
   else{const du=u-cu,dv=v-cv,d=Math.hypot(du,dv)||1;u=cu+du/d*PR;v=cv+dv/d*PR}
   p.x=w.x+u*l.ax+v*l.nx;p.z=w.z+u*l.az+v*l.nz}
  if(!moved)break}
 p.x=clamp(p.x,-30,30);p.z=clamp(p.z,-30,30)}
function newPlayer(id,name,i){return {id,token:crypto.randomUUID(),name:(name||('Player '+(i+1))).slice(0,16),ready:false,score:0,hp:200,x:SPAWNS[i].x,z:SPAWNS[i].z,yaw:SPAWNS[i].yaw,alive:true,gloo:3,glooEquipped:false,crouch:false,sprinting:false,autoRun:false,autoRunOffAt:0,stamina:100,weapon:'rifle',ammo:{revolver:5,pistol:7,rifle:10,awm:5},reloadingUntil:0,lastShot:0}}
const r3=v=>Math.round(v*1000)/1000;
function pub(r){const win=r.state==='finished'&&r.players.length?r.players.reduce((a,b)=>a.score>b.score?a:b):null;
 return {code:r.code,state:r.state,round:r.round,target:r.target,winnerId:win?win.id:null,winnerName:win?win.name:null,
 walls:r.walls.map(w=>({x:r3(w.x),z:r3(w.z),yaw:r3(w.yaw),owner:w.owner})),
 timeLeft:r.roundEndsAt?Math.max(0,Math.ceil((r.roundEndsAt-Date.now())/1000)):100,roundEndsAt:r.roundEndsAt||0,serverNow:Date.now(),
 players:r.players.map(p=>({id:p.id,name:p.name,ready:p.ready,score:p.score,hp:p.hp,x:r3(p.x),z:r3(p.z),yaw:r3(p.yaw),alive:p.alive,gloo:p.gloo,glooEquipped:!!p.glooEquipped,crouch:p.crouch,sprinting:p.sprinting,autoRun:!!p.autoRun,stamina:Math.round(p.stamina),weapon:p.weapon,ammo:p.ammo[p.weapon],mag:WEAPONS[p.weapon].mag,reloading:Date.now()<p.reloadingUntil}))}}
function emit(r){io.to(r.code).emit('room',pub(r))}
function joinedPayload(r,socket){const p=r.players.find(x=>x.id===socket.id);return {code:r.code,you:socket.id,token:p?p.token:''}}
function clearRoomTimers(r){if(r.countdownIv){clearInterval(r.countdownIv);r.countdownIv=null}
 if(r.betweenTo){clearTimeout(r.betweenTo);r.betweenTo=null}}
// Match saaf khatm: timers band, score payload me bhej kar lobby reset (freeze nahi hoga)
function endMatch(r,reason,winner,left){clearRoomTimers(r);if(r.graceTo){clearTimeout(r.graceTo);r.graceTo=null}r.players.forEach(p=>p.disconnectedAt=0);
 const scores=r.players.map(p=>({name:p.name,score:p.score}));
 if(left&&!scores.some(x=>x.name===left.name))scores.push({name:left.name,score:left.score});
 r.state='lobby';r.round=1;r.walls=[];r.roundEndsAt=0;
 r.players.forEach(p=>{p.ready=false;p.score=0;p.hp=200;p.alive=true;p.autoRun=false;p.sprinting=false;p.crouch=false;p.glooEquipped=false});
 io.to(r.code).emit('matchEnd',{reason:reason||'ended',winner:winner?winner.name:null,scores});
 emit(r)}
function reset(r){const s=SPAWNS;
 r.players.forEach((p,i)=>{p.x=s[i].x;p.z=s[i].z;p.yaw=s[i].yaw;p.hp=200;p.alive=true;p.gloo=3;p.glooEquipped=false;p.crouch=false;p.sprinting=false;p.autoRun=false;p.stamina=100;p.weapon='rifle';p.lastShot=0;p.ammo={revolver:5,pistol:7,rifle:10,awm:5};p.reloadingUntil=0});
 r.walls=[];r.roundEndsAt=Date.now()+100000}
function segBlock(x1,z1,x2,z2,w){const wx=Math.cos(w.yaw),wz=-Math.sin(w.yaw);
 const ax=w.x-wx*2.6,az=w.z-wz*2.6,bx=w.x+wx*2.6,bz=w.z+wz*2.6;
 const d=(x2-x1)*(bz-az)-(z2-z1)*(bx-ax);if(!d)return false;
 const t=((ax-x1)*(bz-az)-(az-z1)*(bx-ax))/d;const u=((ax-x1)*(z2-z1)-(az-z1)*(x2-x1))/d;
 return t>0&&t<1&&u>0&&u<1}
// Goli diwaar/container/crate/gloo ke paar NA mare: asli shot ray par pehle obstacle check
function shotBlocked(p,t,shotYaw,shotPitch,walls,org){
 const fx=-Math.sin(shotYaw),fz=-Math.cos(shotYaw),eyeY=org?org.y:1.62,dy=Math.tan(shotPitch);
 const ox=org?org.x:p.x,oz=org?org.z:p.z;
 const tProj=(t.x-ox)*fx+(t.z-oz)*fz; // bande tak ray par doori (camera origin se)
 if(tProj<=0)return null;
 const limit=tProj-0.25; // bande ke shareer ki motai tak chhoot
 let best=null;
 const testBox=(cx,cz,hw,hd,h,rotYaw)=>{
  let ox2=ox-cx,oz2=oz-cz,dx=fx,dz=fz;
  if(rotYaw){const ax=Math.cos(rotYaw),az=-Math.sin(rotYaw),nx=-Math.sin(rotYaw),nz=-Math.cos(rotYaw);
   const lox=ox2*ax+oz2*az,loz=ox2*nx+oz2*nz,ldx=dx*ax+dz*az,ldz=dx*nx+dz*nz;ox2=lox;oz2=loz;dx=ldx;dz=ldz}
  let sMin=0,sMax=limit;
  const slab=(o,d,half)=>{if(Math.abs(d)<1e-9)return o>=-half&&o<=half;
   let a=(-half-o)/d,b=(half-o)/d;if(a>b){const tt=a;a=b;b=tt}
   sMin=Math.max(sMin,a);sMax=Math.min(sMax,b);return sMin<=sMax};
  if(!slab(ox2,dx,hw)||!slab(oz2,dz,hd))return;
  if(sMax<=0.05)return; // apne pairon ke paas wali cheez goli na roke
  const y1=eyeY+dy*Math.max(0,sMin),y2=eyeY+dy*sMax;
  if(Math.min(y1,y2)<h&&Math.max(y1,y2)>0){ // goli ki unchai obstacle ke andar se guzarti hai
   const s=Math.max(0.05,sMin);if(!best||s<best.s)best={s,x:ox+fx*s,z:oz+fz*s,y:eyeY+dy*s}}};
 for(const o of OBSTACLES)testBox(o.x,o.z,o.hw,o.hd,o.h,0);
 for(const o of ARENA_WALLS)testBox(o.x,o.z,o.hw,o.hd,o.h,0);
 for(const w of walls)testBox(w.x,w.z,2.6,0.2,3.1,w.yaw); // gloo slab bhi roke
 return best}
function placeGloo(r,p){if(p.gloo<=0)return false;p.gloo--;p.glooEquipped=false;
 const fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw);
 const wall={x:clamp(p.x+fx*2.4,-30,30),z:clamp(p.z+fz*2.4,-30,30),yaw:p.yaw,owner:p.id};
 r.walls.push(wall);io.to(r.code).emit('glooPlaced',{id:p.id,x:wall.x,z:wall.z});emit(r);return true}
function endRound(r,winner,headshot,reason){if(r.state!=='playing')return;
 if(r.players.length<2){endMatch(r,'disconnect',r.players[0]);return}
 if(winner){winner.score++;io.to(r.code).emit('kill',{killer:winner.name,victim:r.players.find(p=>p!==winner)?.name,headshot:!!headshot,weapon:winner.weapon,reason:reason||'kill'})}
 io.to(r.code).emit('roundEnd',{winner:winner?winner.name:null,winnerId:winner?winner.id:null,finished:!!(winner&&winner.score>=r.target),headshot:!!headshot,reason:reason||'kill'});
 if(winner&&winner.score>=r.target){r.state='finished'}
 else{r.state='between';clearRoomTimers(r);
  r.betweenTo=setTimeout(()=>{r.betweenTo=null;if(rooms.get(r.code)!==r||r.state!=='between')return;
   if(r.players.length<2){endMatch(r,'disconnect',r.players[0]);return}
   r.round++;reset(r);r.state='playing';emit(r)},2600)}
 emit(r)}
function startReload(r,p){const w=WEAPONS[p.weapon];if(Date.now()<p.reloadingUntil||p.ammo[p.weapon]>=w.mag)return;
 p.reloadingUntil=Date.now()+w.reload;io.to(r.code).emit('reloadStart',{id:p.id,weapon:p.weapon,ms:w.reload});
 setTimeout(()=>{p.ammo[p.weapon]=w.mag;if(rooms.get(r.code)===r)emit(r)},w.reload)}
io.on('connection',socket=>{
 const room=()=>rooms.get(socket.data.code);
 const detach=()=>{const r=room();if(!r)return;const was=r.state;const left=r.players.find(p=>p.id===socket.id);
  r.players=r.players.filter(p=>p.id!==socket.id);socket.leave(r.code);socket.data.code=null;
  if(!r.players.length){clearRoomTimers(r);rooms.delete(r.code)}
  else if(was==='lobby'){r.players.forEach(p=>p.ready=false);emit(r)}
  else endMatch(r,'disconnect',r.players[0],left)};
 const me=()=>{const r=room();return r&&r.players.find(p=>p.id===socket.id)};
 socket.on('create',({name})=>{detach();const c=code();const r={code:c,state:'lobby',round:1,target:5,walls:[],roundEndsAt:0,players:[newPlayer(socket.id,name,0)]};rooms.set(c,r);socket.join(c);socket.data.code=c;socket.emit('joined',joinedPayload(r,socket));emit(r)});
 socket.on('join',({name,code:c})=>{detach();const r=rooms.get(String(c||'').trim());if(!r)return socket.emit('err','Room nahi mila. Code check karo.');if(r.players.length>=2)return socket.emit('err','Room full hai (2/2).');
  if(r.state!=='lobby')return socket.emit('err','Match chal raha hai, khatm hone par join karo.');
  r.players.push(newPlayer(socket.id,name,1));socket.join(r.code);socket.data.code=r.code;socket.emit('joined',joinedPayload(r,socket));emit(r)});
 socket.on('ready',()=>{const r=room();if(!r||r.state!=='lobby')return;const p=me();if(p)p.ready=!p.ready;emit(r);
  if(r.players.length===2&&r.players.every(x=>x.ready)){r.state='countdown';r.roundEndsAt=Date.now()+2400+100000;emit(r);let n=3;
   clearRoomTimers(r);
   r.countdownIv=setInterval(()=>{if(rooms.get(r.code)!==r||r.state!=='countdown'||r.players.length<2){clearRoomTimers(r);
      if(rooms.get(r.code)===r&&r.players.length===1&&r.state==='countdown')endMatch(r,'disconnect',r.players[0]);return}
     io.to(r.code).emit('count',n);n--;
     if(n<0){clearRoomTimers(r);reset(r);r.state='playing';emit(r)}},800)}});
 socket.on('move',d=>{const r=room();if(!r||r.state!=='playing')return;const p=me();if(!p||!p.alive)return;
  p.crouch=!!d.crouch;if(typeof d.yaw==='number')p.yaw=d.yaw;
  p.autoRun=!!d.autoRun&&!p.crouch&&Date.now()-(p.autoRunOffAt||0)>350; // fire ke turant baad purana move packet auto-run wapas on na kare
  if(p.autoRun){d.dx=-Math.sin(p.yaw);d.dz=-Math.cos(p.yaw)} // auto-run: aim direction me apne aap bhago
  const mag=Math.hypot(d.dx||0,d.dz||0);if(mag>1){d.dx/=mag;d.dz/=mag}
  const wantSprint=(!!d.sprint||p.autoRun)&&mag>0.3&&!p.crouch;
  p.sprinting=wantSprint&&(p.autoRun||p.stamina>1);
  if(p.sprinting)p.stamina=Math.max(0,p.stamina-(p.autoRun?0.28:0.56));else p.stamina=Math.min(100,p.stamina+0.37);
  const step=(p.crouch?0.15:(p.sprinting?(p.stamina>1?0.5:0.36):0.31))*0.66;
  depenetrate(p,r.walls);
  // Axis-separated substeps: takrane par side slide hoga, seedha takraye to ruk jayega, andar kabhi nahi ghusega
  const sub=Math.max(1,Math.ceil(step/0.07)),sx=(d.dx||0)*step/sub,sz=(d.dz||0)*step/sub;
  for(let i=0;i<sub;i++){
   const nx=clamp(p.x+sx,-30,30);if(!hitsAny(nx,p.z,r.walls))p.x=nx;
   const nz=clamp(p.z+sz,-30,30);if(!hitsAny(p.x,nz,r.walls))p.z=nz}
  depenetrate(p,r.walls)});
 socket.on('switch',({weapon})=>{const r=room(),p=me();if(!r||!p||!WEAPONS[weapon])return;p.weapon=weapon;p.glooEquipped=false;p.reloadingUntil=0;p.lastShot=0;emit(r)});
 socket.on('reload',()=>{const r=room(),p=me();if(r&&p&&r.state==='playing')startReload(r,p)});
 // GLOO pehle click = hath me (equip), dobara click = cancel/gun wapas; FIRE dabane par jagah par lagta hai
 socket.on('glooEquip',()=>{const r=room();if(!r||r.state!=='playing')return;const p=me();if(!p||!p.alive)return;
  if(p.glooEquipped)p.glooEquipped=false;else if(p.gloo>0)p.glooEquipped=true;else return;
  io.to(r.code).emit('glooEquipped',{id:p.id,equipped:p.glooEquipped,gloo:p.gloo});emit(r)});
 socket.on('gloo',()=>{const r=room();if(!r||r.state!=='playing')return;const p=me();if(!p||!p.alive)return;
  if(p.glooEquipped){placeGloo(r,p);return} // purana client: dusra click = lagao
  if(p.gloo>0){p.glooEquipped=true;io.to(r.code).emit('glooEquipped',{id:p.id,equipped:true,gloo:p.gloo});emit(r)}});
 socket.on('shoot',d=>{const r=room();if(!r||r.state!=='playing'||r.pausedAt)return; // dost disconnect hai to goli nahi, match pause
  const p=me();const t=r.players.find(x=>x.id!==socket.id);if(!p||!t||!p.alive||!t.alive)return;
  const w=WEAPONS[p.weapon];const now=Date.now();
  p.autoRun=false;p.sprinting=false;p.autoRunOffAt=now; // fire karte hi auto-run band
  if(typeof d.yaw==='number')p.yaw=d.yaw;
  if(p.glooEquipped){placeGloo(r,p);return} // gloo hath me hai to FIRE = gloo lagao, goli nahi chalegi
  io.to(r.code).emit('state',pub(r)); // button ka rang server state se turant sync
  if(now<p.reloadingUntil)return;
  if(p.ammo[p.weapon]<=0){startReload(r,p);emit(r);return}
  if(now-p.lastShot<w.rate)return;p.lastShot=now;p.ammo[p.weapon]--;if(typeof d.yaw==='number')p.yaw=d.yaw;
  const shotYaw=typeof d.yaw==='number'?d.yaw:p.yaw;
  const shotPitch=typeof d.pitch==='number'?clamp(d.pitch,-0.7,0.7):-0.02; // elevation rad; purane client ke liye body aim
  io.to(r.code).emit('shot',{from:p.id,x:p.x,z:p.z,yaw:shotYaw,weapon:p.weapon,ammo:p.ammo[p.weapon]});
  if(p.ammo[p.weapon]<=0)startReload(r,p);
  // v15 AIM SYNC: goli CAMERA ray se chalti hai (jo crosshair me dikhe wahi lage).
  // Client camera origin bhejta hai; server check karta hai origin bande ke paas hi ho (8.5 unit), warna eye origin.
  let org={x:p.x,y:1.62,z:p.z};
  if([d.ox,d.oy,d.oz].every(v=>typeof v==='number'&&isFinite(v))&&Math.hypot(d.ox-p.x,d.oz-p.z)<=8.5&&d.oy>=0.4&&d.oy<=5.5)
   org={x:d.ox,y:d.oy,z:d.oz};
  const dx=t.x-org.x,dz=t.z-org.z,dist=Math.hypot(dx,dz);if(dist>85)return;
  const fx=-Math.sin(shotYaw),fz=-Math.cos(shotYaw);
  // v13 HIT ZONE poori body: goli bande ke plane par kahan lagi (side offset + unchai) wahi hisaab.
  // Pair/baanh/kandha/pet/sir — sab par damage. Headshot SIRF bilkul head box (0.5x0.54) ke andar.
  const tProj=dx*fx+dz*fz;if(tProj<=0)return;               // banda peeche hai to miss
  const lat=dx*Math.cos(shotYaw)-dz*Math.sin(shotYaw);       // crosshair se side kitna hata
  const yHit=org.y+Math.tan(shotPitch)*tProj;                 // bande par goli ki unchai (camera ray)
  const headY=t.crouch?1.78:2.3;
  const headshot=Math.abs(lat)<=0.25&&yHit>=headY-0.27&&yHit<=headY+0.27; // exact head hi
  const bodyHit=Math.abs(lat)<=0.58&&yHit>=-0.05&&yHit<=(t.crouch?2.25:2.75); // poora shareer, pair se baal tak
  if(!headshot&&!bodyHit)return;
  const blocked=shotBlocked(p,t,shotYaw,shotPitch,r.walls,org); // diwaar/container/gloo ke paar goli nahi
  if(blocked){io.to(r.code).emit('shotBlocked',{from:p.id,x:blocked.x,z:blocked.z,y:blocked.y});return}
  let dmg=headshot?200:w.dmg; // FF body damage; headshot ek goli kill
  if(!headshot&&p.weapon==='rifle'){ // AC80 additional damage: lagatar hit (2.5s ke andar) par +20
   if(now-(p.lastAc80Hit||0)<2500)dmg+=20;p.lastAc80Hit=now}
  t.hp=Math.max(0,t.hp-dmg);
  io.to(r.code).emit('hit',{target:t.id,from:p.id,dmg,headshot,zone:headshot?'head':'body',hp:t.hp,weapon:p.weapon,x:t.x,z:t.z});
  emit(r);
  if(t.hp<=0){t.alive=false;endRound(r,p,headshot,'kill')}});
 socket.on('rematch',()=>{const r=room();if(!r)return;clearRoomTimers(r);r.roundEndsAt=0;r.players.forEach(p=>{p.score=0;p.ready=false;p.autoRun=false;p.sprinting=false});r.round=1;r.state='lobby';r.walls=[];emit(r)});
 socket.on('sync',()=>{const r=room();if(r&&r.players.some(p=>p.id===socket.id))socket.emit('room',pub(r));
  else socket.emit('syncFail')});
 socket.on('rejoin',({name,code:c,token})=>{const r=rooms.get(String(c||'').trim());
  if(!r)return socket.emit('rejoinFail','Room khatm ho gaya hai. Naya room banao ya dost ka naya code dalo.');
  const nm=String(name||'').slice(0,16);
  const dead=r.players.find(p=>((token&&p.token===token)||(!token&&p.name===nm))&&(p.disconnectedAt||!io.sockets.sockets.get(p.id)));
  if(dead){dead.id=socket.id;dead.disconnectedAt=0;socket.join(r.code);socket.data.code=r.code;
   if(r.graceTo&&!r.players.some(p=>p.disconnectedAt)){clearTimeout(r.graceTo);r.graceTo=null;
    if(r.pausedAt&&r.roundEndsAt){r.roundEndsAt+=Date.now()-r.pausedAt;r.pausedAt=0}} // round timer wahi se aage
   socket.emit('joined',joinedPayload(r,socket));emit(r);
   io.to(r.code).emit('oppBack',{name:dead.name});return}
  if(r.players.length<2&&r.state==='lobby'){r.players.push(newPlayer(socket.id,name,r.players.length));
   socket.join(r.code);socket.data.code=r.code;socket.emit('joined',joinedPayload(r,socket));emit(r);return}
  socket.emit('rejoinFail','Purane room me wapas nahi ja paye. Naya room banao ya dost ka naya code dalo.')});
 socket.on('disconnect',()=>{const r=room();if(!r)return;const was=r.state;const left=r.players.find(p=>p.id===socket.id);
  if(!left)return;
  // v14: page reload / phone tab band / net drop — seat 60s rakho, lobby ho ya match.
  // Client naam+code+seat token phone me save rakhta hai, wapas khulte hi apne aap rejoin.
  left.disconnectedAt=Date.now();left.autoRun=false;left.sprinting=false;left.ready=false;
  if(was!=='lobby'&&was!=='finished'&&!r.pausedAt)r.pausedAt=Date.now(); // round timer pause
  io.to(r.code).emit('oppGone',{name:left.name,grace:60});emit(r);
  if(r.graceTo)clearTimeout(r.graceTo);
  r.graceTo=setTimeout(()=>{r.graceTo=null;if(rooms.get(r.code)!==r)return;
   const gone=r.players.find(p=>p.disconnectedAt);if(!gone)return;
   r.players=r.players.filter(p=>p!==gone);r.pausedAt=0;
   if(!r.players.length){clearRoomTimers(r);rooms.delete(r.code);return}
   if(r.state==='lobby'||r.state==='finished'){r.players.forEach(p=>p.ready=false);
    io.to(r.code).emit('err','Dost room chhod gaya.');emit(r);return}
   endMatch(r,'disconnect',r.players[0],gone)},60000)});
});
let tickN=0;
setInterval(()=>{tickN++;for(const r of rooms.values()){try{
 if((r.state==='playing'||r.state==='between'||r.state==='countdown')&&r.players.length<2){
  endMatch(r,'disconnect',r.players[0]);continue}
 if(r.state==='playing'&&!r.pausedAt&&Date.now()>=r.roundEndsAt){const[a,b]=r.players;
  const winner=a.hp===b.hp?null:(a.hp>b.hp?a:b);endRound(r,winner,false,'time')}
 // active match me 33ms state, lobby/finished me 500ms heartbeat — client freeze pakad sake
 if(r.state==='playing'||r.state==='between'||r.state==='countdown'||tickN%10===0)
  io.to(r.code).emit('state',pub(r));
 }catch(e){console.error('room tick error',r.code,e)}}},50); // v13: state 20Hz (pehle 30Hz) — mobile net par halka
const PORT=process.env.PORT||3000;server.listen(PORT,()=>console.log('RTF 1v1 Arena v15 on',PORT));
