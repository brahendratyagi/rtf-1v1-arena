const express=require('express');const http=require('http');const {Server}=require('socket.io');const path=require('path');
const app=express();const server=http.createServer(app);const io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(req,res)=>res.json({status:'ok',game:'rtf-1v1-arena'}));
const rooms=new Map();
function code(){let c;do{c=String(Math.floor(100000+Math.random()*900000))}while(rooms.has(c));return c}
function pub(r){return {code:r.code,state:r.state,round:r.round,target:r.target,players:r.players.map(p=>({id:p.id,name:p.name,ready:p.ready,score:p.score,hp:p.hp,x:p.x,y:p.y,angle:p.angle,alive:p.alive}))}}
function emit(r){io.to(r.code).emit('room',pub(r))}
function resetPositions(r){const s=[{x:90,y:300,angle:0},{x:710,y:300,angle:Math.PI}];r.players.forEach((p,i)=>{p.x=s[i].x;p.y=s[i].y;p.angle=s[i].angle;p.hp=100;p.alive=true});r.bullets=[]}
io.on('connection',socket=>{
 socket.on('create',({name})=>{const c=code();const r={code:c,state:'lobby',round:1,target:5,players:[{id:socket.id,name:(name||'Player 1').slice(0,16),ready:false,score:0,hp:100,x:90,y:300,angle:0,alive:true}],bullets:[],keys:{}};rooms.set(c,r);socket.join(c);socket.data.code=c;socket.emit('joined',{code:c,you:socket.id});emit(r)});
 socket.on('join',({name,code:c})=>{const r=rooms.get(String(c||'').trim());if(!r)return socket.emit('err','Room nahi mila. Code check karo.');if(r.players.length>=2)return socket.emit('err','Room full hai (2/2).');r.players.push({id:socket.id,name:(name||'Player 2').slice(0,16),ready:false,score:0,hp:100,x:710,y:300,angle:Math.PI,alive:true});socket.join(r.code);socket.data.code=r.code;socket.emit('joined',{code:r.code,you:socket.id});emit(r)});
 socket.on('ready',()=>{const r=rooms.get(socket.data.code);if(!r)return;const p=r.players.find(x=>x.id===socket.id);if(p)p.ready=!p.ready;emit(r);
  if(r.players.length===2&&r.players.every(x=>x.ready)&&r.state==='lobby'){r.state='countdown';emit(r);let n=3;const iv=setInterval(()=>{io.to(r.code).emit('count',n);n--;if(n<0){clearInterval(iv);resetPositions(r);r.state='playing';emit(r)}},800)}});
 socket.on('input',d=>{const r=rooms.get(socket.data.code);if(!r||r.state!=='playing')return;const p=r.players.find(x=>x.id===socket.id);if(!p||!p.alive)return;
  const sp=4.2;p.x=Math.max(24,Math.min(776,p.x+(d.dx||0)*sp));p.y=Math.max(24,Math.min(576,p.y+(d.dy||0)*sp));if(typeof d.angle==='number')p.angle=d.angle;
  if(d.fire&&(!p.lastShot||Date.now()-p.lastShot>220)){p.lastShot=Date.now();r.bullets.push({x:p.x+Math.cos(p.angle)*26,y:p.y+Math.sin(p.angle)*26,vx:Math.cos(p.angle)*11,vy:Math.sin(p.angle)*11,owner:p.id,life:70})}});
 socket.on('rematch',()=>{const r=rooms.get(socket.data.code);if(!r)return;r.players.forEach(p=>{p.score=0;p.ready=false});r.round=1;r.state='lobby';emit(r)});
 socket.on('disconnect',()=>{const r=rooms.get(socket.data.code);if(!r)return;r.players=r.players.filter(p=>p.id!==socket.id);if(!r.players.length)rooms.delete(r.code);else{r.state='lobby';r.players[0].ready=false;io.to(r.code).emit('err','Dost room chhod gaya. Naye dost ka intezaar karo.');emit(r)}});
});
setInterval(()=>{for(const r of rooms.values()){if(r.state!=='playing')continue;
 for(const b of r.bullets){b.x+=b.vx;b.y+=b.vy;b.life--;const t=r.players.find(p=>p.id!==b.owner&&p.alive);if(t&&Math.hypot(t.x-b.x,t.y-b.y)<24){t.hp-=20;b.life=0;if(t.hp<=0){t.alive=false;const w=r.players.find(p=>p.id===b.owner);w.score++;io.to(r.code).emit('roundEnd',{winner:w.name,score:r.players.map(p=>p.score)});
   if(w.score>=r.target){r.state='finished'}else{r.state='between';setTimeout(()=>{if(rooms.get(r.code)===r&&r.state==='between'){r.round++;resetPositions(r);r.state='playing';emit(r)}},2200)}}}}
 r.bullets=r.bullets.filter(b=>b.life>0&&b.x>0&&b.x<800&&b.y>0&&b.y<600);
 io.to(r.code).emit('state',{players:r.players.map(p=>({id:p.id,name:p.name,score:p.score,hp:p.hp,x:p.x,y:p.y,angle:p.angle,alive:p.alive})),bullets:r.bullets,round:r.round,state:r.state});
}},33);
const PORT=process.env.PORT||3000;server.listen(PORT,()=>console.log('RTF 1v1 Arena on',PORT));
