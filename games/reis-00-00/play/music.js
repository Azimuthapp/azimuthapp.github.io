'use strict';
const soundtrack = (() => {
  let ctx, output, echo, noise, playing=false, enabled=true, timer, beat=0, next=0;
  // J. Pierpont, Jingle Bells. Original bell, bass and sleigh-percussion arrangement.
  // Each bar has eight eighth-note slots. Zero leaves the previous note ringing.
  const opening = [[76,0,76,0,76,0,0,0],[76,0,76,0,76,0,0,0],
    [76,0,79,0,72,0,74,0],[76,0,0,0,0,0,0,0],
    [77,0,77,0,77,0,77,77],[77,0,76,0,76,0,76,76]];
  const tune = [...opening,[76,0,74,0,74,0,76,0],[74,0,0,0,79,0,0,0],
    ...opening,[79,0,79,0,77,0,74,0],[72,0,0,0,0,0,0,0]];
  const C=[60,64,67], F=[65,69,72], G=[55,59,62];
  const chords=[C,C,C,C,F,C,G,G,C,C,C,C,F,C,G,C];
  const freq=n=>440*2**((n-69)/12);
  function init(){
    if(!ctx){
      const Engine=window.AudioContext||window.webkitAudioContext;
      if(!Engine)return false;
      ctx=new Engine();output=ctx.createGain();output.gain.value=.58;output.connect(ctx.destination);
      echo=ctx.createDelay();echo.delayTime.value=.19;
      const wet=ctx.createGain();wet.gain.value=.18;echo.connect(wet);wet.connect(output);
      noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.18),ctx.sampleRate);
      const samples=noise.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*(1-i/samples.length)**2;
    }
    if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    return true;
  }
  function note(n,at,len,vol,type='sine',attack=.009){
    const osc=ctx.createOscillator(),amp=ctx.createGain();
    osc.type=type;osc.frequency.value=freq(n);
    amp.gain.setValueAtTime(.0001,at);amp.gain.exponentialRampToValueAtTime(vol,at+attack);
    amp.gain.exponentialRampToValueAtTime(.0001,at+len);
    osc.connect(amp);amp.connect(output);amp.connect(echo);osc.start(at);osc.stop(at+len+.02);
  }
  function bells(n,t,v=.13){note(n,t,.43,v);note(n+12,t,.18,v*.27);note(n+19,t,.12,v*.10)}
  function jingle(at){
    const src=ctx.createBufferSource(),hi=ctx.createBiquadFilter(),gain=ctx.createGain();
    src.buffer=noise;hi.type='highpass';hi.frequency.value=6500;gain.gain.value=.058;
    src.connect(hi);hi.connect(gain);gain.connect(output);src.start(at);
  }
  function schedule(){
    if(!playing||!enabled||ctx.state!=='running')return;
    if(next<ctx.currentTime)next=ctx.currentTime+.02;
    while(next<ctx.currentTime+.17){
      const bar=Math.floor(beat/8)%tune.length, p=beat%8, chord=chords[bar], t=next;
      const melody=tune[bar][p];
      if(melody)bells(melody,t,.107);
      if(p===0 || p===4)note(chord[p===0?0:2]-12,t,.46,.075,'triangle',.02);
      if(p===2 || p===6){
        for(const n of chord)note(n,t,.27,.024,'triangle');
        jingle(t);
      }
      if(p===7 && bar%2===1)jingle(t);
      next+=60/128/2;beat++;
    }
  }
  function resetTimer(){
    clearInterval(timer);
    if(playing&&enabled&&ctx){next=ctx.currentTime+.04;schedule();timer=setInterval(schedule,70)}
  }
  function start(){playing=true;beat=0;if(enabled)init();resetTimer()}
  function pause(){playing=false;clearInterval(timer);if(ctx)ctx.suspend().catch(()=>{})}
  function resume(){playing=true;if(enabled)init();resetTimer()}
  function toggle(){
    enabled=!enabled;
    if(enabled){init();resetTimer();if(!playing)fx('coin')}
    else {clearInterval(timer);if(ctx)ctx.suspend().catch(()=>{})}
    return enabled;
  }
  // Filtered noise for explosions, ice and impacts; pitch-swept tone for thumps.
  let boomBuffer, lastTick=0;
  function hiss(at,len,vol,type,from,to=from){
    if(!boomBuffer){
      boomBuffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*1.2),ctx.sampleRate);
      const d=boomBuffer.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    }
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),amp=ctx.createGain();
    src.buffer=boomBuffer;filter.type=type;filter.frequency.setValueAtTime(from,at);
    filter.frequency.exponentialRampToValueAtTime(to,at+len);
    amp.gain.setValueAtTime(vol,at);amp.gain.exponentialRampToValueAtTime(.0001,at+len);
    src.connect(filter);filter.connect(amp);amp.connect(output);src.start(at);src.stop(at+len+.02);
  }
  function thump(at,from,to,len,vol){
    const osc=ctx.createOscillator(),amp=ctx.createGain();
    osc.frequency.setValueAtTime(from,at);osc.frequency.exponentialRampToValueAtTime(to,at+len);
    amp.gain.setValueAtTime(vol,at);amp.gain.exponentialRampToValueAtTime(.0001,at+len);
    osc.connect(amp);amp.connect(output);osc.start(at);osc.stop(at+len+.02);
  }
  function fx(id,level=1){
    if(!ctx||!enabled)return;
    const t=ctx.currentTime+.005;
    if(id==='starshot'){note(69,t,.055,.085,'triangle');note(42,t,.075,.08);return}
    if(id==='tick'){
      // Many bullets land each second: keep the hit click quiet and rate-limited.
      if(t-lastTick<.06)return;lastTick=t;note(84+Math.floor(Math.random()*4),t,.05,.05,'square');return;
    }
    if(id==='pop'){hiss(t,.22,.32,'bandpass',2400,500);thump(t,220,60,.2,.28);note(79,t,.12,.06,'triangle');return}
    if(id==='boom'){hiss(t,.75,.55,'lowpass',2600,120);thump(t,140,32,.6,.55);hiss(t+.05,.35,.2,'highpass',5000,2000);return}
    if(id==='bigboom'){
      hiss(t,1.15,.7,'lowpass',3200,80);thump(t,110,26,1,.7);thump(t+.18,90,30,.8,.45);
      hiss(t+.25,.6,.28,'bandpass',1800,300);return;
    }
    if(id==='ice'){hiss(t,.3,.22,'highpass',7000,3500);[96,91,99].forEach((n,i)=>note(n,t+i*.035,.18,.05,'sine'));return}
    if(id==='shield'){[83,88,95,100].forEach((n,i)=>note(n,t+i*.05,.5,.07,'sine'));hiss(t,.5,.12,'highpass',6000,9000);return}
    if(id==='alarm'){for(let i=0;i<3;i++){note(57,t+i*.28,.2,.12,'sawtooth');note(64,t+i*.28+.1,.14,.09,'sawtooth')}return}
    if(id==='fanfare'){
      [[67,0],[72,.12],[76,.24],[79,.36],[84,.56]].forEach(([n,d])=>{note(n,t+d,d>.5?.9:.3,.16,'triangle');note(n-12,t+d,.3,.06,'sine')});
      [72,76,79,84].forEach(n=>note(n,t+.56,1,.05,'triangle'));return;
    }
    if(id==='combo'){const base=72+Math.min(5,level)*2;[0,4,7,12].forEach((k,i)=>note(base+k,t+i*.045,.22,.1,'triangle'));return}
    if(id==='whoosh'){hiss(t,.45,.3,'bandpass',600,4200);note(58,t,.2,.08,'triangle');return}
    if(id==='coin'){bells(88,t,.19);return}
    if(id==='hit'){note(38,t,.4,.3,'sawtooth');note(30,t+.05,.3,.2,'triangle');return}
    const notes={rocket:[47,58,70,82],charge:[71,78,83,90],wobble:[62,59,63,54],jump:[64,70],boost:[43,50,62,74],bonus:[76,83,90],deliver:[74,78,81,86],win:[74,78,81,86,90],end:[62,59,55],break:[53,65],horn:[50,57]};
    (notes[id]||[]).forEach((n,i)=>note(n,t+i*.073,id==='horn'?.65:.24,.18,'triangle'));
  }
  function finish(id){playing=false;clearInterval(timer);fx(id)}
  return {start,pause,resume,toggle,fx,finish};
})();
