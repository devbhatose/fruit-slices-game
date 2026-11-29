(() => {
"use strict";
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d", { alpha: false });
const $ = (id) => document.getElementById(id);
const ui = {
  home:$("home"), hud:$("hud"), pause:$("pause-panel"), over:$("gameover"),
  score:$("score"), mode:$("mode-label"), status:$("status-value"),
  bestHome:$("best-home"), final:$("final-score"), newBest:$("new-best"),
  endTitle:$("end-title"), endEyebrow:$("end-eyebrow"), toast:$("toast"), combo:$("combo")
};
const STORE_KEY = "fruit-slice-best-v1";
const MODES = { classic:"CLASSIC", time:"TIME ATTACK", zen:"ZEN MODE" };
const W = 480, H = 800;
let dpr=1, scale=1, offsetX=0, offsetY=0, viewW=W, viewH=H;
let state="home", mode="classic", score=0, best=0, lives=3, timeLeft=60;
let elapsed=0, spawnClock=0, shake=0, comboClock=0, lastSliceAt=0, comboCount=0;
let objects=[], particles=[], slash=[], floating=[], pointerDown=false, pointer={x:0,y:0};
let soundOn=true, audioCtx=null, lastFrame=0, pausedFrom="playing", gameStartedAt=0;
let sdkFrameSignaled=false, runtimePaused=false, rafId=0, inPlayables=false;
let sdkLoadPromise=Promise.resolve(), saveQueue=Promise.resolve(), sdkPauseActive=false, sdkLoadSucceeded=false;

function safeBest(){try{return Number(localStorage.getItem(STORE_KEY)||0)||0}catch(_){return 0}}
best=safeBest(); ui.bestHome.textContent=best.toLocaleString();

function resize(){
  const rect=canvas.getBoundingClientRect();
  dpr=Math.min(window.devicePixelRatio||1,2);
  canvas.width=Math.max(1,Math.round(rect.width*dpr));
  canvas.height=Math.max(1,Math.round(rect.height*dpr));
  const sx=rect.width/W, sy=rect.height/H;
  scale=Math.max(sx,sy);
  viewW=rect.width/scale; viewH=rect.height/scale;
  offsetX=(W-viewW)/2; offsetY=(H-viewH)/2;
}
window.addEventListener("resize",resize,{passive:true}); resize();

function roundedRect(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r)}
function rand(a,b){return a+Math.random()*(b-a)}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function showPanel(which){
  [ui.home,ui.pause,ui.over].forEach(p=>p.classList.remove("visible"));
  [ui.home,ui.pause,ui.over].forEach(p=>p.classList.add("hidden"));
  if(which){which.classList.remove("hidden");which.classList.add("visible")}
}
function updateHud(){
  ui.score.textContent=score.toLocaleString();
  ui.mode.textContent=MODES[mode];
  ui.status.textContent=mode==="classic"?"♥ ".repeat(lives).trim():mode==="time"?Math.max(0,Math.ceil(timeLeft))+"s":"∞";
}
function sdkCall(path,...args){
  try {
    let obj=globalThis.ytgame;
    for(let i=0;i<path.length-1;i++) obj=obj&&obj[path[i]];
    const fn=obj&&obj[path[path.length-1]];
    if(typeof fn==="function") return fn.apply(obj,args);
  } catch(err){ console.warn("Playables SDK call failed:",path.join("."),err); }
  return undefined;
}
function initSDK(){
  const sdk=globalThis.ytgame;
  if(!sdk)return;

  inPlayables=!!sdk.IN_PLAYABLES_ENV;

  try{
    const audioEnabled=sdk.system?.isAudioEnabled?.();
    if(typeof audioEnabled==="boolean")soundOn=audioEnabled;
    sdk.system?.onAudioEnabledChange?.((enabled)=>{soundOn=!!enabled;});

    sdk.system?.onPause?.(()=>{
      sdkPauseActive=true;
      runtimePaused=true;
      pointerDown=false;
      if(inPlayables&&best>0)saveBest();
      cancelAnimationFrame(rafId);
      rafId=0;
      if(audioCtx&&audioCtx.state==="running")audioCtx.suspend().catch(()=>{});
      if(state==="playing")pauseGame(true);
    });

    sdk.system?.onResume?.(()=>{
      runtimePaused=false;
      if(audioCtx&&audioCtx.state==="suspended"&&soundOn)audioCtx.resume().catch(()=>{});
      if(sdkPauseActive&&state==="paused")resumeGame();
      sdkPauseActive=false;
      lastFrame=performance.now();
      scheduleLoop();
    });

    if(inPlayables){
      sdkLoadPromise=Promise.resolve(sdk.game?.loadData?.()).then(raw=>{
        sdkLoadSucceeded=true;
        if(!raw)return;
        try{
          const data=JSON.parse(raw);
          if(Number.isFinite(data.best)){
            best=Math.max(0,Math.floor(data.best));
            ui.bestHome.textContent=best.toLocaleString();
          }
        }catch(err){console.warn("Could not parse Playables save data:",err);}
      }).catch(err=>console.warn("Playables cloud save could not be loaded:",err));

      const soundButton=$("sound-btn");
      if(soundButton)soundButton.hidden=true;
    }else{
      best=safeBest();
      ui.bestHome.textContent=best.toLocaleString();
    }
  }catch(err){console.warn("Playables SDK initialization issue:",err);}
}
function saveBest(){
  ui.bestHome.textContent=best.toLocaleString();

  if(inPlayables){
    saveQueue=saveQueue.then(()=>sdkLoadPromise).then(()=>{
      if(!sdkLoadSucceeded)return;
      return sdkCall(["game","saveData"],JSON.stringify({version:1,best}));
    }).catch(err=>console.warn("Playables cloud save failed:",err));
  }else{
    try{localStorage.setItem(STORE_KEY,String(best))}catch(_){}
  }
}
function sendScore(){
  if(!inPlayables)return;
  const value=Math.max(0,Math.floor(best));
  const result=sdkCall(["engagement","sendScore"],{value});
  if(result&&typeof result.catch==="function")result.catch(err=>console.warn("Playables score submission failed:",err));
}
function startGame(selectedMode){
  mode=selectedMode; score=0; lives=3; timeLeft=60; elapsed=0; spawnClock=.2;
  objects=[];particles=[];slash=[];floating=[];shake=0;comboCount=0;comboClock=0;
  state="playing";gameStartedAt=performance.now();updateHud();showPanel(null);ui.hud.classList.remove("hidden");
  if(mode==="classic")toast("READY… SLICE!");
  if(mode==="time")toast("60 SECONDS. GO!");
  if(mode==="zen")toast("FIND YOUR FLOW");
  burst(240,360,"#b8ff73",12,1.1);
}
function pauseGame(fromSdk=false){
  if(state!=="playing")return;
  state="paused";pausedFrom="playing";pointerDown=false;showPanel(ui.pause);
}
function resumeGame(){
  if(state!=="paused")return;
  state="playing";showPanel(null);lastFrame=performance.now();
}
function endGame(){
  if(state!=="playing")return;
  state="over";ui.hud.classList.add("hidden");showPanel(ui.over);
  ui.final.textContent=score.toLocaleString();
  const isBest=score>best;
  if(isBest){best=score;saveBest();ui.newBest.classList.remove("hidden")}else ui.newBest.classList.add("hidden");
  ui.endTitle.textContent=mode==="zen"?"ZEN COMPLETE":"GAME OVER";
  ui.endEyebrow.textContent=mode==="time"?"TIME'S UP":mode==="zen"?"BEAUTIFUL FLOW":"NICE RUN!";
  sendScore();
}
function toast(text){
  ui.toast.textContent=text;ui.toast.classList.add("show");
  clearTimeout(toast._t);toast._t=setTimeout(()=>ui.toast.classList.remove("show"),850);
}
function combo(text){
  ui.combo.textContent=text;ui.combo.classList.remove("hidden");
  clearTimeout(combo._t);combo._t=setTimeout(()=>ui.combo.classList.add("hidden"),620);
}
function audio(freq=420,duration=.07,type="sine",gain=.035){
  if(!soundOn)return;
  try{
    audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended")audioCtx.resume();
    const o=audioCtx.createOscillator(),g=audioCtx.createGain();
    o.type=type;o.frequency.setValueAtTime(freq,audioCtx.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(60,freq*.65),audioCtx.currentTime+duration);
    g.gain.setValueAtTime(gain,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+duration);
    o.connect(g);g.connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+duration);
  }catch(_){}
}
function fruitType(){
  const types=[
    {name:"watermelon",color:"#ff5575",light:"#ff9b9b",dark:"#a92e55",points:10},
    {name:"orange",color:"#ff9d36",light:"#ffd078",dark:"#c75a20",points:10},
    {name:"lime",color:"#a8e65b",light:"#e0ff8c",dark:"#4d9b42",points:10},
    {name:"blueberry",color:"#718bff",light:"#b5c3ff",dark:"#3949a8",points:15},
    {name:"kiwi",color:"#8bcf55",light:"#e5f69b",dark:"#477d3c",points:15},
    {name:"strawberry",color:"#ff4968",light:"#ff9aab",dark:"#b9214c",points:15}
  ];
  return types[Math.floor(Math.random()*types.length)];
}
function spawn(){
  const difficulty=1+Math.min(elapsed/35,1.8);
  const bombAllowed=mode!=="zen" && elapsed>5;
  const bombChance=mode==="time"?.13:mode==="classic"?.12:0;
  const count=Math.random()<.25?2:Math.random()<.08?3:1;
  const startX=rand(75,405), baseY=H+45;
  for(let i=0;i<count;i++){
    const isBomb=bombAllowed&&Math.random()<bombChance;
    const type=isBomb?null:fruitType();
    const x=clamp(startX+(i-(count-1)/2)*rand(42,62),42,W-42);
    const r=isBomb?24:rand(23,30);
    objects.push({x,y:baseY+rand(0,25),vx:rand(-1.8,1.8),vy:-rand(10.4,13.4)*difficulty,
      r,rot:rand(-.5,.5),vr:rand(-.06,.06),type,bomb:isBomb,cut:false,age:0,trail:[]});
  }
}
function burst(x,y,color,n=12,power=1){
  for(let i=0;i<n;i++){
    const a=rand(0,Math.PI*2),s=rand(1.2,5.5)*power;
    particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:rand(.35,.75),max:.75,size:rand(2,5),color,gravity:.12});
  }
}
function addFloat(x,y,text,color="#fff"){
  floating.push({x,y,text,color,life:.75,vy:-1.1});
}
function cutObject(o){
  if(o.cut)return;o.cut=true;
  if(o.bomb){
    shake=12;burst(o.x,o.y,"#ffb34d",26,1.5);audio(105,.24,"sawtooth",.07);
    if(mode==="classic"){lives--;updateHud();toast("BOMB!");if(lives<=0)endGame();}
    else if(mode==="time"){timeLeft=Math.max(0,timeLeft-5);updateHud();toast("-5 SECONDS");}
    return;
  }
  const now=performance.now();
  comboCount=now-lastSliceAt<380?comboCount+1:1;lastSliceAt=now;
  const pts=o.type.points*(comboCount>=3?2:1);
  score+=pts;updateHud();
  burst(o.x,o.y,o.type.color,15,1.15);
  addFloat(o.x,o.y-12,"+"+pts,comboCount>=3?"#d6ff8a":"#fff");
  audio(comboCount>=3?740:520,.065,"triangle",.035);
  if(comboCount===2)combo("DOUBLE SLICE!");
  if(comboCount===3)combo("JUICY COMBO ×2");
  if(comboCount>=4&&comboCount%2===0)combo("ON FIRE! ×2");
}
function pointerPos(e){
  const rect=canvas.getBoundingClientRect();
  const x=(e.clientX-rect.left)/scale+offsetX;
  const y=(e.clientY-rect.top)/scale+offsetY;
  return {x,y};
}
function handleSwipe(a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const len=Math.hypot(dx,dy);
  if(len<2)return;
  for(const o of objects){
    if(o.cut)continue;
    const vx=o.x-a.x,vy=o.y-a.y;
    const t=clamp((vx*dx+vy*dy)/(len*len),0,1);
    const px=a.x+t*dx,py=a.y+t*dy;
    if(Math.hypot(o.x-px,o.y-py)<o.r+10)cutObject(o);
  }
}
canvas.addEventListener("pointerdown",e=>{
  if(runtimePaused||state!=="playing")return;
  pointerDown=true;pointer=pointerPos(e);slash=[{...pointer,life:.18}];
  try{canvas.setPointerCapture(e.pointerId)}catch(_){}
});
canvas.addEventListener("pointermove",e=>{
  if(runtimePaused||!pointerDown||state!=="playing")return;
  const p=pointerPos(e);handleSwipe(pointer,p);pointer=p;
  slash.push({...p,life:.18});if(slash.length>12)slash.shift();
});
function pointerEnd(){pointerDown=false}
canvas.addEventListener("pointerup",pointerEnd);canvas.addEventListener("pointercancel",pointerEnd);
canvas.addEventListener("contextmenu",e=>e.preventDefault());

