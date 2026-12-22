const express=require('express');const http=require('http');const {Server}=require('socket.io');const path=require('path');
const app=express();const server=http.createServer(app);const io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(req,res)=>res.json({status:'ok',game:'rtf-1v1-arena',version:2}));
const rooms=new Map();
function code(){let c;do{c=String(Math.floor(100000+Math.random()*900000))}while(rooms.has(c));return c}
function pub(r){return {code:r.code,state:r.state,round:r.round,target:r.target,walls:r.walls,players:r.players.map(p=>({id:p.id,name:p.name,ready:p.ready,score:p.score,hp:p.hp,x:p.x,z:p.z,yaw:p.yaw,alive:p.alive,gloo:p.gloo}))}}
function emit(r){io.to(r.code).emit('room',pub(r))}
function reset(r){const s=[{x:0,z:26,yaw:Math.PI},{x:0,z:-26,yaw:0}];r.players.forEach((p,i)=>{p.x=s[i].x;p.z=s[i].z;p.yaw=s[i].yaw;p.hp=200;p.alive=true;p.gloo=3});r.walls=[]}
function segBlock(x1,z1,x2,z2,w){ // wall is segment width 4 perpendicular to yaw
 const wx=Math.cos(w.yaw),wz=-Math.sin(w.yaw);const ax=w.x-wx*2,az=w.z-wz*2,bx=w.x+wx*2,bz=w.z+wz*2;
 const d=(x2-x1)*(bz-az)-(z2-z1)*(bx-ax);if(!d)return false;
 const t=((ax-x1)*(bz-az)-(az-z1)*(bx-ax))/d;const u=((ax-x1)*(z2-z1)-(az-z1)*(x2-x1))/d;
 return t>0&&t<1&&u>0&&u<1}
io.on('connection',socket=>{
 socket.on('create',({name})=>{const c=code();const r={code:c,state:'lobby',round:1,target:5,walls:[],players:[{id:socket.id,name:(name||'Player 1').slice(0,16),ready:false,score:0,hp:200,x:0,z:26,yaw:Math.PI,alive:true,gloo:3}]};rooms.set(c,r);socket.join(c);socket.data.code=c;socket.emit('joined',{code:c,you:socket.id});emit(r)});
 socket.on('join',({name,code:c})=>{const r=rooms.get(String(c||'').trim());if(!r)return socket.emit('err','Room nahi mila. Code check karo.');if(r.players.length>=2)return socket.emit('err','Room full hai (2/2).');r.players.push({id:socket.id,name:(name||'Player 2').slice(0,16),ready:false,score:0,hp:200,x:0,z:-26,yaw:0,alive:true,gloo:3});socket.join(r.code);socket.data.code=r.code;socket.emit('joined',{code:r.code,you:socket.id});emit(r)});
 socket.on('ready',()=>{const r=rooms.get(socket.data.code);if(!r)return;const p=r.players.find(x=>x.id===socket.id);if(p)p.ready=!p.ready;emit(r);
  if(r.players.length===2&&r.players.every(x=>x.ready)&&r.state==='lobby'){r.state='countdown';emit(r);let n=3;const iv=setInterval(()=>{io.to(r.code).emit('count',n);n--;if(n<0){clearInterval(iv);reset(r);r.state='playing';emit(r)}},800)}});
 socket.on('move',d=>{const r=rooms.get(socket.data.code);if(!r||r.state!=='playing')return;const p=r.players.find(x=>x.id===socket.id);if(!p||!p.alive)return;
  let nx=Math.max(-30,Math.min(30,p.x+(d.dx||0)*0.28)),nz=Math.max(-30,Math.min(30,p.z+(d.dz||0)*0.28));
  for(const w of r.walls){if(Math.hypot(nx-w.x,nz-w.z)<1.4){nx=p.x;nz=p.z}}
  p.x=nx;p.z=nz;if(typeof d.yaw==='number')p.yaw=d.yaw});
 socket.on('gloo',()=>{const r=rooms.get(socket.data.code);if(!r||r.state!=='playing')return;const p=r.players.find(x=>x.id===socket.id);if(!p||!p.alive||p.gloo<=0)return;
  p.gloo--;const fx=-Math.sin(p.yaw),fz=-Math.cos(p.yaw);r.walls.push({x:p.x+fx*2.2,z:p.z+fz*2.2,yaw:p.yaw,owner:p.id});emit(r)});
 socket.on('shoot',d=>{const r=rooms.get(socket.data.code);if(!r||r.state!=='playing')return;const p=r.players.find(x=>x.id===socket.id);const t=r.players.find(x=>x.id!==socket.id);if(!p||!t||!p.alive||!t.alive)return;
  if(p.lastShot&&Date.now()-p.lastShot<180)return;p.lastShot=Date.now();p.yaw=d.yaw;
  io.to(r.code).emit('shot',{from:p.id,x:p.x,z:p.z,yaw:d.yaw});
  const dx=t.x-p.x,dz=t.z-p.z,dist=Math.hypot(dx,dz);if(dist>70)return;
  const fx=-Math.sin(d.yaw),fz=-Math.cos(d.yaw);const dot=(dx*fx+dz*fz)/(dist||1);
  const headshot=dot>0.9993;const hit=dot>0.9965;
  if(!hit)return;
  if(r.walls.some(w=>segBlock(p.x,p.z,t.x,t.z,w)))return;
  const dmg=headshot?100:34;t.hp-=dmg;io.to(r.code).emit('hit',{target:t.id,dmg,headshot,hp:Math.max(0,t.hp)});
  if(t.hp<=0){t.alive=false;p.score++;io.to(r.code).emit('roundEnd',{winner:p.name,headshot});
   if(p.score>=r.target){r.state='finished'}else{r.state='between';setTimeout(()=>{if(rooms.get(r.code)===r&&r.state==='between'){r.round++;reset(r);r.state='playing';emit(r)}},2400)}
   emit(r)}});
 socket.on('rematch',()=>{const r=rooms.get(socket.data.code);if(!r)return;r.players.forEach(p=>{p.score=0;p.ready=false});r.round=1;r.state='lobby';r.walls=[];emit(r)});
 socket.on('disconnect',()=>{const r=rooms.get(socket.data.code);if(!r)return;r.players=r.players.filter(p=>p.id!==socket.id);if(!r.players.length)rooms.delete(r.code);else{r.state='lobby';r.players[0].ready=false;io.to(r.code).emit('err','Dost room chhod gaya.');emit(r)}});
});
setInterval(()=>{for(const r of rooms.values()){if(r.state==='playing'||r.state==='between')io.to(r.code).emit('state',pub(r))}},50);
const PORT=process.env.PORT||3000;server.listen(PORT,()=>console.log('RTF 1v1 Arena v2 on',PORT));
