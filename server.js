const express=require('express');const http=require('http');const {Server}=require('socket.io');const path=require('path');
const app=express();const server=http.createServer(app);const io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(req,res)=>res.json({status:'ok',game:'rtf-1v1-arena',version:6}));
const WEAPONS={
 revolver:{name:'Revolver',dmg:55,head:120,rate:650,mag:6,reload:1700},
 pistol:{name:'Pistol',dmg:30,head:65,rate:260,mag:12,reload:1100},
 rifle:{name:'Rifle',dmg:18,head:40,rate:115,mag:30,reload:1500}};
const rooms=new Map();
function code(){let c;do{c=String(Math.floor(100000+Math.random()*900000))}while(rooms.has(c));return c}
const SPAWNS=[{x:8,z:24,yaw:0.32},{x:-8,z:-24,yaw:Math.PI+0.32}];
function newPlayer(id,name,i){return {id,name:(name||('Player '+(i+1))).slice(0,16),ready:false,score:0,hp:200,x:SPAWNS[i].x,z:SPAWNS[i].z,yaw:SPAWNS[i].yaw,alive:true,gloo:3,crouch:false,sprinting:false,autoRun:false,stamina:100,weapon:'rifle',ammo:{revolver:6,pistol:12,rifle:30},reloadingUntil:0,lastShot:0}}
function pub(r){return {code:r.code,state:r.state,round:r.round,target:r.target,walls:r.walls,
 timeLeft:r.roundEndsAt?Math.max(0,Math.ceil((r.roundEndsAt-Date.now())/1000)):100,roundEndsAt:r.roundEndsAt||0,serverNow:Date.now(),
 players:r.players.map(p=>({id:p.id,name:p.name,ready:p.ready,score:p.score,hp:p.hp,x:p.x,z:p.z,yaw:p.yaw,alive:p.alive,gloo:p.gloo,crouch:p.crouch,sprinting:p.sprinting,autoRun:!!p.autoRun,stamina:Math.round(p.stamina),weapon:p.weapon,ammo:p.ammo[p.weapon],mag:WEAPONS[p.weapon].mag,reloading:Date.now()<p.reloadingUntil}))}}
function emit(r){io.to(r.code).emit('room',pub(r))}
function reset(r){const s=SPAWNS;
 r.players.forEach((p,i)=>{p.x=s[i].x;p.z=s[i].z;p.yaw=s[i].yaw;p.hp=200;p.alive=true;p.gloo=3;p.crouch=false;p.sprinting=false;p.autoRun=false;p.stamina=100;p.weapon='rifle';p.lastShot=0;p.ammo={revolver:6,pistol:12,rifle:30};p.reloadingUntil=0});
 r.walls=[];r.roundEndsAt=Date.now()+100000}
function segBlock(x1,z1,x2,z2,w){const wx=Math.cos(w.yaw),wz=-Math.sin(w.yaw);
 const ax=w.x-wx*2.6,az=w.z-wz*2.6,bx=w.x+wx*2.6,bz=w.z+wz*2.6;
 const d=(x2-x1)*(bz-az)-(z2-z1)*(bx-ax);if(!d)return false;
 const t=((ax-x1)*(bz-az)-(az-z1)*(bx-ax))/d;const u=((ax-x1)*(z2-z1)-(az-z1)*(x2-x1))/d;
 return t>0&&t<1&&u>0&&u<1}
function endRound(r,winner,headshot,reason){if(r.state!=='playing')return;
 if(winner){winner.score++;io.to(r.code).emit('kill',{killer:winner.name,victim:r.players.find(p=>p!==winner)?.name,headshot:!!headshot,weapon:winner.weapon,reason:reason||'kill'})}
 io.to(r.code).emit('roundEnd',{winner:winner?winner.name:null,headshot:!!headshot,reason:reason||'kill'});
 if(winner&&winner.score>=r.target){r.state='finished'}
 else{r.state='between';setTimeout(()=>{if(rooms.get(r.code)===r&&r.state==='between'){r.round++;reset(r);r.state='playing';emit(r)}},2600)}
 emit(r)}
function startReload(r,p){const w=WEAPONS[p.weapon];if(Date.now()<p.reloadingUntil||p.ammo[p.weapon]>=w.mag)return;
 p.reloadingUntil=Date.now()+w.reload;io.to(r.code).emit('reloadStart',{id:p.id,weapon:p.weapon,ms:w.reload});
 setTimeout(()=>{p.ammo[p.weapon]=w.mag;if(rooms.get(r.code)===r)emit(r)},w.reload)}