function drawBackground(t){
  const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,"#172a46");g.addColorStop(.58,"#17243a");g.addColorStop(1,"#10182b");
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  for(let i=0;i<7;i++){
    const x=(i*91+Math.sin(t*.0003+i)*18)%W;
    const y=125+i*103;
    const rg=ctx.createRadialGradient(x,y,2,x,y,95);
    rg.addColorStop(0,"rgba(110,170,210,.075)");rg.addColorStop(1,"rgba(110,170,210,0)");
    ctx.fillStyle=rg;ctx.fillRect(x-95,y-95,190,190);
  }
  ctx.strokeStyle="#ffffff08";ctx.lineWidth=1;
  for(let x=24;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke()}
  for(let y=40;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke()}
  const glow=ctx.createRadialGradient(W/2,H+40,10,W/2,H+40,340);
  glow.addColorStop(0,"rgba(154,235,95,.12)");glow.addColorStop(1,"rgba(154,235,95,0)");
  ctx.fillStyle=glow;ctx.fillRect(0,H-330,W,330);
}
function drawFruit(o){
  ctx.save();ctx.translate(o.x,o.y);ctx.rotate(o.rot);
  if(o.bomb){
    const g=ctx.createRadialGradient(-8,-10,3,0,0,o.r+8);g.addColorStop(0,"#68768a");g.addColorStop(.45,"#27354a");g.addColorStop(1,"#090f1b");
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,o.r,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle="#8b9bb0";ctx.lineWidth=2;ctx.stroke();
    ctx.strokeStyle="#ffbc54";ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(3,-o.r+3);ctx.quadraticCurveTo(13,-o.r-13,19,-o.r-11);ctx.stroke();
    ctx.fillStyle="#fff0a4";ctx.beginPath();ctx.arc(20,-o.r-12,3,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#e6edf8";ctx.font="bold 18px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText("✕",0,1);
  }else{
    const f=o.type,r=o.r;
    const g=ctx.createRadialGradient(-r*.35,-r*.42,2,0,0,r*1.15);
    g.addColorStop(0,f.light);g.addColorStop(.48,f.color);g.addColorStop(1,f.dark);
    ctx.fillStyle=g;ctx.beginPath();
    if(f.name==="strawberry"){
      ctx.moveTo(0,-r);ctx.bezierCurveTo(r*.9,-r*.9,r*1.05,0,0,r*1.15);
      ctx.bezierCurveTo(-r*1.05,0,-r*.9,-r*.9,0,-r);
    }else{ctx.ellipse(0,0,r*.92,r,0,0,Math.PI*2)}
    ctx.fill();
    ctx.strokeStyle="#ffffff55";ctx.lineWidth=1.5;ctx.stroke();
    ctx.fillStyle="#ffffff55";ctx.beginPath();ctx.ellipse(-r*.32,-r*.43,r*.2,r*.1,-.6,0,Math.PI*2);ctx.fill();
    if(f.name==="watermelon"){
      ctx.strokeStyle="#8de06a";ctx.lineWidth=3;ctx.beginPath();ctx.arc(0,0,r*.72,.35,2.8);ctx.stroke();
      ctx.fillStyle="#6d273c";for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse((i-1)*8,rand(-5,7),1.5,3,.3,0,Math.PI*2);ctx.fill()}
    }else if(f.name==="orange"){
      ctx.fillStyle="#78b94e";ctx.beginPath();ctx.ellipse(2,-r+2,6,3,-.4,0,Math.PI*2);ctx.fill();
    }else if(f.name==="kiwi"){
      ctx.fillStyle="#f7f3cf";ctx.beginPath();ctx.arc(0,0,r*.19,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#483a28";for(let i=0;i<8;i++){const a=i*Math.PI/4;ctx.beginPath();ctx.arc(Math.cos(a)*r*.48,Math.sin(a)*r*.48,1.3,0,Math.PI*2);ctx.fill()}
    }else if(f.name==="strawberry"){
      ctx.fillStyle="#69c76b";ctx.beginPath();ctx.ellipse(-4,-r*.78,6,3,-.6,0,Math.PI*2);ctx.ellipse(4,-r*.8,6,3,.6,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#ffe7a4";for(let i=0;i<5;i++){ctx.beginPath();ctx.ellipse(rand(-8,8),rand(-8,12),1.2,2,.3,0,Math.PI*2);ctx.fill()}
    }
  }
  ctx.restore();
}
function draw(){
  ctx.setTransform(dpr*scale,0,0,dpr*scale,-offsetX*dpr*scale,-offsetY*dpr*scale);
  drawBackground(performance.now());
  ctx.save();
  if(shake>0){ctx.translate(rand(-shake,shake),rand(-shake,shake))}
  for(const o of objects){
    if(o.cut)continue;
    ctx.save();ctx.globalAlpha=.12;ctx.fillStyle="#000";ctx.beginPath();ctx.ellipse(o.x+4,o.y+o.r*.85,o.r*.72,5,0,0,Math.PI*2);ctx.fill();ctx.restore();
    drawFruit(o);
  }
  if(slash.length>1){
    for(let i=1;i<slash.length;i++){
      const a=slash[i-1],b=slash[i],alpha=i/slash.length;
      ctx.strokeStyle=`rgba(204,255,157,${alpha*.8})`;ctx.lineWidth=2+alpha*5;ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
  }
  for(const p of particles){
    ctx.globalAlpha=clamp(p.life/p.max,0,1);ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=1;
  for(const f of floating){
    ctx.globalAlpha=clamp(f.life/.75,0,1);ctx.fillStyle=f.color;ctx.font="900 17px system-ui";ctx.textAlign="center";ctx.fillText(f.text,f.x,f.y);
  }
  ctx.globalAlpha=1;ctx.restore();
  if(state==="home"){
    const t=performance.now()*.001;
    const deco=[["🍉",72,410],["🍊",405,485],["🥝",90,620],["🍓",390,650]];
    ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="38px system-ui";
    deco.forEach(([em,x,y],i)=>{ctx.save();ctx.translate(x,y+Math.sin(t*1.6+i)*8);ctx.rotate(Math.sin(t+i)*.12);ctx.fillText(em,x*0,y*0);ctx.restore()});
  }
}
function update(dt){
  if(state!=="playing")return;
  elapsed+=dt;
  if(mode==="time"){timeLeft-=dt;if(timeLeft<=0){timeLeft=0;updateHud();endGame();return}}
  const difficulty=1+Math.min(elapsed/42,1.6);
  spawnClock-=dt;
  const interval=Math.max(.42,1.08-elapsed*.006);
  if(spawnClock<=0){spawn();spawnClock=interval*rand(.78,1.18)}
  for(const o of objects){
    if(o.cut)continue;
    o.age+=dt;o.x+=o.vx*dt*60;o.y+=o.vy*dt*60;o.vy+=.24*dt*60;o.rot+=o.vr*dt*60;
    if(o.y>H+70&&!o.bomb&&!o.cut&&o.age>.3){
      o.cut=true;
      if(mode==="classic"){lives--;updateHud();if(lives<=0){endGame();break}}
    }
  }
  objects=objects.filter(o=>!o.cut&&o.y<H+100);
  for(const p of particles){p.x+=p.vx*dt*60;p.y+=p.vy*dt*60;p.vy+=p.gravity*dt*60;p.life-=dt}
  particles=particles.filter(p=>p.life>0);
  for(const f of floating){f.y+=f.vy*dt*60;f.life-=dt}
  floating=floating.filter(f=>f.life>0);
  for(const s of slash)s.life-=dt;
  slash=slash.filter(s=>s.life>0);
  shake=Math.max(0,shake-dt*30);
  if(performance.now()-lastSliceAt>500)comboCount=0;
  updateHud();
}
function loop(now){
  rafId=0;
  if(runtimePaused)return;
  const dt=Math.min(.033,(now-(lastFrame||now))/1000||0);
  lastFrame=now;
  update(dt);
  draw();
  if(!sdkFrameSignaled){
    sdkFrameSignaled=true;
    sdkCall(["game","firstFrameReady"]);
    sdkCall(["game","gameReady"]);
  }
  scheduleLoop();
}
function scheduleLoop(){
  if(runtimePaused||rafId)return;
  rafId=requestAnimationFrame(loop);
}
document.querySelectorAll(".mode-card").forEach(btn=>btn.addEventListener("click",()=>{if(!runtimePaused)startGame(btn.dataset.mode)}));
$("pause-btn").addEventListener("click",()=>{if(!runtimePaused)pauseGame()});
$("resume-btn").addEventListener("click",()=>{if(!runtimePaused)resumeGame()});
$("quit-btn").addEventListener("click",()=>{if(runtimePaused)return;state="home";ui.hud.classList.add("hidden");showPanel(ui.home);});
$("menu-btn").addEventListener("click",()=>{if(runtimePaused)return;state="home";ui.hud.classList.add("hidden");showPanel(ui.home);});
$("again-btn").addEventListener("click",()=>{if(!runtimePaused)startGame(mode)});
$("sound-btn").addEventListener("click",()=>{
  soundOn=!soundOn;$("sound-btn").textContent=soundOn?"♫":"×";
  if(soundOn)audio(620,.06,"sine",.025);
});
// Playables pause/resume is handled only through ytgame.system callbacks.
window.addEventListener("keydown",e=>{
  if(e.key==="Escape"||e.key==="p"||e.key==="P"){if(state==="playing")pauseGame();else if(state==="paused")resumeGame()}
});
initSDK();
scheduleLoop();
})();