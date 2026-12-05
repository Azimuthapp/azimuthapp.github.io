'use strict';
const mapPoints=[[13,73],[32,45],[50,66],[69,39],[87,22]];
const mapRewards=['assets/tree.webp','assets/carousel.webp','assets/band.webp','assets/tower.webp'];
function formatStars(mask){return [1,2,4].map(bit=>mask&bit?'★':'☆').join('')}
function openAtlas(port,daily=false){
  if(!loaded)return;
  const masks=voyages.progress();
  const next=masks.findIndex(m=>!(m&1));
  atlasDay=daily?voyages.day():null;
  selectedPort=daily?voyages.plan(0,atlasDay).port:port??(next===-1?voyages.names.length-1:next);
  paintAtlas();
  if(!$('atlas').open)$('atlas').showModal();
}
function paintAtlas(){
  const masks=voyages.progress();
  $('atlasTitle').textContent=atlasDay?'Рейс дня':'Карта фьорда';
  $('pins').replaceChildren();$('landmarks').replaceChildren();
  const sheet=Math.floor(selectedPort/5);
  $('waters').textContent=voyages.regions[Math.floor(sheet/2)]+' · '+masks.filter(m=>m&1).length+' / 100 портов';
  $('sheet').value=String(sheet);$('prevWaters').disabled=sheet===0;$('otherWaters').disabled=sheet===19;
  $('chart').classList.toggle('north',sheet%2===1);
  mapPoints.forEach(([x,y],n)=>{
    const i=sheet*5+n;
    const pin=document.createElement('button'),number=document.createElement('span'),name=document.createElement('b'),stars=document.createElement('small');
    const accessible=voyages.unlocked(i);pin.className='portPin'+(accessible?'':' locked');
    pin.type='button';pin.style.left=x+'%';pin.style.top=y+'%';
    pin.setAttribute('aria-pressed',String(i===selectedPort));pin.setAttribute('aria-label',voyages.names[i]+(accessible?'':' · закрыт'));
    number.textContent=String(i+1);name.textContent=voyages.names[i];stars.textContent=formatStars(masks[i]);
    pin.append(number,name,stars);pin.onclick=()=>{selectedPort=i;atlasDay=null;paintAtlas()};$('pins').append(pin);
    if(!(masks[i]&1))return;
    const reward=document.createElement(i>=4?'span':'img');
    if(i>=4){reward.textContent=['✺','⚑','❆','★','✧','♛'][(i-4)%6];reward.className='mapFire';reward.setAttribute('aria-label',voyages.rewards[i])}
    else{reward.src=mapRewards[i];reward.alt=voyages.rewards[i]}
    reward.title=voyages.rewards[i];reward.style.left=(x+3)+'%';reward.style.top=(y-3)+'%';$('landmarks').append(reward);
  });
  const i=selectedPort,allowed=Boolean(atlasDay)||voyages.unlocked(i);
  $('portTag').textContent=atlasDay?atlasDay+' · обновление в 00:00 UTC':'Порт '+(i+1)+' из '+voyages.names.length+' · '+formatStars(masks[i]);
  $('portTitle').textContent=voyages.names[i];$('portBrief').textContent=voyages.briefs[i]+' Вход в порт охраняет '+battle.bosses[i][0]+'.';
  $('portGoals').textContent=atlasDay?'Задача дня: '+voyages.dailyGoal({plan:voyages.plan(0,atlasDay),health:3,lights:0,coins:0,score:0})[0]:['Прибыть в порт',...voyages.goals[i]].map((g,j)=>((masks[i]&(1<<j))?'★ ':'☆ ')+g).join('   ·   ');
  const bestToday=atlasDay&&voyages.dailyBest(atlasDay);
  $('portReward').textContent=atlasDay?(bestToday?'Лучший рейс: '+bestToday.score+' очк. Его призрак выйдет рядом.':'Первая попытка запишет твой рейс для следующего старта.'):
    allowed?((masks[i]&1)?'На берегу: ':'За первую доставку: ')+voyages.rewards[i]:'Откроется после прибытия в порт «'+voyages.names[i-1]+'».';
  $('launchPort').disabled=!allowed;$('launchPort').textContent=allowed?'В рейс':'Порт закрыт';
}
$('launchPort').onclick=()=>{
  if(atlasDay&&atlasDay!==voyages.day()){openAtlas(0,true);return}
  const day=atlasDay;
  if(!day&&!voyages.unlocked(selectedPort))return;
  $('atlas').close();start(false,selectedPort,day);
};
$('daily').onclick=()=>openAtlas(0,true);$('closeAtlas').onclick=()=>$('atlas').close();


for(let sheet=0;sheet<20;sheet++){
  const option=document.createElement('option');option.value=String(sheet);
  option.textContent=(sheet*5+1)+'–'+(sheet*5+5)+' · '+voyages.regions[Math.floor(sheet/2)];
  $('sheet').append(option);
}
function selectSheet(sheet){atlasDay=null;selectedPort=sheet*5;paintAtlas()}
$('prevWaters').onclick=()=>selectSheet(Math.floor(selectedPort/5)-1);
$('otherWaters').onclick=()=>selectSheet(Math.floor(selectedPort/5)+1);
$('sheet').onchange=e=>selectSheet(Number(e.target.value));

function paintYard(){
  const account=shipyard.read();
  $('yardCoins').textContent='● '+account.coins.toLocaleString('ru-RU');
  $('yardItems').replaceChildren();
  $('repairPanel').hidden=game.mode!=='pause'||!game.career;
  if(!$('repairPanel').hidden){
    const cost=shipyard.repairCost(game.plan.port);
    $('repairButton').textContent=game.repaired?'Бригада уже побывала на борту':'Вызвать бригаду · '+cost+' мон.';
    $('repairButton').disabled=game.repaired||game.health>=game.maxHealth||account.coins<cost;
  }
  for(const [id,item] of Object.entries(shipyard.catalog)){
    const row=document.createElement('section'),title=document.createElement('h3'),effect=document.createElement('p'),button=document.createElement('button');
    const rank=account.ranks[id],cost=shipyard.price(id,rank);
    title.textContent=item.name+' · '+rank+'/'+item.limit;effect.textContent=item.effect;
    button.textContent=rank===item.limit?'Установлено':'Купить · '+cost+' мон.';
    button.disabled=rank>=item.limit||account.coins<cost;
    button.setAttribute('aria-label',item.name+' — '+button.textContent);
    button.onclick=async()=>{
      button.disabled=true;
      const bought=await shipyard.buy(id);
      $('yardStatus').textContent=bought?'Установлено: '+item.name+'. Доступно со следующего выхода в море.':'Проверь остаток монет.';
      paintYard();
    };
    row.append(title,effect,button);$('yardItems').append(row);
  }
}
function openYard(){paintYard();$('yardStatus').textContent='';$('yard').showModal()}
$('yardOpen').onclick=$('atlasYard').onclick=openYard;
$('repairButton').onclick=async()=>{
  $('repairButton').disabled=true;
  const repaired=await shipyard.repair(game);
  $('yardStatus').textContent=repaired?'Ремонт завершён. Корпус '+game.health+' / '+game.maxHealth+'.':'Ремонт сейчас недоступен.';
  paintYard();
};
$('closeYard').onclick=()=>$('yard').close();
window.addEventListener('storage',()=>{if($('yard').open)paintYard()});
