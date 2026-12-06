'use strict';
(() => {
  const held = new Map();
  let aimingFinger = null, rocketArmed = false, stickFinger = null, direction = '', moved = false;
  const stick = $('helmPad');
  const firePad = $('gunPad');
  let rocketStart = null;
  // The fire stick is relative: it measures the drag from where the finger landed,
  // not from the button's centre, so an off-centre touch fires where the gun already points.
  let fireOrigin = null, lastFireRelease = -Infinity;
  function rotateGun(e) {
    const r=firePad.getBoundingClientRect(), radius=r.width/2;
    const point=art.localPoint(firePad,e.clientX,e.clientY);
    const dx=(point.x-fireOrigin.local.x)*2*radius, dy=(point.y-fireOrigin.local.y)*2*radius;
    const distance=Math.hypot(dx,dy);
    if(distance>radius*.2){
      const origin=art.aim(fireOrigin.x,fireOrigin.y), tip=art.aim(e.clientX,e.clientY);
      game.fight.aimAngle=Math.atan2(tip.y-origin.y,tip.x-origin.x);
    }
    const scale=Math.min(1,radius*.47/Math.max(1,distance));
    firePad.style.setProperty('--stick-x',dx*scale+'px');
    firePad.style.setProperty('--stick-y',dy*scale+'px');
  }
  function moveStick(e) {
    const radius = stick.offsetWidth / 2;
    const point = art.localPoint(stick,e.clientX,e.clientY);
    const dx = point.x*2-1, dy = point.y*2-1;
    const scale = radius*.46/Math.max(1,Math.hypot(dx,dy));
    stick.style.setProperty('--stick-x',dx*scale+'px');
    stick.style.setProperty('--stick-y',dy*scale+'px');
    let next = '';
    if (Math.hypot(dx,dy)>.32) {
      moved = true;
      if (dy < -Math.abs(dx)*.8) next = 'lift';
      else if (dx>.32) next = 'boost';
      else if (dx<-.32) next = 'brake';
    }
    if (next === direction) return;
    direction = next;
    game.braking = next === 'brake';
    game.jetHeld = next === 'lift' && game.jetFuel>0;
    if (next === 'lift') { jump(); if(game.jetHeld)soundtrack.fx('boost'); }
    if (next === 'boost') boost();
  }
  function armRocket(value) {
    rocketArmed = value;
    $('rocketPad').setAttribute('aria-pressed', String(value));
  }
  function release(id) {
    const action = held.get(id);
    held.delete(id);
    if (id === stickFinger) {
      stickFinger = null; direction = ''; game.jetHeld = false; game.braking = false;
      stick.style.removeProperty('--stick-x'); stick.style.removeProperty('--stick-y');
    }
    if(action==='gunPad'){
      game.fight.stickFire=false;fireOrigin=null;lastFireRelease=performance.now();
      firePad.style.removeProperty('--stick-x');firePad.style.removeProperty('--stick-y');
    }
    if(action==='rocketPad'){rocketStart=null;game.fight.rocketAim=null}
    if (id === aimingFinger) {
      aimingFinger = null;
      if (game.fight) game.fight.mouse = false;
    }
    if (action) $(action).classList.remove('held');
  }
  window.resetDeck = () => {
    for (const id of held.keys()) release(id);
    if (aimingFinger !== null) release(aimingFinger);
    armRocket(false);
  };
  const deck = $('touchDeck');
  deck.addEventListener('pointerdown', e => {
    const button = e.target.closest('button');
    if (game.mode !== 'play' || !button || button.disabled || button.classList.contains('held')) return;
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    held.set(e.pointerId, button.id);
    button.classList.add('held');
    switch (button.id) {
      case 'helmPad':
        stickFinger=e.pointerId; moved=false; moveStick(e); break;
      case 'gunPad': {
        const f=game.fight;
        fireOrigin={x:e.clientX,y:e.clientY,local:art.localPoint(firePad,e.clientX,e.clientY)};
        // After a pause the gun swings back to the bow, where most raiders come from.
        if(performance.now()-lastFireRelease>2200)f.aimAngle=.13;
        else f.aimAngle??=f.angle;
        f.aimed=null; f.stickFire=true; rotateGun(e); break;
      }
      case 'ammoPad': battle.cycleAmmo(game); break;
      case 'hornPad': battle.horn(game); break;
      case 'rocketPad':
        rocketStart={x:e.clientX,y:e.clientY,drag:false};
        armRocket(!rocketArmed);
        if (rocketArmed) say('Веди на цель и отпусти для пуска', 2);
        break;
    }
  });
  $('screen').addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || game.mode !== 'play' || e.target.closest('button,dialog,nav')) return;
    if (rocketArmed) {
      battle.launchRocket(game, art.aim(e.clientX, e.clientY));
      if (game.fight.reload > 0) armRocket(false);
      return;
    }
    if (aimingFinger !== null) return;
    aimingFinger = e.pointerId;
    $('screen').setPointerCapture(e.pointerId);
    pointTurret(e);
    game.fight.mouse = true;
  });
  $('screen').addEventListener('pointermove', e => {
    if(held.get(e.pointerId)==='gunPad')rotateGun(e);
    if(held.get(e.pointerId)==='rocketPad' && rocketStart &&
       (rocketStart.drag||Math.hypot(e.clientX-rocketStart.x,e.clientY-rocketStart.y)>12)){
      rocketStart.drag=true;armRocket(true);game.fight.rocketAim=art.aim(e.clientX,e.clientY);
    }
    if (e.pointerId === stickFinger) moveStick(e);
    if (e.pointerId === aimingFinger) pointTurret(e);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    window.addEventListener(event, e => {
      if(held.get(e.pointerId)==='rocketPad'){
        if(event==='pointerup' && rocketStart?.drag){
          battle.launchRocket(game,art.aim(e.clientX,e.clientY));armRocket(false);
        }else if(event!=='pointerup')armRocket(false);
      }
      if (event==='pointerup' && e.pointerId===stickFinger && !moved) jump();
      release(e.pointerId);
    });
  }
  $('delivery').addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    deliver();
  });
  $('delivery').onclick = deliver;
  window.gameBack = () => {
    for (const id of ['yard','guide','atlas']) {
      if ($(id).open) { $(id).close(); return true; }
    }
    if (game.mode === 'play') { pause(); return true; }
    if (game.mode === 'pause') { $('alternative').click(); return true; }
    return false;
  };
})();
