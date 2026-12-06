'use strict';
const art=(()=>{
  const canvas=document.querySelector('#sea'),g=canvas.getContext('2d',{alpha:false});
  const W=1200, anchor=245;
  let H=720,ratio=1;
  function image(src){const img=new Image();img.src=src;return img}
  const coast=image('assets/fjord.webp'),santa=image('assets/santa.webp');
  const coasts=[coast,image('assets/port2.webp'),image('assets/port3.webp'),image('assets/port4.webp'),image('assets/port5.webp')];
  coasts.push(image('assets/coast6.webp'),image('assets/coast7.webp'),image('assets/coast8.webp'),image('assets/coast9.webp'),image('assets/coast10.webp'));
  const determined=image('assets/battle.webp'),enemyArt=[image('assets/raiders.webp'),image('assets/rogues.webp')];
  const spark=image('assets/spark.webp'),dizzy=image('assets/dizzy.webp');
  const breaker=image('assets/breaker.webp'),steamer=image('assets/steamer.webp');
  const rewards=[image('assets/tree.webp'),image('assets/carousel.webp'),image('assets/band.webp'),image('assets/tower.webp')];
  const stationPainting=image('assets/stations.webp');
  const ready=Promise.all([determined,...enemyArt,stationPainting,...coasts,santa,spark,dizzy,breaker,steamer,...rewards].map(im=>im.decode()));
  function resize(){
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.max(1,Math.round(canvas.clientWidth*dpr));
    canvas.height=Math.max(1,Math.round(canvas.clientHeight*dpr));
    ratio=canvas.width/W;H=canvas.height/ratio;
  }
  resize();window.addEventListener('resize',resize);
  if(window.ResizeObserver)new ResizeObserver(resize).observe(canvas);
  const rand=i=>(Math.sin(i*127.1+1.37)*43462.53)%1;
  const noise=i=>Math.abs(rand(i));
  const circle=(x,y,r,color)=>{g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()};
  function path(points,fill){g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fillStyle=fill;g.fill()}
  function gradient(x,y,x2,y2,stops){const grad=g.createLinearGradient(x,y,x2,y2);stops.forEach(([p,c])=>grad.addColorStop(p,c));return grad}
  function glow(x,y,r,color){const grad=g.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,color);grad.addColorStop(1,'transparent');circle(x,y,r,grad)}
  function wave(x,t){return 3.3*Math.sin(t*2.2+x*.016)+1.6*Math.sin(t*3.1+x*.048)}
  function field(s,t,menu){
    const scene=menu?coast:coasts[s.plan?.course??0];
    const scale=Math.max(W/scene.naturalWidth,H/scene.naturalHeight)*(menu?1:1.13);
    const bw=scene.naturalWidth*scale,bh=scene.naturalHeight*scale;
    const travel=menu?0:(s.distance*.074)%(bw*2);
    const x=menu?(W-bw)*.62:-travel;
    const y=(H-bh)*.45;
    if(menu)g.drawImage(scene,x,y,bw,bh);
    else for(let i=0;i<4;i++){
      const left=x+i*bw;if(left>W||left+bw<0)continue;
      g.save();g.translate(left+(i%2?bw:0),y);g.scale(i%2?-1:1,1);g.drawImage(scene,0,0,bw,bh);g.restore();
    }
    if(!menu){
      const storm=Math.max(0,1-Math.abs(s.distance-8000)/3500);
      g.fillStyle='rgba(71,85,109,'+(storm*.20)+')';g.fillRect(0,0,W,H);
    }
    const n=menu?35:s.stage===1?105:48;
    for(let i=0;i<n;i++){
      const px=(noise(i+22)*W-t*(menu?5:22+i%7)*(.5+noise(i))+W*200)%W;
      const py=(noise(i+230)*H+t*(7+i%16))%H;
      circle(px,py,.45+noise(i+50)*1.3,'rgba(245,252,255,'+(.22+noise(i)*.44)+')');
    }
  }
  function ship(cx,base,width,t,lift=0,vy=0,boost=false,shield=false,flash=false,roll=0,pose=santa){
    const height=width*santa.naturalHeight/santa.naturalWidth;
    g.save();g.translate(cx,base);g.scale(1,.09);glow(0,0,width*.52,'#061b35ad');g.restore();
    const yy=base-lift+wave(cx,t);
    if(lift<15)for(let i=0;i<30;i++){
      const a=(i/30+t*(boost?.95:.53))%1,x=cx-width*.33-a*width*(boost?.85:.48);
      const ry=base+4+Math.sin(i*3.1)*4-a*(1-a)*(16+noise(i)*15);
      g.strokeStyle='rgba(194,244,248,'+((1-a)*.58)+')';g.lineWidth=1+noise(i)*2;g.beginPath();g.moveTo(x,ry);g.quadraticCurveTo(x-4,ry-2,x-10-a*8,ry);g.stroke();
    }
    g.save();g.translate(cx,yy);g.rotate(roll+Math.sin(t*1.9)*.012-Math.max(-.12,Math.min(.13,vy*.00025)));
    if(shield){g.save();g.scale(1,.72);g.strokeStyle='#aafbf6cc';g.lineWidth=2.5;g.beginPath();g.ellipse(0,-height*.49,width*.55,height*.83,0,0,Math.PI*2);g.stroke();g.restore()}
    if(flash)g.globalAlpha=.58;
    // Warp just the upper right part of the painting; the deck and hull stay rigid.
    const iw=pose.naturalWidth,ih=pose.naturalHeight,seam=Math.round(iw*.433),neck=Math.round(ih*.46);
    g.translate(-width*.5,-height*.90);g.scale(width/iw,height/ih);
    g.drawImage(pose,0,neck,iw,ih-neck,0,neck,iw,ih-neck);
    g.drawImage(pose,0,0,seam,neck,0,0,seam,neck);
    const cycle=pose===spark?4.6:pose===dizzy?2.8:1.85;
    const lean=Math.sin(t*cycle)*(pose===dizzy?18:pose===spark?12:6);
    const breath=Math.sin(t*cycle*.8)*(pose===spark?9:5);
    g.translate(0,neck);g.transform(1,0,-lean/neck,1+breath/neck,0,0);
    g.drawImage(pose,seam,0,iw-seam,neck,seam,-neck,iw-seam,neck+.7);
    g.restore();
  }
  function star(x,y,r,color,inner=.44){
    const p=[];for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,rr=i%2?r*inner:r;p.push([x+Math.cos(a)*rr,y+Math.sin(a)*rr])}path(p,color);
  }
  function jets(cx,y,width,t){
    for(const offset of [-.26,.21]){
      const x=cx+offset*width,length=36+8*Math.sin(t*38+offset*14);
      glow(x,y+12,28,'#8af7ff77');
      const plume=gradient(x,y,x,y+length,[[0,'#fff4c7'],[.3,'#a2fff4'],[.66,'#49c5ef'],[1,'#74cfff08']]);
      g.fillStyle=plume;g.beginPath();g.moveTo(x-8,y);g.quadraticCurveTo(x-7,y+22,x-2,y+length);
      g.quadraticCurveTo(x+9,y+13,x+8,y);g.fill();
      g.fillStyle='#76654c';g.fillRect(x-10,y-4,20,5);g.fillStyle='#edcc8f';g.fillRect(x-9,y,18,2);
    }
  }
  function gem(o,x,y,t){
    const coin=o.type==='coin',r=coin?10:16;
    const c=coin?'#ffe4a0':o.type==='shield'?'#c8fff4':'#fff0a0';
    const mid=coin?'#f0a831':o.type==='shield'?'#369eab':'#c77135';
    y+=Math.sin(t*3.3+o.at*.015)*2;
    glow(x,y,r*2.2,coin?'#ffce554f':'#9af4d95f');
    circle(x,y,r+1.5,'#603e31');circle(x,y,r,gradient(x-r,y-r,x+r,y+r,[[0,'#fff3c9'],[.33,mid],[.65,c],[1,mid]]));circle(x,y,r*.77,mid);
    if(coin)star(x,y,6,'#fff1ac');
    else if(o.type==='battery')path([[x+3,y-11],[x-7,y+1],[x-1,y+1],[x-4,y+11],[x+8,y-3],[x+2,y-3]],'#fff4bf');
    else{g.strokeStyle='#e2ffff';g.lineWidth=2;for(let i=0;i<6;i++){g.save();g.translate(x,y);g.rotate(i*Math.PI/3);g.beginPath();g.moveTo(0,0);g.lineTo(0,-10);g.moveTo(-3,-6);g.lineTo(0,-3);g.lineTo(3,-6);g.stroke();g.restore()}}
  }
  function paintedSack(x,y,t){
    g.save();g.translate(x,y);g.rotate(Math.sin(t*4)*.10);
    glow(0,2,32,'#f9bd6266');
    g.fillStyle=gradient(-17,-10,16,15,[[0,'#ff9b70'],[.36,'#d84943'],[.75,'#992f39'],[1,'#522c41']]);
    g.beginPath();g.moveTo(-5,-12);g.bezierCurveTo(-17,-8,-24,13,-13,18);
    g.bezierCurveTo(0,26,24,20,19,7);g.quadraticCurveTo(16,-4,6,-12);g.closePath();g.fill();
    path([[-5,-12],[-12,-23],[-3,-20],[2,-25],[10,-23],[6,-12]],'#ce4e49');
    g.fillStyle='#f3cb77';g.fillRect(-7,-13,15,4);
    path([[3,-11],[9,-12],[16,1],[11,-2],[10,4]],'#efbd61');
    star(0,6,8,'#ffe3a0');g.restore();
  }
  function moduleCrate(o,x,y,t){
    const part=shipModules[o.part];
    g.save();g.translate(x,y+2*Math.sin(t*3));
    glow(0,0,37,part.color+'75');
    g.fillStyle=gradient(-20,-15,18,16,[[0,'#697782'],[.4,'#34485b'],[1,'#102438']]);
    g.beginPath();g.roundRect(-21,-16,42,32,5);g.fill();g.strokeStyle=part.color;g.lineWidth=2;g.stroke();
    for(const side of [-16,16]){g.fillStyle='#b59768';g.fillRect(side-2,-15,4,30);circle(side,10,1.4,'#ffe8b8')}
    g.textAlign='center';g.fillStyle=part.color;g.font='bold 21px Georgia';g.fillText(part.icon,0,7);
    g.font='600 13px "Segoe UI",sans-serif';const w=g.measureText(part.name).width+14;
    g.fillStyle='#112335ef';g.beginPath();g.roundRect(-w/2,-39,w,19,6);g.fill();
    g.fillStyle=part.color;g.fillText(part.name,0,-25);g.restore();
  }
  function floatingDrink(type,x,y,t){
    const can=type==='energyDrink';
    const tint=can?'#b8ff83':'#ffc2b0';
    glow(x,y,37,can?'#96ee7f69':'#ff927055');
    g.save();g.translate(x,y+Math.sin(t*3)*2);g.rotate(Math.sin(t*2)*.09);
    if(can){
      g.fillStyle=gradient(-12,0,13,0,[[0,'#206658'],[.24,'#86d6a1'],[.48,'#378877'],[1,'#124f54']]);
      g.beginPath();g.roundRect(-12,-18,24,37,5);g.fill();
      g.fillStyle='#cfe7de';g.fillRect(-10,-19,20,3);g.fillRect(-10,16,20,3);
      path([[3,-13],[-8,2],[-1,2],[-4,13],[9,-3],[2,-3]],'#fff49a');
    }else{
      path([[-4,-25],[4,-25],[4,-12],[10,-6],[11,16],[8,20],[-8,20],[-11,16],[-10,-6],[-4,-12]],gradient(-12,0,12,0,[[0,'#4d695e'],[.35,'#c9dfca'],[.67,'#8eafa0'],[1,'#42635e']]));
      g.fillStyle='#b74b4c';g.fillRect(-5,-26,10,5);
      g.fillStyle='#f1debf';g.fillRect(-9,-4,18,15);
      g.font='bold 14px Georgia';g.textAlign='center';g.fillStyle='#883d38';g.fillText('В',0,8);
    }
    g.restore();
    g.font='bold 13px "Segoe UI",sans-serif';g.textAlign='center';
    const label=can?'⚡ ЭНЕРГЕТИК':'! ВОДКА',width=g.measureText(label).width+15;
    g.fillStyle='#10283be8';g.beginPath();g.roundRect(x-width/2,y-49,width,19,7);g.fill();
    g.fillStyle=tint;g.fillText(label,x,y-35);g.textAlign='start';
  }
  function hazard(type,x,y){
    const ice=type==='ice',h=ice?44:64,w=ice?50:58;
    glow(x,y+3,w,'#0c30486b');
    path([[x-w,y],[x-w*.57,y-h*.45],[x-w*.31,y-h*.41],[x+w*.03,y-h],[x+w*.30,y-h*.77],[x+w*.47,y-h*.30],[x+w*.69,y-h*.43],[x+w,y]],gradient(x,y-h,x+10,y,[[0,ice?'#ecffff':'#bfcece'],[.35,ice?'#97e8f1':'#627582'],[1,ice?'#2c87aa':'#263c51']]));
    path([[x+w*.03,y-h],[x+w*.30,y-h*.77],[x+w*.48,y-h*.24],[x+w*.25,y-h*.37],[x+w*.34,y]],ice?'#69c5dd':'#455867');
    path([[x-w,y],[x-w*.57,y-h*.45],[x-w*.33,y-h*.40],[x-w*.48,y-h*.3]],ice?'#dcf8fa':'#bed4d9');
    if(!ice){g.strokeStyle='#754d42';g.lineWidth=3;g.beginPath();g.moveTo(x+10,y-h+6);g.lineTo(x+10,y-h-21);g.stroke();path([[x+10,y-h-21],[x+31,y-h-17],[x+10,y-h-11]],'#ec8357')}
    g.strokeStyle='#cdece9aa';g.lineWidth=2;g.beginPath();g.ellipse(x,y+1,w,3,0,0,Math.PI);g.stroke();
  }
  function beacon(x,y,lit,t){
    g.fillStyle='#4f4950';for(let j=-34;j<35;j+=17)g.fillRect(x+j,y-4,4,18);
    g.fillStyle='#bfa77b';g.fillRect(x-41,y-7,83,6);
    path([[x-17,y-8],[x-10,y-83],[x+8,y-83],[x+15,y-8]],'#e6dbc0');
    path([[x-13,y-58],[x+10,y-58],[x+12,y-42],[x-14,y-42]],'#ae5448');
    g.fillStyle='#273e50';g.fillRect(x-14,y-101,27,19);
    g.fillStyle=lit?'#ffe39a':'#7cb7ae';g.fillRect(x-9,y-98,17,13);
    path([[x-17,y-102],[x,y-116],[x+17,y-102]],'#bd6453');
    if(lit){glow(x,y-92,65,'#ffc47780');star(x,y-93,9,'#fff0bc');}
    else glow(x,y-92,23+3*Math.sin(t*4),'#a6ffcc70');
  }
  function fireworks(t){
    for(let n=0;n<4;n++){
      const p=(t*.52+n*.29)%1,x=W*(.48+n*.14),y=H*(.20+.07*(n%2));
      for(let i=0;i<22;i++){
        const a=i*Math.PI/11,r=p*(46+9*n);
        circle(x+Math.cos(a)*r,y+Math.sin(a)*r+p*p*12,1.8*(1-p)+.6,['#ffdfa0','#ecaa94','#cdf6ee'][n%3]);
      }
    }
  }
  function vessel(img,x,base,width,t){
    if(x<-width||x>W+width)return;
    const height=width*img.naturalHeight/img.naturalWidth;
    g.save();g.translate(x,base+wave(x,t)*.5);g.rotate(.012*Math.sin(t*1.3));
    g.drawImage(img,-width/2,-height*.94,width,height);g.restore();
  }
  function station(x,y,inspection){
    const width=214;
    if(x<-width/2||x>W+width/2)return;
    const sw=stationPainting.naturalWidth/2,sh=stationPainting.naturalHeight*.87;
    const height=width*sh/sw;
    g.save();g.globalAlpha=.94;
    g.drawImage(stationPainting,inspection?sw:0,0,sw,sh,x-width/2,y-height,width,height);
    g.restore();
  }
  function drawCourse(s,t,base,v){
    const p=s.plan?.course;
    const length=s.plan?.size??4000;
    const distance=s.endless?s.distance%length:s.distance;
    const position=at=>anchor+65+at-distance;
    const shoreY=base-H*.10;
    if(p===0||p===2||(s.endless&&s.stage%3===0))station(anchor+(length*.24-distance)*.65,shoreY,false);
    if(p===0||p===3||(s.endless&&s.stage%3===1))station(anchor+(length*.77-distance)*.65,shoreY,true);
    if(s.endless)return;
    if(p===1){
      const x=anchor+voyages.breakerAt(s.sailingTime)-s.distance;
      g.save();g.strokeStyle='#c7f8f563';g.lineWidth=2;g.setLineDash([14,10]);g.beginPath();
      g.moveTo(x-280,base+3);g.lineTo(x-35,base-12);g.stroke();g.restore();
      vessel(breaker,x,base-22*v,185,t);
    }
    if(p===3){
      vessel(steamer,anchor+voyages.mailAt(s.sailingTime)-s.distance,base-35*v,190,t);
      const x=position(length*.72);if(x>-25&&x<W+25){
        g.save();g.translate(x,base);path([[-17,0],[-10,-12],[-5,-13],[-3,-48],[3,-48],[6,-13],[12,-12],[17,0]],'#c84e3b');
        g.fillStyle='#ffe9bd';g.fillRect(-5,-32,10,5);glow(0,-49,9,'#ff9d5eaa');g.restore();
      }
    }
    if(p===4){
      for(let j=0;j<s.escorts;j++)vessel(j?steamer:breaker,anchor-105-j*92,base-35-j*23,90-j*8,t+j);
    }
    if(s.landmark&&p<4)vessel(rewards[p],position(length-330),base-50,115,t*.2);
    if(s.landmark&&p===4&&distance>length-1200)fireworks(t);
  }
  function reaction(pose,t){
    const x=W-80,y=H*.32,r=Math.min(54,H*.065);
    g.save();circle(x,y,r+3,'#d8ba80');circle(x,y,r,'#1c3745');g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.clip();
    const a=pose.naturalWidth/1536,b=pose.naturalHeight/1024;
    g.drawImage(pose,815*a,(28+3*Math.sin(t*3))*b,360*a,360*b,x-r,y-r,r*2,r*2);g.restore();
  }
  function localPoint(element,clientX,clientY){
    const rect=element.getBoundingClientRect();
    const x=(clientX-rect.left)/rect.width, y=(clientY-rect.top)/rect.height;
    return getComputedStyle(canvas).getPropertyValue('--quarter-turn').trim()==='1'
      ? {x:y,y:1-x} : {x,y};
  }
  function aim(clientX,clientY){
    const point=localPoint(canvas,clientX,clientY);
    return {x:point.x*W,y:(.79-point.y)*H/Math.min(1,H/650)};
  }
  function paintedRocket(x,y,angle,hostile,t){
    g.save();g.translate(x,y);g.rotate(angle);
    const metal=hostile?'#ef867b':'#84dfd0',flame=hostile?'#ff966e':'#ffcf72';
    glow(-11,0,15,hostile?'#ff745370':'#ffc54b70');
    path([[-10,-3],[-22-4*Math.sin(t*40),0],[-10,3]],flame);
    path([[-6,-3],[-12,-9],[-12,9],[-6,3]],metal);
    path([[-10,-4],[4,-4],[13,0],[4,4],[-10,4]],'#fff0cb');
    path([[3,-4],[13,0],[3,4]],metal);g.restore();
  }
  function drawBattle(s,t,base,v){
    const f=s.fight;
    if(!f?.open)return;
    const py=h=>base-h*v;
    if(f.wave){
      const x=f.wave.x;
      g.beginPath();g.moveTo(x-80,base+4);g.bezierCurveTo(x-50,base,x-25,py(52),x+16,py(50));g.bezierCurveTo(x-9,py(39),x+21,base,x+74,base+5);g.closePath();
      g.fillStyle=gradient(x,py(51),x,base+5,[[0,'#effff5'],[.3,'#76d9e0'],[.65,'#3185a6'],[1,'#164867aa']]);g.fill();
      for(let j=0;j<10;j++)circle(x+j*4-20,py(48-Math.cos(j)*3)+Math.sin(t*7+j)*3,1.5,'#ecffff');
    }
    const selected=battle.targetAt(s,f.rocketAim||f.aimed);
    for(const e of f.foes){
      const w=e.kind==='mini'?78:e.kind==='boss'?92:38;
      const barY=py(e.y)-e.r-11;
      if(e.maneuver==='warn'){
        g.save();g.strokeStyle='#ff9879';g.lineWidth=4;g.setLineDash([16,10]);g.beginPath();g.moveTo(145,py(e.lane));g.lineTo(e.x,py(e.lane));g.stroke();g.restore();
      }else if(e.maneuver==='cool'){glow(e.x,py(e.y),69,'#ffcd7399')}

      if(e.kind!=='gift'){
        g.fillStyle='#102333ed';g.fillRect(e.x-w/2-2,barY-2,w+4,8);
        g.fillStyle=e.kind==='mini'?'#f8bd76':'#ff9888';g.fillRect(e.x-w/2,barY,w*Math.max(0,e.hp/(e.max||e.hp)),4);
      }
      if(e===selected){
        g.save();g.strokeStyle=f.reload?'#e2bf9e':'#a0fff0';g.lineWidth=2.4;
        for(let i=0;i<4;i++){g.beginPath();g.arc(e.x,py(e.y),e.r+7,i*Math.PI/2+.13,i*Math.PI/2+1.04);g.stroke()}g.restore();
      }
      if(e.kind==='ward'){
        const x=e.x,y=py(e.y);
        g.save();g.translate(x,y);g.rotate(t*1.1);glow(0,0,48,'#9df8ff99');
        for(let i=0;i<4;i++){g.rotate(Math.PI/2);path([[0,-26],[7,-6],[0,0],[-7,-6]],'#bcfaff')}
        circle(0,0,9,'#ffe6a9');g.restore();continue;
      }
      if(e.kind==='boss'&&e.barrier>0){
        g.save();g.strokeStyle='#9eeefb';g.lineWidth=3;g.setLineDash([17,8]);
        g.beginPath();g.ellipse(e.x,py(e.y),98,79,0,0,Math.PI*2);g.stroke();g.restore();
      }
      const img=enemyArt[Math.floor(e.sprite/6)],i=e.sprite%6;
      const sw=img.naturalWidth/3,sh=img.naturalHeight/2;
      const size=e.kind==='boss'?190:e.kind==='mini'?146:e.kind==='treasurer'?120:e.kind==='gift'?75:84;
      const h=size*sh/sw;
      g.save();g.translate(e.x,py(e.y));g.rotate(e.kind==='boss'?Math.max(-.28,Math.min(.28,-(e.vy||0)*.0016)):Math.sin(t*2+e.sprite)*.035);
      g.drawImage(img,(i%3)*sw,Math.floor(i/3)*sh,sw,sh,-size/2,-h/2,size,h);
      if(e.hit>0){
        // Additive repaint makes the struck enemy flash bright for a moment.
        g.globalCompositeOperation='lighter';g.globalAlpha=Math.min(.6,e.hit*4.5);
        g.drawImage(img,(i%3)*sw,Math.floor(i/3)*sh,sw,sh,-size/2,-h/2,size,h);
      }
      g.restore();
      if(e.weapon){
        const x=e.x-12,y=py(e.y)+10,mark=e.mark||{x:245+s.sway,y:s.lift+46};
        const angle=Math.atan2(py(mark.y)-y,mark.x-x);
        if(e.weapon==='rocket')paintedRocket(x-5,y,angle,true,t);
        else{
          g.save();g.translate(x,y);g.rotate(angle);circle(0,0,8,'#7d5c5a');
          g.fillStyle='#69474a';g.fillRect(0,-5,24,9);g.fillStyle='#e4b084';g.fillRect(1,-4,24,3);g.restore();
        }
      }
      if(e.kind==='boss'&&s.plan.port>=10){
        const chapter=Math.floor(s.plan.port/10),x=e.x+47,y=py(e.y)-31;
        g.save();g.translate(x,y);g.rotate(.10*Math.sin(t*3));
        path([[0,-22],[35,-17],[31,-7],[37,1],[0,-3]],'hsl('+chapter*37+',48%,40%)');
        g.fillStyle='#e4c78f';g.fillRect(-2,-24,3,31);
        g.font='bold 13px Georgia';g.textAlign='center';g.fillStyle='#fff2bd';g.fillText(['','✦','♜','⚓','✉','❄','⚙','◇','☾','♛'][chapter],16,-6);g.restore();
      }
      if(e.kind==='treasurer'){
        circle(e.x,py(e.y)+25,13,'#976522');circle(e.x,py(e.y)+24,10,'#efc674');
        star(e.x,py(e.y)+24,7,'#97703e');
      }
      if(e.kind==='thief')paintedSack(e.x,py(e.y-25),t);
      const mark=e.mark||e.echo?.target;
      if(mark){
        g.save();g.strokeStyle=e.echo?'#ffbf93':'#ffc9e2';g.lineWidth=1.8;g.globalAlpha=.78;
        g.setLineDash([7,10]);g.beginPath();g.moveTo(e.x-20,py(e.y));g.lineTo(mark.x,py(mark.y));g.stroke();
        g.setLineDash([]);g.lineWidth=2.4;g.beginPath();g.arc(mark.x,py(mark.y),12+4*Math.sin(t*12),0,Math.PI*2);g.stroke();g.restore();
      }
    }
    if(f.sack)paintedSack(f.sack.x,py(f.sack.y),t);
    for(const o of f.ice){
      if(o.rocket){paintedRocket(o.x,py(o.y),Math.atan2(-o.dy*v,o.dx),true,t);continue}
      glow(o.x,py(o.y),19,'#d4a8ffbd');
      path([[o.x-12,py(o.y)],[o.x-1,py(o.y)-8],[o.x+12,py(o.y)],[o.x+1,py(o.y)+8]],'#d198fa');
      path([[o.x-12,py(o.y)],[o.x,py(o.y)-6],[o.x+3,py(o.y)]],'#fff3ff');
    }
    for(const b of f.shots){
      g.strokeStyle=battle.ammoTypes[b.ammo].color;g.lineWidth=b.ammo===2?6:3;g.beginPath();g.moveTo(b.x-b.dx*.025,py(b.y-b.dy*.025));g.lineTo(b.x,py(b.y));g.stroke();
      star(b.x,py(b.y),6,'#fff3bb');
    }
    const m=battle.gun(s);
    g.save();g.translate(m.x-26,py(m.y+3));g.rotate(-.35);
    g.fillStyle='#244954';g.fillRect(-14,-6,30,12);g.fillStyle='#ddbc86';g.fillRect(-10,-7,5,14);g.restore();
    if(!f.reload)paintedRocket(m.x-25,py(m.y+7),-.35,false,t);
    for(const missile of f.rockets)paintedRocket(missile.x,py(missile.y),-missile.angle,false,t);
    g.save();g.translate(m.x,py(m.y));g.scale(1,v);g.rotate(-f.angle);
    if(f.stickFire){
      g.save();g.setLineDash([8,8]);g.lineDashOffset=-t*60;g.strokeStyle='#fce5abcc';g.lineWidth=2.4;g.beginPath();g.moveTo(56,0);g.lineTo(330,0);g.stroke();g.restore();
    }
    const recoil=f.flash>.35?-4:0;
    g.fillStyle='#253e49';g.fillRect(recoil,-7,41,16);g.fillStyle='#d4ac68';g.fillRect(recoil,-6,43,4);
    for(const x of [12,23,36]){g.fillStyle='#a17b57';g.fillRect(recoil+x,-8,4,18)}
    if(s.mods.twin){g.fillStyle='#9d7954';g.fillRect(recoil+4,-13,41,5);g.fillStyle='#ffe1a0';g.fillRect(recoil+4,-14,41,2)}
    if(f.flash>.35){glow(52+recoil,0,34,'#ffd57aaa');star(49+recoil,0,16+4*Math.random(),'#ffdf86')}circle(0,0,12,'#a17d4d');circle(-1,-1,7,'#e3c78f');g.restore();
    if(f.pulse>0){g.strokeStyle='rgba(184,255,250,'+(f.pulse/.7)+')';g.lineWidth=3;g.beginPath();g.arc(245,py(s.lift+40),Math.max(1,(1-f.pulse/.7)*390),0,Math.PI*2);g.stroke()}
    for(const p of f.sparks)circle(p.x,py(p.y),Math.max(.8,p.life*6),p.color);
    for(const r of f.rings){
      const k=1-r.life/r.total;
      g.save();g.globalAlpha=r.life/r.total;g.strokeStyle=r.color;g.lineWidth=2+6*(1-k);
      g.beginPath();g.arc(r.x,py(r.y),Math.max(1,r.max*(.25+.75*Math.sqrt(k))),0,Math.PI*2);g.stroke();g.restore();
    }
    for(const x of f.texts){
      g.save();g.globalAlpha=Math.min(1,x.life*2.2);g.font='bold '+x.size+'px "Segoe UI", sans-serif';g.textAlign='center';
      g.lineWidth=4;g.strokeStyle='#10243a';g.strokeText(x.text,x.x,py(x.y));g.fillStyle=x.color;g.fillText(x.text,x.x,py(x.y));g.restore();
    }
    // Warn about raiders that are about to enter from the right edge.
    for(const e of f.foes){
      if(e.dead||e.kind==='gift'||e.x<=1185)continue;
      const y=Math.max(40,Math.min(H-60,py(e.y))),pulse=.6+.4*Math.sin(t*10);
      g.save();g.globalAlpha=pulse;path([[W-8,y],[W-30,y-14],[W-30,y+14]],'#ff9d82');
      g.font='bold 18px "Segoe UI", sans-serif';g.textAlign='center';g.fillStyle='#ffe3c6';g.fillText('!',W-44,y+6);g.restore();
    }
    const reticle=f.rocketAim||(f.mouse?f.aimed:null);
    if(reticle){
      const x=reticle.x,y=py(reticle.y);
      g.strokeStyle='#ffe69a';g.lineWidth=1.6;g.beginPath();g.arc(x,y,10,0,Math.PI*2);g.moveTo(x-16,y);g.lineTo(x-6,y);g.moveTo(x+6,y);g.lineTo(x+16,y);g.stroke();
    }
  }
  function render(s,t){
    const quake=s.mode==='play'?s.shake||0:0;
    if(quake){
      // Zoom in slightly while shaking so the canvas edges never show.
      const k=1+quake*.0022,sx=(Math.random()-.5)*quake,sy=(Math.random()-.5)*quake;
      g.setTransform(ratio*k,0,0,ratio*k,(sx-W*(k-1)/2)*ratio,(sy-H*(k-1)/2)*ratio);
    }else g.setTransform(ratio,0,0,ratio,0,0);
    const menu=s.mode==='menu';
    if(!coast.naturalWidth||!santa.naturalWidth){g.fillStyle='#0b2540';g.fillRect(0,0,W,H);return}
    field(s,t,menu);
    if(!menu&&s.plan?.port>=10){
      const hue=[0,185,48,30,308,200,12,270,138,215][Math.floor(s.plan.port/10)];
      g.fillStyle='hsla('+hue+',52%,45%,.095)';g.fillRect(0,0,W,H);
    }
    if(menu){
      const narrow=H>W*1.1;
      ship(narrow?W*.64:W*.72,H*(narrow?.87:.84),Math.min(W*(narrow?.70:.47),H*.90),t);return;
    }
    const base=H*.79, vertical=Math.min(1,H/650), cx=anchor;
    drawCourse(s,t,base,vertical);
    const fog=s.plan?.course===2,beam=W*(.5+.53*Math.sin(t*1.48));
    if(fog){
      g.fillStyle=gradient(0,H*.44,0,base+12,[[0,'#cfdbde05'],[.57,'#d9e1e253'],[1,'#bacbd638']]);g.fillRect(0,H*.44,W,base-H*.44+12);
      path([[W*.79,H*.39],[beam-90,base+8],[beam+90,base+8]],'#ffe4a52c');
    }
    for(const o of s.objects){
      if(o.done&&o.type!=='dock')continue;
      const x=cx+65+o.at-s.distance;
      if(x<-110||x>W+100)continue;
      const y=base+wave(x,t);
      if(o.type==='dock')beacon(x,y,o.delivered,t);
      else if(o.type==='ice'||o.type==='rock'){
        g.save();g.translate(x,y);g.scale(1,vertical);
        if(fog&&o.type==='rock')g.globalAlpha=Math.max(.09,1-Math.abs(x-beam)/135,x<cx+185?.58:0);
        if(o.type==='ice'&&s.plan?.course===1&&o.at<voyages.breakerAt(s.sailingTime)&&voyages.inWake(s))g.scale(1.15,.30);
        hazard(o.type,0,0);g.restore();
      }
      else if(o.type==='energyDrink'||o.type==='vodka'){
        const falling=Math.max(0,Math.min(1,(o.at-s.distance-520)/350));
        floatingDrink(o.type,x,base-(o.height+145*falling*falling)*vertical,t);
      }else if(o.type==='module'){
        moduleCrate(o,x-65,base-o.height*vertical,t);
      }else if(o.type==='skyStar'){
        const sx=x-65,sy=base-o.height*vertical;
        glow(sx,sy,28,'#62eeea80');
        star(sx,sy,15,'#227c91');star(sx,sy-1,12,'#a7fff3');star(sx,sy-2,6,'#fffde2');
      }else gem(o,x,base-o.height*vertical,t);
    }
    const width=Math.min(275,H*.4),pose=s.fight.flash>0||s.fight.deployPose>0?determined:s.wobble>0?dizzy:s.power>0?spark:santa;
    const ghost=voyages.ghostAt(s.ghost,s.time);
    if(ghost){
      const gx=cx+ghost.distance-s.distance;
      if(gx>-width&&gx<W+width){
        g.save();g.globalAlpha=.35;ship(gx,base-24,width*.94,t,ghost.lift*vertical);
        g.globalAlpha=.92;g.fillStyle='#e9fff5';g.font='600 13px "Segoe UI"';g.textAlign='center';g.fillText('Лучший рейс',gx,base-ghost.lift*vertical-width*.66-26);g.restore();
      }
    }
    if(s.thrusting)jets(cx+s.sway,base-s.lift*vertical+wave(cx+s.sway,t),width,t);
    ship(cx+s.sway,base,width,t,s.lift*vertical,s.vy,s.boost>0,s.shield,s.invul>0&&Math.floor(t*9)%2===0,s.sway*.008,pose);
    drawBattle(s,t,base,vertical);
    const remark=document.getElementById('santaRemark');
    if(!remark.hidden){
      remark.style.left=((cx+s.sway)/W*100)+'%';
      remark.style.top=(Math.max(H*.32,base-s.lift*vertical-width*.45)/H*100)+'%';
    }
    if(s.wobble>3.2||s.power>5.2||pose===determined)reaction(pose,t);
    for(const p of s.popups){
      g.save();g.globalAlpha=Math.min(1,p.life*2);
      g.font='bold 20px "Segoe UI", sans-serif';g.textAlign='center';g.lineWidth=4;g.strokeStyle='#10324c';g.strokeText(p.text,cx+74,base-(p.height+36)*vertical-(1-p.life)*30);
      g.fillStyle=p.color;g.fillText(p.text,cx+74,base-(p.height+36)*vertical-(1-p.life)*30);g.restore();
    }
    if(s.mode==='play')overlays(s,t);
    if(s.mode==='result'&&s.arrived&&s.lights>0)fireworks(t);
  }
  function overlays(s,t){
    g.setTransform(ratio,0,0,ratio,0,0);
    if(s.whiteout>0){g.fillStyle='rgba(255,243,214,'+Math.min(.85,s.whiteout)+')';g.fillRect(0,0,W,H)}
    if(s.hurt>0){
      const grad=g.createRadialGradient(W/2,H/2,H*.35,W/2,H/2,W*.62);
      grad.addColorStop(0,'transparent');grad.addColorStop(1,'rgba(255,70,50,'+(s.hurt*1.1)+')');
      g.fillStyle=grad;g.fillRect(0,0,W,H);
    }
    const b=s.fight?.banner;
    if(b){
      const age=(b.boss?2.2:1.3)-b.life,grow=Math.min(1,age/.16),fade=Math.min(1,b.life/.35);
      const size=(b.boss?46:30+Math.min(4,b.level)*5)*(1.35-.35*grow);
      g.save();g.globalAlpha=fade;g.translate(W/2,H*(b.boss?.47:.53));g.rotate(b.boss?0:-.035);
      g.font='italic 700 '+size+'px Georgia, "Times New Roman", serif';g.textAlign='center';g.textBaseline='middle';
      g.lineWidth=size*.16;g.strokeStyle='#0b1e33';g.strokeText(b.text,0,0);
      g.fillStyle=b.boss?(b.level?'#ffe08a':'#ffb4a4'):b.level>=4?'#ffd36b':'#fff1c4';g.fillText(b.text,0,0);g.restore();
    }
  }
  return {ready,render,aim,localPoint};
})();
