'use strict';
const shipyard=(()=>{
  const catalog={
    hull:{name:'Водонепроницаемые отсеки',effect:'Каждая переборка добавляет одно сердце.',base:45,limit:5},
    pump:{name:'Топливный насос',effect:'Расход ранца снижается на 7% за ступень.',base:65,limit:6},
    loader:{name:'Подача звёзд',effect:'Интервал между выстрелами короче на 4% за ступень.',base:90,limit:6},
    horn:{name:'Компрессор гудка',effect:'Перезарядка импульса короче на секунду за ступень.',base:75,limit:5},
    magnet:{name:'Магнитный кран',effect:'Каждая ступень притягивает монеты с большей высоты и расстояния.',base:50,limit:6}
  };
  const key='azimut-shipyard-v1';
  const initial=()=>({coins:45,ranks:{hull:0,pump:0,loader:0,horn:0,magnet:0}});
  let session=initial();
  function read(){
    try{
      const stored=JSON.parse(localStorage.getItem(key));
      if(stored&&Number.isSafeInteger(stored.coins)&&stored.coins>=0){
        session=initial();session.coins=stored.coins;
        for(const [id,item] of Object.entries(catalog)){
          const n=stored.ranks?.[id];if(Number.isInteger(n))session.ranks[id]=Math.max(0,Math.min(n,item.limit));
        }
      }
    }catch{}
    return session;
  }
  const price=(id,rank)=>catalog[id].base*(rank+1)**2;
  function change(action){
    function commit(){
      const account=read();if(!action(account))return false;
      try{localStorage.setItem(key,JSON.stringify(account))}catch{}
      return true;
    }
    return globalThis.navigator?.locks?navigator.locks.request(key,commit):Promise.resolve(commit());
  }
  function buy(id){return change(account=>{
    const rank=account.ranks[id],cost=price(id,rank);
    if(rank>=catalog[id].limit||account.coins<cost)return false;
    account.coins-=cost;account.ranks[id]++;return true;
  })}
  function earn(coins){return change(account=>{account.coins+=coins;return true})}
  function repairCost(port){return 30+Math.floor(port*.6)}
  function repair(s){
    const plan=s.plan;
    return change(account=>{
      if(!s.career||s.plan!==plan||s.mode!=='pause'||s.repaired||s.health>=s.maxHealth)return false;
      const cost=repairCost(plan.port);if(account.coins<cost)return false;
      account.coins-=cost;s.health=Math.min(s.maxHealth,s.health+2);s.repaired=true;
      return true;
    });
  }
  return {catalog,price,read,buy,earn,initial,repairCost,repair};
})();