io.on('connection',socket=>{
 const room=()=>rooms.get(socket.data.code);
 const me=()=>{const r=room();return r&&r.players.find(p=>p.id===socket.id)};
 socket.on('create',({name})=>{const c=code();const r={code:c,state:'lobby',round:1,target:5,walls:[],roundEndsAt:0,players:[newPlayer(socket.id,name,0)]};rooms.set(c,r);socket.join(c);socket.data.code=c;socket.emit('joined',{code:c,you:socket.id});emit(r)});
 socket.on('join',({name,code:c})=>{const r=rooms.get(String(c||'').trim());if(!r)return socket.emit('err','Room nahi mila. Code check karo.');if(r.players.length>=2)return socket.emit('err','Room full hai (2/2).');
  r.players.push(newPlayer(socket.id,name,1));socket.join(r.code);socket.data.code=r.code;socket.emit('joined',{code:r.code,you:socket.id});emit(r)});
 socket.on('ready',()=>{const r=room();if(!r)return;const p=me();if(p)p.ready=!p.ready;emit(r);
  if(r.players.length===2&&r.players.every(x=>x.ready)&&r.state==='lobby'){r.state='countdown';r.roundEndsAt=Date.now()+2400+100000;emit(r);let n=3;const iv=setInterval(()=>{io.to(r.code).emit('count',n);n--;if(n<0){clearInterval(iv);reset(r);r.state='playing';emit(r)}},800)}});
 socket.on('move',d=>{const r=room();if(!r||r.state!=='playing')return;const p=me();if(!p||!p.alive)return;
  p.crouch=!!d.crouch;if(typeof d.yaw==='number')p.yaw=d.yaw;
  p.autoRun=!!d.autoRun&&!p.crouch;
  if(p.autoRun){d.dx=-Math.sin(p.yaw);d.dz=-Math.cos(p.yaw)} // auto-run: aim direction me apne aap bhago
  const mag=Math.hypot(d.dx||0,d.dz||0);if(mag>1){d.dx/=mag;d.dz/=mag}
  const wantSprint=(!!d.sprint||p.autoRun)&&mag>0.3&&!p.crouch;
  p.sprinting=wantSprint&&(p.autoRun||p.stamina>1);
  if(p.sprinting)p.stamina=Math.max(0,p.stamina-(p.autoRun?0.28:0.56));else p.stamina=Math.min(100,p.stamina+0.37);
  const step=(p.crouch?0.15:(p.sprinting?(p.stamina>1?0.5:0.36):0.31))*0.66;
  let nx=Math.max(-30,Math.min(30,p.x+(d.dx||0)*step)),nz=Math.max(-30,Math.min(30,p.z+(d.dz||0)*step));
  for(const w of r.walls){if(Math.hypot(nx-w.x,nz-w.z)<1.5){nx=p.x;nz=p.z}}
  p.x=nx;p.z=nz});
 socket.on('switch',({weapon})=>{const r=room(),p=me();if(!r||!p||!WEAPONS[weapon])return;p.weapon=weapon;p.reloadingUntil=0;p.lastShot=0;emit(r)});
 socket.on('reload',()=>{const r=room(),p=me();if(r&&p&&r.state==='playing')startReload(r,p)});
 socket.on('gloo',()=>{const r=room();if(!r||r.state!=='playing')return;const p=me();if(!p||!p.alive||p.gloo<=0)return;
  p.gloo--;const fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw);const wall={x:p.x+fx*2.4,z:p.z+fz*2.4,yaw:p.yaw,owner:p.id};r.walls.push(wall);
  io.to(r.code).emit('glooPlaced',{id:p.id,x:wall.x,z:wall.z});emit(r)});
 socket.on('shoot',d=>{const r=room();if(!r||r.state!=='playing')return;const p=me();const t=r.players.find(x=>x.id!==socket.id);if(!p||!t||!p.alive||!t.alive)return;
  const w=WEAPONS[p.weapon];const now=Date.now();
  if(now<p.reloadingUntil)return;
  if(p.ammo[p.weapon]<=0){startReload(r,p);return}
  if(now-p.lastShot<w.rate)return;p.lastShot=now;p.ammo[p.weapon]--;p.yaw=d.yaw;
  io.to(r.code).emit('shot',{from:p.id,x:p.x,z:p.z,yaw:d.yaw,weapon:p.weapon,ammo:p.ammo[p.weapon]});
  if(p.ammo[p.weapon]<=0)startReload(r,p);
  const dx=t.x-p.x,dz=t.z-p.z,dist=Math.hypot(dx,dz);if(dist>75)return;
  const fx=-Math.sin(d.yaw),fz=-Math.cos(d.yaw);const dot=(dx*fx+dz*fz)/(dist||1);
  const spread=p.crouch?0.0006:0; // crouch = steadier aim, chhota hitbox
  const headshot=dot>0.99935-spread;const hit=dot>(t.crouch?0.9972:0.9964)-spread;
  if(!hit)return;
  if(r.walls.some(wl=>segBlock(p.x,p.z,t.x,t.z,wl)))return;
  let dmg=headshot?w.head:w.dmg;if(t.crouch&&!headshot)dmg=Math.round(dmg*0.8);
  t.hp-=dmg;io.to(r.code).emit('hit',{target:t.id,from:p.id,dmg,headshot,hp:Math.max(0,t.hp),weapon:p.weapon,x:t.x,z:t.z});
  if(t.hp<=0){t.alive=false;endRound(r,p,headshot,'kill')}});
 socket.on('rematch',()=>{const r=room();if(!r)return;r.players.forEach(p=>{p.score=0;p.ready=false;p.autoRun=false;p.sprinting=false});r.round=1;r.state='lobby';r.walls=[];emit(r)});
 socket.on('disconnect',()=>{const r=room();if(!r)return;r.players=r.players.filter(p=>p.id!==socket.id);if(!r.players.length)rooms.delete(r.code);else{r.state='lobby';r.players[0].ready=false;io.to(r.code).emit('err','Dost room chhod gaya.');emit(r)}});
});
setInterval(()=>{for(const r of rooms.values()){
 if(r.state==='playing'&&Date.now()>=r.roundEndsAt){const[a,b]=r.players;
  const winner=a.hp===b.hp?null:(a.hp>b.hp?a:b);if(b&&!winner){} endRound(r,winner,false,'time')}
 if(r.state==='playing'||r.state==='between')io.to(r.code).emit('state',pub(r))}},33);
const PORT=process.env.PORT||3000;server.listen(PORT,()=>console.log('RTF 1v1 Arena v6 on',PORT));
