'use strict';
// Combat coordinates use the same 1200-unit horizontal world as the sea.
// Height is measured upwards from the waterline, including during a jump.
const battle=(()=>{
  const bosses=[
    ['Капитан Иней',1,'Ледяная метка','aim'],
    ['Адмирал Филин',2,'Двойной залп','pair'],
    ['Смотритель Безогонь',10,'Блуждающий огонь','weave'],
    ['Лис Почтальон',6,'Почтовый экспресс','dash'],
    ['Кракен Курантов',4,'Отлив и прилив','tide'],
    ['Барон Заводила',3,'Заводная свита','flock'],
    ['Хрустальный Змей',9,'Хрустальный веер','fan'],
    ['Механик Морж',8,'Паровые кольца','weave'],
    ['Граф Паровоз',7,'Полярный экспресс','pair'],
    ['Король Белой Бури',5,'Королевская метель','crown']
  ];
  const titles=['Лоцман','Дозорный','Архивариус','Курьер','Командор','Часовщик','Заклинатель','Машинист','Канцлер','Повелитель'];
  const houses=['','Погасших Маяков','Медных Колоколов','Оловянных Бурь','Пропавших Писем','Осколков','Чёрного Пепла','Кривых Зеркал','Полярных Искр','Долгой Ночи'];
  const patterns=['aim','pair','weave','dash','tide','flock','fan','spiral','gate','crown'];
  for(let p=10;p<100;p++){
    const chapter=Math.floor(p/10),role=p%10,form=bosses[(role+chapter*3)%10];
    bosses.push([titles[role]+' '+houses[chapter],form[1],form[2],patterns[(role+chapter)%10]]);
  }
  function init(s){
    s.fight={foes:[],shots:[],ice:[],sparks:[],rockets:[],reload:0,nextRaid:880,nextGift:3200,nextWave:4700,wave:null,raid:0,raidersSent:0,mini:null,miniCount:0,
      ammo:0,stickFire:false,aimed:null,angle:.13,mouse:false,keyboard:false,delay:0,flash:0,deployPose:0,open:false,
      boss:null,defeated:false,kills:0,rescued:0,swells:0,parries:0,horn:0,pulse:0,patrol:0,nextTheft:2550,sack:null,
      aimAngle:null,rings:[],texts:[],banner:null,chain:0,chainTime:0,finale:0,booms:[]};
  }
  function gun(s){return {x:321+s.sway,y:s.lift+51}}
  function clearInput(s){if(s.fight){s.fight.mouse=false;s.fight.keyboard=false;s.fight.stickFire=false}}
  function burst(f,x,y,color,count=12){
    for(let i=0;i<count;i++){
      const a=i*2.39996, speed=30+(i%5)*23;
      f.sparks.push({x,y,dx:Math.cos(a)*speed,dy:Math.sin(a)*speed,life:.32+(i%4)*.08,color});
    }
  }
  function ring(f,x,y,max,color,life=.45){f.rings.push({x,y,max,color,life,total:life})}
  function label(f,x,y,text,color='#fff1c4',size=22){f.texts.push({x,y,text,color,size,life:.9})}
  // Bigger blast for kills: debris, a shockwave ring and a short camera shake.
  function blast(s,e,scale=1){
    const f=s.fight;
    burst(f,e.x,e.y,'#ffda81',Math.round(14*scale));burst(f,e.x,e.y,'#ff9a5c',Math.round(8*scale));
    ring(f,e.x,e.y,(e.r||30)*2.2*scale,'#ffe7b0');
    juice(4+5*scale,scale>1.5?45:18);
  }
  function chainKill(s,e){
    const f=s.fight;
    f.chain=f.chainTime>0?f.chain+1:1;f.chainTime=2.4;
    if(f.chain<2){if(Math.random()<.22)santaTalk('kill');return}
    const names=['','','Двойной!','Тройной!','Шторм!','Полярный шторм!'];
    const bonus=40*f.chain;s.score+=bonus;
    f.banner={text:(names[f.chain]||'Легенда фьорда!')+'  +'+bonus,life:1.3,level:f.chain};
    soundtrack.fx('combo',f.chain);juice(3+f.chain,20);
    if(f.chain===3||f.chain>=5)santaTalk('combo',true);
  }
  function horn(s){
    const f=s.fight;if(s.mode!=='play'||!f.open||f.horn>0)return;
    const intercepted=f.parries;f.horn=10-s.ranks.horn;f.pulse=.7;
    for(const p of f.ice)if(Math.hypot(p.x-245,p.y-s.lift-45)<390){p.dead=true;f.parries++;s.score+=15;burst(f,p.x,p.y,'#b4fffc')}
    if(f.parries>intercepted)santaTalk('parry');
    soundtrack.fx('horn');
  }
  function summon(s){
    const f=s.fight,p=s.plan.port,config=bosses[p],hp=560+Math.ceil(2.8*p);
    f.foes=[];f.ice=[];f.shots=[];f.rockets=[];f.reload=0;f.wave=null;f.sack=null;f.open=true;f.angle=.16;
    f.boss={x:1050,y:145,hp,max:hp,phase:0,barrier:0,age:0,wait:3.5,n:0,kind:'boss',sprite:config[1],r:68};
    f.foes.push(f.boss);f.deployPose=1.5;s.energy=Math.max(s.energy,55);
    say(config[0]+': '+(bossTaunts[config[1]]||'«Дальше хода нет!»'),3.8);
    soundtrack.fx('alarm');juice(10,[60,40,60]);
    f.banner={text:'БОСС · '+config[0],life:2.2,level:0,boss:true};
    setTimeout(()=>santaTalk('boss',true),1800);
  }
  function addBird(f,x,y,port,slot=0){
    const variety=Math.min(6,2+Math.floor(port/18));
    const role=(f.raid+Math.floor(y/50)+port)%variety;
    const rig=(slot+f.raid)%5,weapon=rig===0?'turret':rig===1?'rocket':null;
    const hp=4+port*.075+(weapon?2:0)+(role===3?2:0);
    f.foes.push({kind:'bird',role,weapon,sprite:[0,2,6,9,3,7][role],x,y,home:y,r:32,hp,max:hp,age:0,n:f.raid+slot,wait:.9+(x%83)/110});
  }
  function reinforcement(s,p){
    const f=s.fight,budget=56+p;
    if(s.distance<f.nextRaid||s.plan&&f.raidersSent>=budget)return;
    const group=2+(f.raid%3===2?1:0)+Math.floor(p/35);
    const n=s.plan?Math.min(group,budget-f.raidersSent):group;
    for(let i=0;i<n;i++)addBird(f,1160+i*90,110+(f.raid*71+i*53)%175,p,i);
    f.raidersSent+=n;f.raid++;
    f.nextRaid=s.plan?880+(s.plan.size-2600)*f.raidersSent/budget:s.distance+1950-p*4;
  }
  function startMini(s,p){
    const f=s.fight,index=f.miniCount++,hp=205+Math.ceil(1.6*p)+index*30;
    f.mini={kind:'mini',name:index?'Ракетный почтмейстер':'Броненосец «Шишка»',sprite:index?7:8,
      weapon:index?'rocket':'turret',x:1160,y:180,hp,max:hp,r:58,age:0,n:0,wait:1.6};
    f.foes.push(f.mini);say(f.mini.name+' перекрывает путь. Целься ракетой!',3);
    soundtrack.fx('alarm');f.banner={text:'МИНИ-БОСС · '+f.mini.name,life:1.8,level:0,boss:true};
  }
  function ramPass(s,e,dt){
    const phase=e.age%8.8;
    const next=phase<3.3?'sweep':phase<4.7?'warn':phase<5.7?'rush':phase<7.5?'cool':'climb';
    if(next!==e.maneuver){
      e.fromX=e.x;e.fromY=e.y;e.maneuver=next;
      if(next==='warn'){
        e.lane=s.lift>120?220:52;e.ramHit=false;
        say(e.lane===52?'Низкий таран! Взлетай!':'Таран в небе! Сбрось высоту!',1.5);
      }
      if(next==='cool')santaTalk('opening');
    }
    let x,y,step;
    if(next==='sweep'){
      x=847+154*Math.sin(phase*1.8);y=200+101*Math.sin(phase*2);
      e.x+=(x-e.x)*(1-Math.exp(-4*dt));e.y+=(y-e.y)*(1-Math.exp(-4*dt));
      if(windUp(s,e,dt))fireBird(s,e,s.plan.port);
      return;
    }
    if(next==='warn'){x=985;y=e.lane;step=(phase-3.3)/1.4}
    if(next==='rush'){x=165;y=e.lane;step=(phase-4.7)}
    if(next==='cool'){x=450;y=e.lane+22;step=Math.min(1,(phase-5.7)/1.4)}
    if(next==='climb'){x=845;y=200;step=(phase-7.5)/1.3}
    step=Math.max(0,Math.min(1,step));step=step*step*(3-2*step);
    e.x=e.fromX+(x-e.fromX)*step;e.y=e.fromY+(y-e.fromY)*step;
    if(next==='rush'&&!e.ramHit&&Math.abs(e.x-245-s.sway)<84&&Math.abs(e.y-s.lift-46)<53){
      e.ramHit=true;if(!s.invul)impact();
    }
  }
  function targetAt(s,point){
    if(!point)return null;
    let nearest=null,best=Infinity;
    for(const e of s.fight.foes){
      const d=Math.hypot(point.x-e.x,point.y-e.y);
      if(!e.dead&&e.kind!=='gift'&&e.x>=0&&e.x<=1200&&d<=e.r+18&&d<best){nearest=e;best=d}
    }
    return nearest;
  }
  function launchRocket(s,point){
    const f=s.fight;
    if(s.mode!=='play'||!f.open||f.reload>0)return;
    const target=targetAt(s,point);
    if(!target){say('Выбери противника в зоне прицела.',1.2);return}
    const m=gun(s);
    f.rockets.push({x:m.x-28,y:m.y+4,angle:1.15,life:3.4,target});
    f.reload=5;soundtrack.fx('rocket');soundtrack.fx('whoosh');santaTalk('rocket');
  }
  function moveRockets(s,dt){
    const f=s.fight;
    for(const m of f.rockets){
      const e=m.target;
      if(e.dead||!f.foes.includes(e)){m.life=0;continue}
      const dx=e.x-m.x,dy=e.y-m.y,d=Math.hypot(dx,dy);
      if(d<=e.r+670*dt){
        hit(s,e,34);burst(f,m.x,m.y,'#ffcb82',18);ring(f,m.x,m.y,95,'#ffcf86');
        if(!e.dead)soundtrack.fx('boom');juice(8,30);m.life=0;continue;
      }
      const a=Math.atan2(dy,dx);
      m.angle+=Math.atan2(Math.sin(a-m.angle),Math.cos(a-m.angle))*(1-Math.exp(-8*dt));
      m.x+=670*Math.cos(m.angle)*dt;m.y+=670*Math.sin(m.angle)*dt;m.life-=dt;
    }
    f.rockets=f.rockets.filter(m=>m.life>0);
  }
  function orb(s,source,angle,speed,curve=0){
    s.fight.ice.push({x:source.x-20,y:source.y,dx:Math.cos(angle)*speed,dy:Math.sin(angle)*speed,curve,age:0});
  }
  function windUp(s,e,dt){
    e.wait-=dt;
    if(e.wait<=.85&&!e.mark)e.mark={x:245+s.sway,y:s.lift+44};
    return e.wait<=0;
  }
  function fireAt(s,e,target,speed,offset=0,curve=0){
    const angle=Math.atan2(target.y-e.y,target.x-(e.x-20));
    orb(s,e,angle+offset,speed,curve);
  }
  function fireBird(s,e,port){
    const speed=218+port*1.25;
    if(e.weapon==='rocket'){
      const a=Math.atan2(e.mark.y-e.y,e.mark.x-e.x);
      s.fight.ice.push({x:e.x-18,y:e.y,dx:Math.cos(a)*speed,dy:Math.sin(a)*speed,age:0,curve:0,rocket:true});
    }else if(e.weapon==='turret'){
      fireAt(s,e,e.mark,speed);
      e.echo={target:e.mark,delay:.18,speed:speed+22,remaining:2};
    }else if(e.role===4){
      // Frost scribes sweep a pair of curved paths across the marked altitude.
      for(const side of [-1,1])fireAt(s,e,e.mark,speed*.86,side*.08,side*95);
    }else if(e.role===5){
      fireAt(s,e,e.mark,speed*.9);
      e.echo={target:{x:e.mark.x,y:e.mark.y<140?215:48},delay:.65,speed:speed*1.15};
    }else if(e.role===2){fireAt(s,e,e.mark,speed,0,88)}else if(e.role===3){for(const a of [-.22,0,.22])fireAt(s,e,e.mark,speed,a)}else if(e.n%2===0){
      for(const offset of [-.13,.13])fireAt(s,e,e.mark,speed,offset);
    }else{
      fireAt(s,e,e.mark,speed);
      e.echo={target:e.mark,delay:.32,speed:speed+35};
    }
    e.mark=null;e.n++;e.wait=2.9-port*.009;
  }
  function attack(s,b){
    const port=s.plan.port;
    const config=bosses[port], phase=b.hp<b.max*.5,kind=(config[3]==='crown'||b.phase>0&&b.n%3===1)?patterns[(port+b.n+b.phase*3)%9]:config[3];
    const speed=230+port*1.15;
    if(port>=20&&b.phase>0&&b.n%4===0){
      // Each squadron adds a secondary pattern to its flagship's normal volley.
      const chapter=Math.floor(port/10);
      if(chapter%3===0)addBird(s.fight,b.x,260,port);
      else if(chapter%3===1)s.fight.wave={x:b.x+100,speed:280+port*.4};
      else for(const side of [-1,1])fireAt(s,b,b.mark,speed*.8,side*.19,side*60);
    }
    if(kind==='spiral')for(const dir of [-1,1])fireAt(s,b,b.mark,speed,dir*.11,dir*90);
    if(kind==='gate'){
      const gap=b.n%3;
      for(let lane=0;lane<3;lane++)if(lane!==gap)fireAt(s,b,{x:245,y:48+lane*112},speed*.9);
    }
    if(kind==='tide'&&!s.fight.wave)s.fight.wave={x:1180,speed:255};
    if(kind==='flock')addBird(s.fight,1030,200,port);
    const offsets=kind==='fan'?[-.20,0,.20]:kind==='pair'?[-.09,.09]:[0];
    for(const offset of offsets)fireAt(s,b,b.mark,speed*(kind==='dash'?1.32:1),offset,kind==='weave'?65:0);
    if(phase){
      // Alternate the delayed shot between the marked altitude and a second flight path.
      const height=b.n%2?b.mark.y:(b.mark.y<165?240:50);
      b.echo={target:{x:b.mark.x,y:height},delay:.48,speed:speed+50};
    }
    b.mark=null;b.n++;b.wait=(phase?2.8:3.45)-port*.009;
  }
  const ammoTypes=[
    {name:'Очередь',angles:[0],speed:920,interval:.14,life:1.8,damage:2,color:'#ffdf90'},
    {name:'Веер',angles:[-.14,0,.14],speed:790,interval:.34,life:.77,damage:2,color:'#a4f8eb'},
    {name:'Комета',angles:[0],speed:1120,interval:.54,life:1.4,damage:8,color:'#f9a4dc'}
  ];
  function cycleAmmo(s){
    if(s.mode!=='play'||!s.fight.open)return;
    s.fight.ammo=(s.fight.ammo+1)%ammoTypes.length;
    say('Турель · '+ammoTypes[s.fight.ammo].name,1.1);
  }
  function shoot(s){
    const f=s.fight,m=gun(s),ammo=ammoTypes[f.ammo];
    if(!f.stickFire&&f.aimed)f.angle=Math.atan2(f.aimed.y-m.y,f.aimed.x-m.x);
    if(!(f.mouse||f.keyboard||f.stickFire)||!f.open||f.delay>0)return;
    f.delay=ammo.interval*(s.power>0?.64:1)*(1-.04*s.ranks.loader);f.flash=.40;
    for(const spread of ammo.angles){
      const dx=Math.cos(f.angle+spread),dy=Math.sin(f.angle+spread);
      for(const offset of s.mods.twin?[-6,6]:[0]){
        f.shots.push({x:m.x+dx*44-dy*offset,y:m.y+dy*44+dx*offset,
          dx:dx*ammo.speed,dy:dy*ammo.speed,life:ammo.life,ammo:f.ammo,passed:f.ammo===2?new Set():null});
      }
    }
    if(!f.shotBeat)soundtrack.fx('starshot');
    f.shotBeat=!f.shotBeat;
  }
  function hit(s,e,damage=1){
    if(e.kind==='mini'&&e.maneuver==='cool')damage*=2;
    const f=s.fight;
    if(e.kind==='boss'&&e.barrier>0){if(Math.random()<.3)burst(f,e.x-60,e.y,'#bdf7ff',2);return}
    e.hp=Math.max(0,e.hp-damage);e.hit=.13;
    if(damage>=8)label(f,e.x+(Math.random()-.5)*30,e.y+e.r*.6,'−'+Math.round(damage),damage>=30?'#ffcf7a':'#ffb6e6',damage>=30?30:22);
    if(e.hp>0){if(e.kind!=='gift')soundtrack.fx('tick');return}
    e.dead=true;
    if(e.kind==='gift')burst(f,e.x,e.y,'#a8ffb5',15);
    if(e.kind==='ward'){
      e.owner.barrier=0;s.score+=40;blast(s,e,1.2);soundtrack.fx('ice');soundtrack.fx('pop');
      f.banner={text:'Щит сбит!  +40',life:1.1,level:2};return;
    }
    if(e.kind==='mini'){
      f.mini=null;santaTalk('win',true);f.kills++;s.score+=380;blast(s,e,2.4);soundtrack.fx('boom');s.slowmo=.35;
      f.banner={text:'Фарватер свободен!  +380',life:1.6,level:4};chainKill(s,e);return;
    }
    if(e.kind==='thief'){
      const height=e.y-25,catchHeight=height*.55;
      const seconds=(32+Math.sqrt(32**2+104*(height-catchHeight)))/52;
      f.sack={x:e.x,y:height,vy:32,dx:(272-e.x)/seconds,lastDistance:s.distance};
      f.kills++;blast(s,e);soundtrack.fx('pop');chainKill(s,e);say('Мешок падает! Подставь палубу под золотую ленту.',2);return;
    }
    if(e.kind==='boss'){
      f.defeated=true;s.score+=600+80*s.plan.port;
      // Finale: slow motion, a chain of explosions, every remaining raider goes down with the guard.
      f.finale=1.9;s.slowmo=.9;s.whiteout=.75;juice(24,[90,40,200]);
      blast(s,e,3.2);soundtrack.fx('bigboom');setTimeout(()=>soundtrack.fx('fanfare'),650);
      for(let i=0;i<6;i++)f.booms.push({x:e.x+Math.cos(i*2.1)*70,y:e.y+Math.sin(i*1.7)*55,at:.12+i*.2});
      for(const o of f.foes)if(o!==e&&!o.dead&&o.kind!=='gift'){o.dead=true;burst(f,o.x,o.y,'#ffda81',12)}
      for(const o of f.ice){o.dead=true;burst(f,o.x,o.y,'#acf5ff',5)}
      f.banner={text:'СТРАЖ ПОВЕРЖЕН!',life:2.2,level:6,boss:true};say('Путь в порт свободен!',2.5);santaTalk('bossDown',true);return;
    }
    if(e.kind==='treasurer'){
      s.score+=180;
      if(s.career){s.bounty+=12;shipyard.earn(12)}
      pop(s.career?'Премия +12 монет':'Перехват +180','#ffdb88');soundtrack.fx('bonus');blast(s,e,1.4);soundtrack.fx('pop');chainKill(s,e);return;
    }
    if(e.kind==='gift'){
      f.rescued++;s.health=Math.min(s.maxHealth,s.health+1);s.energy=Math.min(100,s.energy+30);s.score+=100;
      pop('Снабжение +100','#c4ffbd',90);soundtrack.fx('bonus');
    }else{f.kills++;s.score+=70;blast(s,e);soundtrack.fx('pop');chainKill(s,e)}
  }
  function fallingSack(s,dt){
    const f=s.fight,bag=f.sack;
    if(!bag)return;
    // Drifting cargo moves relative to the passing ship, so braking or boosting changes the interception.
    bag.x+=bag.dx*dt-.45*(s.distance-bag.lastDistance-198*dt);
    bag.lastDistance=s.distance;bag.y+=bag.vy*dt;bag.vy-=52*dt;
    if(bag.vy<0&&Math.abs(bag.x-272-s.sway)<72&&Math.abs(bag.y-s.lift-50)<30){
      f.sack=null;s.savedSacks++;s.score+=300;
      const part=moduleOrder.find(key=>!s.mods[key])||'armor';
      fitModule(part);say('Подарки спасены! +300 · '+shipModules[part].name,2.8);
      burst(f,bag.x,bag.y,'#ffdf92');return;
    }
    if(bag.y<0||bag.x< -50){f.sack=null;pop('Мешок ушёл за борт','#c5d7df')}
  }
  function update(s,dt){
    const f=s.fight,p=s.plan?.port??Math.min(9,s.stage);
    if(s.distance>=480&&!f.open){f.open=true;f.deployPose=1.5;say(touchLayout.matches?'Турель готова! Жми «Огонь» и сдвигай палец к цели.':'Турель готова! ЛКМ или F — очередь. ПКМ по цели — ракета.',3.2)}
    if(!f.open)return;
    if(!f.boss){
      if(s.plan&&!f.mini&&f.miniCount<2&&s.distance>=s.plan.size*(f.miniCount===0?.19:.66))startMini(s,p);
      if(s.plan&&f.patrol<2&&s.distance>=s.plan.size*(f.patrol? .73:.36)){
        f.foes.push({kind:'treasurer',sprite:11,x:1210,y:210,r:43,hp:20+Math.floor(p*.38),age:0,wait:1.7,n:0});
        f.patrol++;say('Казначей: «В графе назначение платежа пишите: абордаж».',3);
      }
      if(s.distance>=f.nextTheft&&(!s.plan||s.plan.size-s.distance>4200)){
        f.nextTheft+=8100;
        f.foes.push({kind:'thief',sprite:0,x:358,y:152,r:33,hp:3,age:0});
        say('Ворона утащила подарки! Сбей её и поймай мешок.',3.2);
      }
      reinforcement(s,p);
      if(s.distance>=f.nextGift){
        f.foes.push({kind:'gift',sprite:11,x:1170,y:238,home:238,r:36,hp:1,age:0});
        f.nextGift+=4100;
      }
      if(s.distance>=f.nextWave&&!f.wave){f.wave={x:1190,speed:240+p*1.05};f.nextWave+=5100;say('Ледяной вал! Прыгай, когда гребень подойдёт к борту.',2.7)}
    }
    f.deployPose=Math.max(0,f.deployPose-dt);
    f.delay=Math.max(0,f.delay-dt);f.flash=Math.max(0,f.flash-dt);f.horn=Math.max(0,f.horn-dt);f.pulse=Math.max(0,f.pulse-dt);
    f.reload=Math.max(0,f.reload-dt);
    if(f.stickFire&&f.aimAngle!=null){
      // The deck gun swings fast but not instantly, so a stray touch never snaps it around.
      const d=Math.atan2(Math.sin(f.aimAngle-f.angle),Math.cos(f.aimAngle-f.angle));
      f.angle+=d*(1-Math.exp(-16*dt));
    }
    f.chainTime=Math.max(0,f.chainTime-dt);if(!f.chainTime)f.chain=0;
    if(f.banner&&(f.banner.life-=dt)<=0)f.banner=null;
    for(const r of f.rings)r.life-=dt;f.rings=f.rings.filter(r=>r.life>0);
    for(const x of f.texts){x.life-=dt;x.y+=40*dt}f.texts=f.texts.filter(x=>x.life>0);
    if(f.defeated){
      f.finale-=dt;
      for(const b of f.booms){b.at-=dt;if(b.at<=0&&!b.done){b.done=true;burst(f,b.x,b.y,'#ffcf7a',16);ring(f,b.x,b.y,120,'#fff0c0');juice(10,30);soundtrack.fx('boom')}}
    }
    shoot(s);
    for(const e of f.foes){
      if(e.dead)continue;
      e.max??=e.hp;
      e.age+=dt;e.hit=Math.max(0,(e.hit||0)-dt);
      if(e.echo){
        e.echo.delay-=dt;
        if(e.echo.delay<=0){
          fireAt(s,e,e.echo.target,e.echo.speed);
          if(e.echo.remaining>1){e.echo.remaining--;e.echo.delay=.18}else e.echo=null;
        }
      }
      if(e.kind==='boss'){
        const phase=e.hp<=e.max/3?2:e.hp<=e.max*2/3?1:0;
        if(phase>e.phase){
          e.phase=phase;e.barrier=8;
          f.foes.push({kind:'ward',owner:e,x:e.x-135,y:e.y,r:26,hp:6+Math.floor(p/18),age:0});
          say('Ледяной щит! Сбей светящийся генератор перед стражем.',3);
          soundtrack.fx('shield');ring(f,e.x,e.y,150,'#9eeefb',.6);juice(6,40);santaTalk('shield',true);
        }
        e.barrier=Math.max(0,e.barrier-dt);
        const variant=(p+Math.floor(p/10))%5;
        const t=e.age*(.69+.045*variant+.003*p)*(1+.12*e.phase),ox=e.x,oy=e.y;
        const sweep=Math.sin(t),dive=Math.max(0,Math.cos(t*.63))**5;
        e.x=815+(148+variant*12)*sweep-(95+phase*29)*dive;
        e.y=181+(78+variant*7)*Math.sin(t*(variant%2?1:2)+variant)-52*dive;
        e.vx=dt?(e.x-ox)/dt:0;e.vy=dt?(e.y-oy)/dt:0;
        if(windUp(s,e,dt))attack(s,e);
      }else if(e.kind==='mini'){
        if(e.weapon==='turret')ramPass(s,e,dt);
        else{
          e.x=805+155*Math.sin(e.age*.8)+355*Math.exp(-e.age*.95);
          e.y=172+110*Math.sin(e.age*1.03);
          if(windUp(s,e,dt))fireBird(s,e,p);
        }
        if(s.mode!=='play')return;
      }else if(e.kind==='treasurer'){
        e.x-=dt*(e.age<2?155:e.age<13?12:205);
        e.y=185+85*Math.sin(e.age*.88);
        if(e.x>420&&windUp(s,e,dt))fireBird(s,e,p);
        if(e.x< -90)e.dead=true;
      }else if(e.kind==='ward'){
        e.x=e.owner.x-135;e.y=e.owner.y+Math.sin(e.age*2.2)*56;
        if(!e.owner.barrier)e.dead=true;
      }else if(e.kind==='thief'){
        e.x+=125*dt;e.y=152+150*(1-Math.exp(-e.age*.65))+12*Math.sin(e.age*3);
        if(e.x>1260){e.dead=true;pop('Ворона унесла подарки','#c5d7df')}
      }else{
        e.x-=dt*(e.kind==='gift'?105:130+p*.8);e.y=e.home+Math.sin(e.age*(e.role===1?2.8:1.7))*(e.role===1?76:e.role>=4?60:e.role===2?48:20);
        if(e.kind==='bird'&&(e.mark||e.x>420&&e.x<1080)&&windUp(s,e,dt))fireBird(s,e,p);
        if(e.x< -90)e.dead=true;
      }
    }
    for(const b of f.shots){
      b.x+=b.dx*dt;b.y+=b.dy*dt;b.life-=dt;
      for(const e of f.foes){
        if(e.dead||b.passed?.has(e)||Math.hypot(b.x-e.x,b.y-e.y)>=e.r+7)continue;
        hit(s,e,ammoTypes[b.ammo].damage);burst(f,b.x,b.y,ammoTypes[b.ammo].color,3);
        if(!b.passed||b.passed.size||e.kind==='boss'||e.kind==='mini'){b.life=0;break}
        b.passed.add(e);
      }
      if(b.life>0)for(const o of f.ice)if(!o.dead&&Math.hypot(b.x-o.x,b.y-o.y)<20){
        o.dead=true;b.life=0;s.score+=10;f.parries++;burst(f,o.x,o.y,'#acf5ff');ring(f,o.x,o.y,34,'#c9fbff',.25);soundtrack.fx('ice');break;
      }
    }
    moveRockets(s,dt);
    for(const o of f.ice){
      if(o.rocket&&!o.dead&&o.age<1.15){
        const a=Math.atan2(s.lift+46-o.y,245+s.sway-o.x),speed=236+p;
        o.dx+=(Math.cos(a)*speed-o.dx)*dt*2;o.dy+=(Math.sin(a)*speed-o.dy)*dt*2;
      }
      if(o.dead)continue;o.age+=dt;o.x+=dt*o.dx;o.y+=dt*(o.dy+o.curve*Math.cos(o.age*4));
      if(Math.abs(o.x-245-s.sway)<54&&Math.abs(o.y-s.lift-46)<41){
        o.dead=true;if(!s.invul&&!f.defeated)impact();if(s.mode!=='play')return;
      }
      if(o.age>7||o.y< -20)o.dead=true;
    }
    fallingSack(s,dt);
    if(f.wave){
      f.wave.x-=dt*f.wave.speed;
      if(f.wave.x<=245+s.sway){
        if(s.lift>51){f.swells++;s.score+=100;s.energy=Math.min(100,s.energy+15);pop('На гребне +100','#a6fff2')}
        else{s.slow=1.5;s.energy=Math.max(0,s.energy-12);pop('Волна!','#bdddf0')}
        f.wave=null;
      }
    }
    for(const s of f.sparks){s.life-=dt;s.x+=s.dx*dt;s.y+=s.dy*dt;s.dy-=130*dt}
    f.sparks=f.sparks.filter(p=>p.life>0);f.ice=f.ice.filter(o=>!o.dead);f.shots=f.shots.filter(b=>b.life>0);
    f.foes=f.foes.filter(e=>!e.dead);
  }
  return {ammoTypes,cycleAmmo,bosses,init,gun,clearInput,horn,summon,update,targetAt,launchRocket};
})();
