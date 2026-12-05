'use strict';
const shipModules={
  twin:{name:'Спаренная турель',icon:'Ⅱ',color:'#ffcf83'},
  engine:{name:'Турбовинт',icon:'»',color:'#89edda'},
  spring:{name:'Пружинный киль',icon:'↑',color:'#d5baff'},
  armor:{name:'Бронепояс',icon:'◆',color:'#a9d6ff'}
};
const moduleOrder=Object.keys(shipModules);
const voyages = (() => {
  const names=['Бухта фонарей','Ледовый мыс','Маяк в тумане','Почтовая гавань','Полярный порт','Янтарные верфи','Хрустальный каньон','Медный архипелаг','Грозовой дозор','Цитадель Бури'];
  const briefs=[
    'Освой штурвал и передай звезду первому маяку. Монеты пополняют запас форсажа.',
    'Держись за ледоколом: в его следе лёд раскалывается сам. Над чистым фарватером — дуги монет.',
    'Запоминай скалы, пока луч маяка прорезает туман. Красный огонёк предупреждает об опасности у самого борта.',
    'Почтовый пароход уже вышел из гавани. Обойди его до красного буя. Монеты и энергетик помогут сохранить темп.',
    'Проведи два судна домой. Удар по корпусу выводит одно из строя, а переданная маяку звезда возвращает отставшего в строй.'
  ];
  const rewards=['Ёлка на причале','Портовая карусель','Духовой оркестр','Башня с курантами','Праздничный салют'];
  const goals=[['Зажечь маяк','Собрать 12 монет'],['Пройти 3 льдины за ледоколом','Сохранить весь корпус'],['Перепрыгнуть 3 скалы','Доставить обе звезды'],['Обогнать почту у красного буя','Собрать 18 монет'],['Привести оба судна','Зажечь все 3 маяка']];
  briefs.push('Верни ремонтникам груз: сбивай воздушные шары снабжения и защищай янтарные верфи от заводных ворон.',
    'Перепрыгивай гребни ледяных валов в каньоне и прорывайся сквозь кольца хрустального змея.',
    'Проведи почту между медными островами. Отбивай ледяные заряды очередями или гудком.',
    'Доставь звёзды к сигнальным постам и сорви воздушную засаду перед Грозовым дозором.',
    'Освободи последний фарватер: перехватывай ледяные залпы и пройди сквозь свиту Короля Белой Бури.');
  goals.push(['Вернуть 2 груза снабжения','Сбить 6 налётчиков'],['Оседлать 2 ледяных вала','Сохранить 2 сердца'],
    ['Перехватить 4 заряда','Собрать 25 монет'],['Зажечь 2 маяка','Сбить 8 налётчиков'],['Сбить 10 налётчиков','Перехватить 6 зарядов']);
  rewards.push('Флаг верфи','Кристалл каньона','Медная звезда','Огни дозора','Корона фьорда');
  const regions=['Южный фьорд','Пояс маяков','Море колоколов','Оловянный берег','Почтовые острова','Стеклянная гряда','Пепельные верфи','Море зеркал','Орбита сияния','Последняя параллель'];
  const landmarks=['маяка','каравана','капеллы','литейной','почтамта','обсерватории','кузницы','миражей','зенита','полуночи'];
  const dispatch=['','Маячники ведут суда вручную: метель заглушила связь.','Колокола отмечают проход конвоя через лёд.','Литейная ждёт контейнеры до смены караула.','Почта потеряла мешки с обратными адресами.','В стеклянной гряде радар принимает льдины за корабли.','На верфях строят ледокол для последнего перехода.','Зеркала отражают сигналы чужой эскадры.','Сияние ослепило дозор. Огни Санты видны с берега.','До полуночи остался один караван. Подарки на твоей палубе.'];
  const places=['Рейд','Затон','Устье','Переправа','Порог','Форт','Причал','Гавань','Дозор','Цитадель'];
  function courseOf(port){return (port+Math.floor(port/10)*3)%10}
  for(let port=10;port<100;port++){
    const chapter=Math.floor(port/10),course=courseOf(port);
    names.push(places[port%10]+' '+landmarks[chapter]);
    briefs.push(dispatch[chapter]+' '+goals[course].join(' · ')+'.');goals.push(goals[course]);rewards.push('Вымпел «'+names[port]+'»');
  }
  const lengths=names.map((_,port)=>55200+port*180);
  const limits=lengths.map(size=>Math.ceil(size/168)+12);
  function feats(s){
    const f=s.fight;
    return [[f.rescued,2,f.kills,6],[f.swells,2,s.health,2],[f.parries,4,s.coins,25],[s.lights,2,f.kills,8],[f.kills,10,f.parries,6]][s.plan.course-5];
  }
  function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
  function save(key,data){try{localStorage.setItem(key,JSON.stringify(data))}catch{}}
  const progressKey='azimut-five-ports-v1';
  function progress(){
    const masks=read(progressKey,[]);
    return names.map((_,i)=>Array.isArray(masks)&&Number.isInteger(masks[i])?(masks[i]&7):0);
  }
  function unlocked(i){return i===0||Boolean(progress()[i-1]&1)}
  function skyTrail(objects,at){
    [308,337,350,344,318].forEach((height,i)=>objects.push({type:'skyStar',height,at:at+i*76}));
  }
  function moduleCrate(objects,at,index,height){
    objects.push({at,type:'module',part:moduleOrder[index%moduleOrder.length],height});
  }
  function day(){return new Date().toISOString().slice(0,10)}
  function random(seed){
    let state=seed>>>0;
    return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296};
  }
  function plan(i,date=null){
    const seed=date?Number(date.replaceAll('-','')):531+817*i;
    const rng=random(seed),port=date?seed%names.length:i;
    const course=courseOf(port),size=lengths[port],objects=[];
    function add(type,at,height=40){objects.push({type,at,height})}
    const docks=course===4? [.24,.57,.89]:course===2||course===8?[.39,.86]:[.28,.84];
    for(let j=0;j<docks.length;j++)objects.push({type:'dock',at:Math.round(size*docks[j]),name:names[port]});
    const cut=docks.map(p=>size*p);
    function coins(at,hs){hs.forEach((h,n)=>add('coin',at+n*47,h))}
    for(const pier of cut)coins(Math.round(pier)-82,[34,34,34,34]);
    coins(size-226,[34,34,34,34]);
    coins(245,[32,32,32]);add('energyDrink',530);coins(650,[105,170,217,230,199]);
    let row=0;
    for(let at=980;at<size-340;at+=(course===0?630:590)-Math.floor(port*.55)){
      if(cut.some(x=>Math.abs(x-at)<245))continue;
      const special=course===1?'ice':course===2?'rock':null;
      const type=port===0&&!date?['ice','shield','rock','battery','ice','rock'][row%6]:special&&row%3!==2?special:['rock','ice','vodka','battery','shield'][Math.floor(rng()*5)];
      add(type,at);
      if(type==='rock'||type==='vodka')coins(at-72,[112,158,160,117]);
      else coins(at+67,[33,33,33]);
      if(row%4===2)add('energyDrink',at+280,46);
      row++;
    }
    if(port===0)add('vodka',1950);
    for(let at=1850;at<size-550;at+=3800)skyTrail(objects,at);
    for(let n=0,at=820;at<size-600;n++,at+=4400)moduleCrate(objects,at,n+port,[42,160,80,210][n%4]);
    return {port,course,size,seconds:limits[port],objects:objects.sort((a,b)=>a.at-b.at),seed,task:seed%3,date};
  }
  function dailyGoal(s){
    const task=s.plan.task;
    if(task===0)return ['Собери 12 монет',Math.min(12,s.coins)+'/12',s.coins>=12];
    if(task===1)return ['Зажги маяк и сохрани весь корпус',s.lights+' ⚓ · '+s.health+'/'+(s.maxHealth??3)+' ♥',s.lights>=1&&s.health===(s.maxHealth??3)];
    return ['Набери 1000 очков в пути',Math.min(1000,s.sailingScore??s.score)+'/1000',(s.sailingScore??s.score)>=1000];
  }
  function objectives(s){
    switch(s.plan.course){
      case 0:return [s.lights>=1,s.coins>=12];
      case 1:return [s.cleared>=3,s.health===(s.maxHealth??3)];
      case 2:return [s.rockJumps>=3,s.lights>=2];
      case 3:return [s.raceWon,s.coins>=18];
      case 4:return [s.escorts===2,s.lights>=3];
      default:{const [a,b,c,d]=feats(s);return [a>=b,c>=d]}
    }
  }
  function resultDetails(s){
    switch(s.plan.course){
      case 0:return [Math.min(1,s.lights)+'/1',Math.min(12,s.coins)+'/12'];
      case 1:return [Math.min(3,s.cleared)+'/3',s.health+'/'+s.maxHealth];
      case 2:return [Math.min(3,s.rockJumps)+'/3',Math.min(2,s.lights)+'/2'];
      case 3:return [s.raceWon?'первым':s.raceGap===null?'буй впереди':'отставание '+s.raceGap.toFixed(1)+' с',Math.min(18,s.coins)+'/18'];
      case 4:return [s.escorts+'/2',Math.min(3,s.lights)+'/3'];
      default:{const [a,b,c,d]=feats(s);return [Math.min(a,b)+'/'+b,Math.min(c,d)+'/'+d]}
    }
  }
  function award(s){
    const masks=progress(),port=s.plan.port,old=masks[port];
    if(s.arrived){const [a,b]=objectives(s);masks[port]=old|1|(a?2:0)|(b?4:0);save(progressKey,masks)}
    return {mask:masks[port],newArrival:s.arrived&&!(old&1)};
  }
  const dailyKey='azimut-daily-ghost-v5',step=.12;
  function dailyBest(date){const b=read(dailyKey,null);return b?.date===date&&Array.isArray(b.track)&&b.track.length?b:null}
  function saveDaily(s){
    const prev=dailyBest(s.plan.date);
    // Finished objectives outrank arrivals, then compare score within the same class.
    const rank=s.arrived?(dailyGoal(s)[2]?2:1):0;
    if(prev&&(prev.rank>rank||prev.rank===rank&&prev.score>=s.score))return false;
    save(dailyKey,{date:s.plan.date,rank,score:s.score,track:s.track});return true;
  }
  function ghostAt(track,time){
    if(!track?.length||time>(track.length-1)*step)return null;
    const tick=time/step,i=Math.floor(tick),a=track[i],b=track[Math.min(i+1,track.length-1)],f=tick-i;
    return {distance:a[0]+(b[0]-a[0])*f,lift:a[1]+(b[1]-a[1])*f};
  }
  const breakerAt=t=>170+201*t+42*Math.sin(t*.35);
  const mailAt=t=>280+212*t;
  function inWake(s){const gap=breakerAt(s.sailingTime)-s.distance;return gap>=12&&gap<=285&&s.lift<35}
  return {regions,names,briefs,rewards,goals,progress,unlocked,day,plan,skyTrail,moduleCrate,dailyGoal,objectives,resultDetails,award,dailyBest,saveDaily,ghostAt,step,breakerAt,mailAt,inWake};
})();
