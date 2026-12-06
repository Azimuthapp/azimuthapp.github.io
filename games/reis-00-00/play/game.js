'use strict';
const touchLayout=matchMedia('(pointer: coarse)');
const $=id=>document.getElementById(id);
let lengthOfRoute=16800,limit=90;
const ports=[{at:4600,name:'Сосновая бухта'},{at:10100,name:'Ледовый мыс'},{at:16200,name:'Полярный порт'}];
let selectedPort=0, atlasDay=null;
const legLength=4000;
const game={mode:'menu',objects:[],popups:[],distance:0,stage:0,endless:false};
let bestEndless=0;
try{bestEndless=Number(localStorage.getItem('azimut-endless-best'))||0}catch{}
const radioLines=[
  'Подарок уже в пути. Геолокация курьера показывает посреди моря. Впервые всё верно.',
  'Эльф нажал «принять все куки». Камбуз просит ещё два противня.',
  'Созвон через минуту. Кто-нибудь скажите кракену, что фон у него настоящий.',
  'Умный чайник обновляется. Чай сегодня по предварительной записи.',
  'Порт просит выбрать все картинки с маяками. Передайте им бинокль.',
  'Автопилот предложил развернуться через двести метров. Там наш кильватер, спасибо.',
  'У оленей гибридный график. По пятницам они просто гибриды.',
  'Снег идёт по расписанию. Расписание, правда, прошлогоднее.',
  'Подарки с пометкой «хрупкое» попросили пересесть поближе к спасателям.',
  'Таможня требует код из СМС. У тюленя одна полоска. На спине.',
  'Штурман поставил будильник на полночь. Теперь их с курантами двое.',
  'В заявке на ремонт выбрал «другое». Теперь у нас запасное другое.',
  'Мешок согласился на самовывоз. Осталось уговорить ворону.',
  'В порту открыли доставку за пятнадцать минут. Уже третий час ищут парковку.',
  'Нейросеть нарисовала маршрут. У нашего корабля на нём шесть якорей.',
  'Ваш звонок очень важен для маяка. Поэтому он вам мигает.',
  'Эльфы попросили тихий час. Гудок перевели в режим вибрации.'
];
let nearDock=null,previous,noticeEnd=0,noticeText='',best=0,loaded=false,guidePaused=false;
try{best=Number(localStorage.getItem('azimut-fjord-best-v2'))||0}catch{}
function record(){
  const records=[];
  if(best)records.push('Сюжет: '+best.toLocaleString('ru-RU'));
  if(bestEndless)records.push('Марафон: '+bestEndless.toLocaleString('ru-RU'));
  $('record').textContent=records.length?'Рекорды · '+records.join('  /  '):'';
}
record();
function appendLeg(){
  const base=game.legsBuilt++*legLength;
  const slots=[430,1050,1680,2260,2910];
  const types=['energyDrink','ice','rock','vodka',game.legsBuilt%2?'shield':'battery'];
  for(let i=types.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [types[i],types[j]]=[types[j],types[i]];
  }
  for(let i=0;i<slots.length;i++){
    const at=base+slots[i]+Math.round(Math.random()*110);
    const type=types[i];
    game.objects.push({at,type,height:40});
    const high=type==='rock'||type==='vodka';
    for(let j=0;j<3;j++)game.objects.push({type:'coin',at:at+10+j*47,height:high?[145,157,125][j]:32});
  }
  voyages.skyTrail(game.objects,base+1850);
  voyages.moduleCrate(game.objects,base+820,game.legsBuilt-1,game.legsBuilt%2?45:170);
  game.objects.push({type:'dock',at:base+3530,name:ports[(game.legsBuilt-1)%ports.length].name});
  game.objects.sort((a,b)=>a.at-b.at);
}
function mode(value){
  $('earnings').textContent='';$('yardOpen').hidden=value!=='menu'&&value!=='result'&&!(value==='pause'&&game.career);
  $('santaRemark').hidden=true;window.resetDeck?.();game.mode=value;$('screen').dataset.mode=value;
  game.braking=false;game.jetHeld=false;game.thrusting=false;battle.clearInput(game);$('duel').hidden=true;
  $('daily').hidden=value!=='menu';$('outcomes').hidden=true;$('objective').hidden=value!=='play';
  $('alternative').textContent=value==='pause'?'В меню':value==='result'&&game.endless?'Сюжетный рейс':'На рекорд ∞';
  $('hud').hidden=value!=='play';$('panel').hidden=value==='play';$('pause').hidden=value!=='play';
  $('delivery').hidden=value!=='play'||!nearDock;$('prompt').textContent=value==='play'?noticeText:'';
}
function say(text,seconds=2.6){noticeText=text;noticeEnd=game.time+seconds;$('prompt').textContent=text}
function pop(text,color='#ffe6a0',height=game.lift+62){game.popups.push({text,color,height,life:1})}
// Camera shake plus a phone buzz where the browser allows it (Android; iOS Safari ignores vibrate).
function juice(shake,buzz){
  game.shake=Math.max(game.shake||0,shake);
  if(buzz&&navigator.vibrate&&touchLayout.matches)try{navigator.vibrate(buzz)}catch{}
}
function start(endless=false,port=0,date=null){
  if(!loaded||(!endless&&!date&&!voyages.unlocked(port)))return;
  const plan=endless?null:voyages.plan(port,date);
  lengthOfRoute=plan?.size??16800;limit=plan?.seconds??90;
  Object.assign(game,{endless,plan,shake:0,slowmo:0,whiteout:0,time:0,distance:0,health:3,score:0,coins:0,energy:82,lift:0,vy:0,boost:0,invul:0,slow:0,shield:false,stage:0,lights:0,streak:0,combo:1,chain:0,arrived:false,objects:plan?.objects??[],popups:[],legsBuilt:0,power:0,wobble:0,sway:0,jumpDelay:0,brake:0,rockJumps:0,cleared:0,escorts:2,raceWon:false,raceGap:null,sailingScore:null,track:[[0,0]],ghost:date?voyages.dailyBest(date)?.track:null});
  game.landmark=Boolean(plan&&!date&&(voyages.progress()[plan.port]&1));
  game.career=Boolean(plan&&!date);
  game.ranks={...(game.career?shipyard.read():shipyard.initial()).ranks};
  game.maxHealth=game.health=3+game.ranks.hull;game.boostReady=0;game.bounty=0;game.repaired=false;
  game.nextRemark=0;game.remarkUntil=0;game.radioIndex=Math.floor(port*2.71);game.nextRadio=19;
  battle.init(game);game.sailingTime=0;game.jetFuel=100;game.skyStars=0;game.harbourTime=null;game.checkpoint=null;
  game.mods={twin:0,engine:0,spring:0,armor:0};game.savedSacks=0;
  if(endless)appendLeg();
  $('clockLabel').textContent=endless?'Дистанция':'До полуночи';
  nearDock=null;previous=undefined;noticeText='';
  mode('play');say(endless?'Марафон начался. Дальше мыс — выше скорость!':date?voyages.dailyGoal(game)[0]:voyages.briefs[plan.port],4.2);
  soundtrack.start();soundtrack.fx('horn');refresh();$('action').blur();
}
function pause(){
  if(game.mode!=='play')return;
  soundtrack.pause();mode('pause');
  panel('Капитанский мостик','Пауза','Рейс приостановлен','Корабль и часы ждут твоего возвращения.','Продолжить');
}
function resume(){
  if(game.mode!=='pause')return;
  previous=undefined;mode('play');soundtrack.resume();$('action').blur();
}
function panel(kicker,title,subtitle,story,action){
  $('kicker').textContent=kicker;$('title').textContent=title;$('subtitle').textContent=subtitle;
  $('story').textContent=story;$('actionText').textContent=action;record();
}
function finish(reason){
  if(game.mode!=='play')return;
  game.arrived=reason==='port';nearDock=null;
  game.sailingScore=game.score;
  if(game.arrived&&game.career)shipyard.earn(30+game.plan.port);
  if(game.arrived)game.score+=180*game.health+Math.ceil(Math.max(0,limit-(game.harbourTime??game.time)))*10;
  const previousBest=game.endless?bestEndless:best;
  const high=game.score>previousBest;
  if(high&&!game.plan?.date){
    if(game.endless)bestEndless=game.score;else best=game.score;
    try{localStorage.setItem(game.endless?'azimut-endless-best':'azimut-fjord-best-v2',String(game.score))}catch{}
  }
  mode('result');soundtrack.finish(game.arrived?'win':'end');
  if(game.endless){
    const comparison=previousBest?' Предыдущий рекорд — '+previousBest.toLocaleString('ru-RU')+' очк.':'';
    panel(high?'Новый рекорд марафона':'Итоги марафона','До следующего рейса!',game.score.toLocaleString('ru-RU')+' очк.',
      'Пройдено '+Math.floor(game.distance/10)+' м. Зажжено маяков: '+game.lights+'. Монеты: '+game.coins+'.'+comparison,'Ещё на рекорд');
    return;
  }
  const port=game.plan.port;
  const title=game.arrived?'Прибыли в порт!':reason==='time'?'Пробила полночь':'Нужен ремонт';
  $('alternative').textContent='Карта портов';
  if(game.plan.date){
    const daily=voyages.dailyGoal(game),improved=voyages.saveDaily(game);
    panel('Рейс дня · '+game.plan.date,title,game.score.toLocaleString('ru-RU')+' очк.',
      daily[0]+' · '+daily[1]+'. '+(game.arrived&&daily[2]?'Задание выполнено! ':'')+(improved?'Запись этого рейса станет твоим призраком.':'Лучший призрак сохранён.'),'Повторить рейс');
    return;
  }
  const award=voyages.award(game),met=voyages.objectives(game),detail=voyages.resultDetails(game);
  game.landmark=Boolean(award.mask&1);
  panel(voyages.names[port],title,game.score.toLocaleString('ru-RU')+' очк.',
    award.newArrival?'На берегу появляется награда — '+voyages.rewards[port]+'.':game.arrived?'Подарки доставлены.':'Спасатели приняли сигнал Санты.',
    game.arrived&&port<voyages.names.length-1?'Следующий порт':!game.arrived&&game.checkpoint?'Повторить бой':'Повторить рейс');
  $('alternative').textContent=game.arrived&&port<voyages.names.length-1?'Пройти ещё раз':'Карта портов';
  $('outcomes').hidden=false;
  $('earnings').textContent='Монеты рейса · '+(game.coins+game.bounty)+(game.arrived?'  +  '+(30+port)+' за доставку':'');
  $('outcomes').textContent=[(game.arrived?'★':'☆')+' Прибытие',...voyages.goals[port].map((label,i)=>(game.arrived&&met[i]?'★ ':'☆ ')+label+' · '+detail[i])].join('\n');

}
function launchJump(){
  const impulse=game.power>0?585:game.wobble>0?410:462;
  game.vy=Math.min(630,impulse*(game.mods.spring?1.2:1));soundtrack.fx('jump');
}
function jump(){
  if(game.mode!=='play'||game.lift>.01||game.vy>0||game.jumpDelay>0)return;
  if(game.wobble>0)game.jumpDelay=.18;else launchJump();
}
function moveVertically(dt){
  game.thrusting=game.jetHeld&&game.jetFuel>0;
  if(game.thrusting){
    game.jetFuel=Math.max(0,game.jetFuel-39*(1-.07*game.ranks.pump)*dt);
    game.vy=Math.min(250,game.vy+940*dt);
    game.lift=Math.min(312,Math.max(0,game.lift+game.vy*dt));
    if(game.lift===312)game.vy=0;
    if(!game.jetFuel)game.jetHeld=false;
  }else if(game.lift>0||game.vy>0){
    game.lift+=game.vy*dt-320*dt*dt;game.vy-=640*dt;
    if(game.lift<=0){game.lift=0;game.vy=0}
  }else game.jetFuel=Math.min(100,game.jetFuel+20*dt);
}
function boost(){
  if(game.mode!=='play'||game.boost>0)return;
  if(game.time<game.boostReady){say('Турбина остывает · '+Math.ceil(game.boostReady-game.time)+' с',.7);return}
  if(game.energy<30){say('Для форсажа нужно 30% заряда',1.2);return}
  game.energy-=30;game.boostReady=game.time+(game.career||game.plan?.date?7:1.65);game.boost=1.65;game.slow=0;soundtrack.fx('boost');pop('Форсаж!','#b9f5f2',45);
}
function deliver(){
  if(game.mode!=='play'||!nearDock)return;
  nearDock.done=nearDock.delivered=true;
  game.lights++;if(game.plan?.course===4)game.escorts=Math.min(2,game.escorts+1);game.score+=350;game.energy=Math.min(100,game.energy+22);
  say(nearDock.name+' зажигает огни!  +350',3);pop('★','#fff2a0',145);
  nearDock=null;$('delivery').hidden=true;soundtrack.fx('deliver');santaTalk('delivery');
}
function impact(){
  game.streak=0;game.chain=0;game.combo=1;game.invul=1.15;
  if(game.shield){game.shield=false;pop('Щит выдержал','#b4fff6');soundtrack.fx('break');juice(6,25);return}
  if(game.mods.armor){game.mods.armor--;pop('Бронепояс принял удар','#a9d6ff');soundtrack.fx('break');juice(6,25);return}
  if(game.plan?.course===4)game.escorts=Math.max(0,game.escorts-1);
  juice(16,[70,30,70]);game.hurt=.45;
  if(game.health===2)santaTalk('danger',true);else santaTalk('hit');game.health--;game.slow=1.3;game.boost=0;pop('−1 ♥','#ffa98b',90);soundtrack.fx('hit');
  if(!game.health)finish('damage');
}
function fitModule(part){
  const item=shipModules[part];
  if(part==='armor')game.mods.armor=2;
  else game.mods[part]=1;
  pop(item.icon+' '+item.name,item.color);soundtrack.fx('bonus');
}
function collect(o){
  o.done=true;
  if(o.type==='module'){fitModule(o.part);game.score+=80;return}
  if(o.type==='skyStar'){
    game.skyStars++;game.score+=90;pop('★ +90','#bcfff6',o.height);soundtrack.fx('coin');return;
  }
  if(o.type==='energyDrink'){
    game.power=7;game.wobble=0;game.energy=Math.min(100,game.energy+35);game.score+=50;
    say('«Полярный заряд»! Теперь и волна — трамплин.',2);pop('+50 ⚡','#d3ffa0');soundtrack.fx('charge');return;
  }
  if(o.type==='vodka'){
    game.wobble=5;game.power=0;game.boost=0;game.streak=0;game.combo=1;game.chain=0;
    say('Бутылка на борту! «Штурман, а нам к которому из двух маяков?»',2.8);
    pop('Качка!','#ffb5af');soundtrack.fx('wobble');return;
  }
  if(o.type==='coin'){
    game.coins++;if(game.career)shipyard.earn(1);game.streak++;game.combo=Math.min(5,1+Math.floor((game.streak-1)/3));
    game.chain=3.4;game.energy=Math.min(100,game.energy+4);
    const points=20*game.combo;game.score+=points;pop('+'+points+(game.combo>1?' ×'+game.combo:''),'#ffe29b',o.height);soundtrack.fx('coin');
  }else{
    if(o.type==='shield'){game.shield=true;pop('Щит','#b4fff6')}
    else{game.energy=Math.min(100,game.energy+40);pop('+40%','#ffe99e')}
    game.score+=45;soundtrack.fx('bonus');
  }
}
function update(dt){
  game.time+=dt;
  if(game.time>=game.remarkUntil&&!$('santaRemark').hidden)$('santaRemark').hidden=true;
  const oldDist=game.distance;
  const oldBow=oldDist+game.sway;
  for(const key of ['power','wobble'])game[key]=Math.max(0,game[key]-dt);
  const wobbleStrength=Math.min(1,game.wobble,Math.max(0,5-game.wobble)*4);
  game.sway=16*Math.sin((5-game.wobble)*4.3)*wobbleStrength;
  game.brake+=((game.braking?1:0)-game.brake)*(1-Math.exp(-dt*(game.wobble>0?1.9:12)));
  if(game.jumpDelay>0){game.jumpDelay=Math.max(0,game.jumpDelay-dt);if(!game.jumpDelay)launchJump()}
  const cruise=game.endless?198+Math.min(game.stage,12)*8:198+game.stage*8;
  const speed=cruise*(game.mods.engine?1.15:1)*(game.boost>0?(game.power>0?2.12:1.67):1)*(game.slow>0?.57:1)*(game.wobble>0?.70:1)*(1-.43*game.brake);
  if(!game.fight.boss&&!game.fight.mini){game.distance+=speed*dt;game.sailingTime+=dt}
  if(!game.endless){
    game.distance=Math.min(lengthOfRoute,game.distance);
    const buoy=lengthOfRoute*.72;
    if(game.plan.course===3&&game.raceGap===null&&game.distance>=buoy){
      const crossed=game.sailingTime-dt+(buoy-oldDist)/speed;
      game.raceGap=crossed-(buoy-280)/212;game.raceWon=game.raceGap<0;
      say(game.raceWon?'Красный буй наш! Почта осталась за кормой.':'Почта у буя раньше на '+game.raceGap.toFixed(1)+' с',2.8);
    }
  }
  else {
    game.score+=Math.floor(game.distance/100)-Math.floor(oldDist/100);
    if(game.distance+1400>game.legsBuilt*legLength){
      game.objects=game.objects.filter(o=>o.at>game.distance-500);appendLeg();
    }
  }
  for(const key of ['boost','invul','slow','chain'])game[key]=Math.max(0,game[key]-dt);
  if(!game.chain){game.streak=0;game.combo=1}
  if(game.boost===0)game.energy=Math.min(100,game.energy+dt*1.55);
  moveVertically(dt);
  if(oldDist<1380&&game.distance>=1380)say(touchLayout.matches?'Бирюзовые звёзды! Сдвинь джойстик вверх для взлёта.':'Бирюзовые звёзды впереди! Держи W для взлёта, отпусти для снижения.',3.5);
  for(const p of game.popups)p.life-=dt;
  game.popups=game.popups.filter(p=>p.life>0);
  if(game.time>=game.nextRadio&&!game.fight.boss&&game.time>noticeEnd){
    say('Рубка в эфире · '+radioLines[game.radioIndex%radioLines.length],3.8);
    santaTalk('sailing');game.radioIndex+=7;game.nextRadio=game.time+39;
  }
  if(game.time>noticeEnd&&noticeText){noticeText='';$('prompt').textContent=''}
  if(game.endless){
    const nextStage=Math.floor(game.distance/legLength);
    if(game.stage!==nextStage){game.stage=nextStage;say('Следующий мыс! Пройдено '+Math.floor(game.distance/10)+' м.',3.5)}
  }else game.stage=Math.min(2,Math.floor(game.distance/lengthOfRoute*3));
  if(game.plan?.date&&game.time>=game.track.length*voyages.step)game.track.push([Math.round(game.distance),Math.round(game.lift)]);
  nearDock=null;
  for(const o of game.objects){
    if(o.done)continue;
    const ahead=o.at-game.distance-game.sway;
    if(ahead>1300)break;
    if(o.type==='dock'){
      const approach=touchLayout.matches?820:240, past=touchLayout.matches?360:145;
      if(ahead<approach&&ahead> -past)nearDock=o;
      else if(ahead<=-past){o.done=true;say(o.name+' осталась без огня',2)}
      continue;
    }
    if(ahead< -130){o.done=true;continue}
    if(o.type==='rock'||o.type==='ice'){
      if(ahead<620&&ahead>230&&!o.warned&&(o.at===1350||o.at===2290)){
        say(o.type==='ice'?'Голубой лёд! Включи форсаж':'Тёмная скала! Перепрыгни её',2.3);o.warned=true;
      }
      if(oldBow<o.at&&ahead<=0){
        o.done=true;
        if(o.type==='ice'&&game.plan?.course===1&&voyages.inWake(game)){game.cleared++;game.score+=55;pop('Фарватер +55','#b7f6fa');soundtrack.fx('break')}
        else if(o.type==='ice'&&game.boost>0&&game.lift<53){game.score+=90;pop('+90 · лёд','#bef9ff');soundtrack.fx('break')}
        else if(game.lift>(o.type==='rock'?68:44)){if(o.type==='rock')game.rockJumps++;game.score+=35;pop('+35','#e6ffff')}
        else if(!game.invul)impact();
        if(game.mode!=='play')return;
      }
    }else{
      const reach=o.type==='coin'?game.ranks.magnet*11:0;
      if(Math.abs(ahead)<54+reach&&Math.abs(o.height-(game.lift+40))<46+reach)collect(o);
    }
  }
  if(!game.endless&&!game.fight.boss){
    if(game.distance>=lengthOfRoute){
      game.harbourTime=game.sailingTime;
      if(!game.plan.date){
        game.checkpoint={mods:{...game.mods},savedSacks:game.savedSacks,bounty:game.bounty};
        for(const k of ['time','sailingTime','health','score','coins','lights','cleared','rockJumps','escorts','raceWon','raceGap','energy','shield','skyStars'])game.checkpoint[k]=game[k];
        for(const k of ['kills','rescued','swells','parries'])game.checkpoint[k]=game.fight[k];
      }
      battle.summon(game);
    }else if(game.sailingTime>=limit){finish('time');return}
  }
  battle.update(game,dt);
  if(game.mode!=='play')return;
  if(game.fight.defeated){if(game.fight.finale<=0){finish('port');return}}
  else if(game.fight.boss&&game.fight.boss.age>=bossSeconds()){finish('time');return}
  if(game.mode==='play')refresh();
}
function bossSeconds(){return 165+game.plan.port*.85}
function refresh(){
  const f=game.fight,b=f.boss;
  const left=Math.max(0,Math.ceil(b?bossSeconds()-b.age:limit-game.sailingTime));
  $('clockLabel').textContent=game.endless?'Дистанция':b?'До закрытия порта':'До полуночи';
  const commander=b||f.mini;
  $('duel').hidden=!commander;
  if(commander){
    $('bossName').textContent=b?battle.bosses[game.plan.port][0]:'Мини-босс · '+commander.name;
    $('bossLife').textContent=Math.ceil(commander.hp)+' / '+commander.max;
    $('bossBar').max=commander.max;$('bossBar').value=commander.hp;
  }
  $('timer').textContent=game.endless?Math.floor(game.distance/10)+' м':String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  $('score').textContent=game.score.toLocaleString('ru-RU')+(game.combo>1?' ×'+game.combo:'');
  $('health').textContent='♥'.repeat(game.health)+'♡'.repeat(game.maxHealth-game.health)+(game.shield?' ❄':'');
  $('missileState').textContent=f.open?(f.reload?Math.ceil(f.reload)+' с':touchLayout.matches?'готова':'ПКМ · готова'):'на замке';
  $('boostLabel').textContent=game.time<game.boostReady&&!game.boost?'Форсаж · '+Math.ceil(game.boostReady-game.time)+' с':'Форсаж';
  $('fuel').value=game.energy;$('fuel').title=Math.round(game.energy)+'%';
  $('jetFuel').value=game.jetFuel;$('skyStars').textContent='★ '+game.skyStars;
  const fitted=moduleOrder.filter(part=>game.mods[part]).map(part=>shipModules[part].name+(part==='armor'?' ×'+game.mods.armor:''));
  $('loadout').textContent=fitted.join(' · ');
  $('sacks').textContent=game.savedSacks?'Мешки '+game.savedSacks:'';
  $('chapter').textContent=game.endless?'Мыс '+(game.stage+1)+' · рекорд '+bestEndless:voyages.names[game.plan.port];
  $('mission').textContent='Маяки '+game.lights+(game.endless?'':' / '+game.objects.filter(o=>o.type==='dock').length);
  $('objective').textContent=objectiveText();
  $('effect').textContent=game.power>0?'⚡ Полярный заряд · '+Math.ceil(game.power)+' с':game.wobble>0?'↝ Качка · '+Math.ceil(game.wobble)+' с':'';
  if(touchLayout.matches){$('ammoPad').textContent=battle.ammoTypes[f.ammo].name;$('ammoPad').disabled=!f.open;$('hornPad').textContent=f.horn>0?'Импульс '+Math.ceil(f.horn)+' с':'Импульс';$('rocketPad').disabled=!f.open||f.reload>0;$('gunPad').disabled=!f.open;$('hornPad').disabled=!f.open||f.horn>0}
  $('progress').style.width=(100*(game.endless?game.distance%legLength/legLength:game.distance/lengthOfRoute))+'%';$('delivery').hidden=!nearDock;
}
function objectiveText(){
  if(game.fight.mini?.maneuver==='cool')return 'Броня раскалена · двойной урон';
  if(game.fight.mini?.maneuver==='warn')return 'Красная полоса · уйди с линии тарана';
  if(game.fight.mini)return 'Фарватер перекрыт · ракета по мини-боссу';
  if(game.fight.sack)return 'Подарки за бортом · подхвати мешок палубой!';
  if(game.fight.foes.some(e=>e.kind==='thief'))return 'Подарки за бортом · сбей ворону с красным мешком!';
  if(game.fight.foes.some(e=>e.kind==='treasurer'))return 'Казначей везёт 12 монет · перехвати дирижабль';
  if(game.fight.boss?.barrier>0)return 'Ледяной щит · огонь по генератору!';
  if(game.fight.boss)return battle.bosses[game.plan.port][2]+' · '+(game.fight.horn>0?'импульс через '+Math.ceil(game.fight.horn)+' с':'защитный импульс готов');
  if(!game.plan)return '';
  const p=game.plan.course;
  if(game.plan.date){const d=voyages.dailyGoal(game);return 'Рейс дня · '+d[0]+' · '+d[1]}
  if(p>=5)return voyages.goals[game.plan.port].map((g,i)=>g+' '+voyages.resultDetails(game)[i]).join(' · ');
  if(p===1)return (voyages.inWake(game)?'В следе ледокола':'Держись в следе ледокола')+' · льдины '+Math.min(3,game.cleared)+'/3';
  if(p===2)return 'Свет маяка · скалы '+Math.min(3,game.rockJumps)+'/3';
  if(p===3)return game.raceGap===null?'До буя '+Math.max(0,Math.ceil((lengthOfRoute*.72-game.distance)/10))+' м · почта '+(game.distance<voyages.mailAt(game.sailingTime)?'впереди':'позади'):game.raceWon?'Обгон засчитан':'Почта первой прошла буй';
  if(p===4)return 'Суда в строю · '+game.escorts+'/2';
  return 'Подарки для бухты · монеты '+Math.min(12,game.coins)+'/12';
}
function mainAction(){
  if(game.mode==='pause')return resume();
  if(game.mode==='menu')return openAtlas();
  if(game.mode!=='result')return;
  if(game.endless)return start(true);
  if(game.plan.date)return openAtlas(0,true);
  if(game.arrived&&game.plan.port<voyages.names.length-1)return openAtlas(game.plan.port+1);
  if(!game.arrived&&game.checkpoint){
    const cp=game.checkpoint,port=game.plan.port,repaired=game.repaired;start(false,port);game.repaired=repaired;
    for(const k of Object.keys(cp)){
      if(k==='mods')game.mods={...cp.mods};
      else if(['kills','rescued','swells','parries'].includes(k))game.fight[k]=cp[k];else game[k]=cp[k];
    }
    game.health=Math.max(2,game.health);game.harbourTime=cp.sailingTime;game.distance=lengthOfRoute;
    game.checkpoint=cp;game.stage=2;game.objects.forEach(o=>o.done=true);
    battle.summon(game);refresh();return;
  }
  start(false,game.plan.port);
}
function openGuide(){
  if($('guide').open)return;
  guidePaused=game.mode==='play';if(guidePaused)pause();$('guide').showModal();
}
$('guide').addEventListener('close',()=>{if(guidePaused){guidePaused=false;resume()}});
$('action').onclick=mainAction;$('help').onclick=$('instructions').onclick=openGuide;
$('alternative').onclick=()=>{
  if(game.mode==='pause'){
    game.endless=false;game.plan=null;nearDock=null;noticeText='';mode('menu');
    panel('Новогодняя аркада','Рейс 00:00','Огни фьорда','Сто портов ждут подарки. Выйди из Бухты фонарей и доберись до Цитадели полуночи.','Карта портов');
  }else if(game.mode==='result'){
    if(game.arrived&&game.plan&&!game.plan.date&&game.plan.port<voyages.names.length-1)start(false,game.plan.port);
    else openAtlas();
  }else start(true);
};
$('closeGuide').onclick=()=>$('guide').close();$('pause').onclick=pause;
$('sound').onclick=()=>{
  const on=soundtrack.toggle();$('sound').setAttribute('aria-pressed',String(on));$('sound').setAttribute('aria-label',on?'Выключить звук':'Включить звук');
};
window.addEventListener('keydown',e=>{
  if($('yard').open||$('atlas').open||$('guide').open||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.code==='Escape'&&!e.repeat){if(game.mode==='pause')resume();else pause();return}
  if(game.mode==='play'){
    if(e.code==='KeyW'){e.preventDefault();if(!e.repeat&&game.jetFuel>0){game.jetHeld=true;soundtrack.fx('boost')}return}
    if(e.code==='KeyQ'){e.preventDefault();if(!e.repeat)battle.cycleAmmo(game);return}
    if(e.code==='KeyF'){e.preventDefault();game.fight.keyboard=true;return}
    if(e.code==='KeyX'){e.preventDefault();if(!e.repeat)battle.horn(game);return}
    if(e.code==='ArrowDown'){e.preventDefault();game.braking=true;return}
    const keys={Space:jump,ArrowUp:jump,ShiftLeft:boost,ShiftRight:boost,ArrowRight:boost,KeyE:deliver};
    if(keys[e.code]){e.preventDefault();if(!e.repeat)keys[e.code]()}
  }else if(e.code==='Enter'&&!e.repeat&&!(document.activeElement instanceof HTMLButtonElement)){e.preventDefault();mainAction()}
});
window.addEventListener('keyup',e=>{if(e.code==='KeyF'&&game.fight)game.fight.keyboard=false;if(e.code==='KeyW')game.jetHeld=false;if(e.code==='ArrowDown')game.braking=false});
window.addEventListener('blur',pause);document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
function frame(now){
  const dt=previous===undefined?0:Math.max(0,Math.min(.1,(now-previous)/1000));previous=now;
  if(game.mode==='play'){
    // Effects run on real time; slow motion only stretches the game clock.
    let gameDt=dt;
    if(game.slowmo>0){game.slowmo=Math.max(0,game.slowmo-dt);gameDt*=.3}
    const steps=Math.max(1,Math.ceil(gameDt/(1/60)));
    for(let i=0;i<steps&&game.mode==='play';i++)update(gameDt/steps);
  }
  game.shake=(game.shake||0)*Math.exp(-dt*9);if(game.shake<.3)game.shake=0;
  game.whiteout=Math.max(0,(game.whiteout||0)-dt*1.4);game.hurt=Math.max(0,(game.hurt||0)-dt);
  art.render(game,game.mode==='menu'||game.mode==='result'?now/1000:game.time);
  requestAnimationFrame(frame);
}
Promise.all([art.ready, playStudioIntro()]).then(() => {
  requestAnimationFrame(now => {
    frame(now);
    $('launchScreen').classList.add('departing');
    setTimeout(() => {
      loaded = true;
      $('action').disabled = $('alternative').disabled = $('daily').disabled = false;
      $('actionText').textContent = 'Карта портов';
      $('launchScreen').hidden = true;
    }, matchMedia('(prefers-reduced-motion: reduce)').matches?30:450);
  });
}).catch(() => {
  $('launchStatus').textContent = 'Иллюстрации не загрузились';
  const retry = document.createElement('button');
  retry.textContent = 'Повторить'; retry.onclick = () => location.reload();
  $('launchStatus').after(retry);
});


const playfield=$('screen');
function pointTurret(e){game.fight.aimed=art.aim(e.clientX,e.clientY)}
playfield.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&game.mode==='play')pointTurret(e)});
// Mouse button chords do not always emit a second pointerdown.
playfield.addEventListener('mousedown',e=>{
  if(e.button!==2||game.mode!=='play'||e.target.closest('button,dialog'))return;
  e.preventDefault();pointTurret(e);battle.launchRocket(game,game.fight.aimed);
});
playfield.addEventListener('contextmenu',e=>{if(game.mode==='play'&&!e.target.closest('button,dialog'))e.preventDefault()});
window.addEventListener('mouseup',e=>{if(e.button===0&&game.fight)game.fight.mouse=false});
playfield.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||game.mode!=='play'||e.button!==0||e.target.closest('button,dialog'))return;
  pointTurret(e);game.fight.mouse=true;playfield.setPointerCapture(e.pointerId);
});
for(const event of ['pointerup','pointercancel','lostpointercapture']){
  playfield.addEventListener(event,e=>{if(e.pointerType==='mouse'&&game.fight)game.fight.mouse=false});
}
