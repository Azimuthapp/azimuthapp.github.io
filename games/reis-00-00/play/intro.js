'use strict';

async function playStudioIntro() {
  const layer = document.getElementById('studioIntro');
  const canvas = document.getElementById('studioParticles');
  const logo = document.querySelector('.coverStudio img');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const g = canvas.getContext('2d');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  try {
    await logo.decode();
    if (reduced || !g) {
      layer.classList.add('still');
      await wait(400);
    } else {
      // Fly in tiles sampled from the actual launcher artwork; transparent edges stay transparent.
      const cells = 30;
      const tile = logo.naturalWidth / cells;
      const particles = [];
      for (let row = 0; row < cells; row++) {
        for (let col = 0; col < cells; col++) {
          const n = row*cells + col;
          const noise = Math.sin(n*12.9898+1)*43758.5453;
          const seed = noise-Math.floor(noise);
          particles.push({row,col,seed,theta:n*2.39996,delay:seed*.32});
        }
      }
      const clamp = value => Math.max(0,Math.min(1,value));
      let previousWidth = 0, previousHeight = 0;
      function paint(elapsed) {
        const width = layer.clientWidth, height = layer.clientHeight;
        const dpr = Math.min(devicePixelRatio || 1, 2);
        if (width!==previousWidth || height!==previousHeight) {
          canvas.width = Math.max(1,Math.round(width*dpr));
          canvas.height = Math.max(1,Math.round(height*dpr));
          previousWidth = width; previousHeight = height;
        }
        g.setTransform(dpr,0,0,dpr,0,0);
        g.clearRect(0,0,width,height);
        const size = Math.min(width*.52,height*.48,315), cx = width/2, cy = height*.45;
        const solid = clamp((elapsed-1.28)/.30);
        if (solid < 1) {
          for (const p of particles) {
            const t = clamp((elapsed-p.delay)/1.12);
            const rest = (1-t)*(1-t);
            const theta = p.theta + rest*(.75+p.seed*.4);
            const x = cx + size*((p.col+.5)/cells-.5) + Math.cos(theta)*rest*width*(.32+.43*p.seed);
            const y = cy + size*((p.row+.5)/cells-.5) + Math.sin(theta)*rest*height*(.42+.45*p.seed);
            const side = size/cells*(.32+.68*t);
            g.globalAlpha = clamp(elapsed*5)*(1-solid);
            g.drawImage(logo,p.col*tile,p.row*tile,tile,tile,x-side/2,y-side/2,side+.25,side+.25);
          }
        }
        if (solid>0) {
          g.globalAlpha=solid;
          g.drawImage(logo,cx-size/2,cy-size/2,size,size);
        }
        g.globalAlpha=1;
      }
      await new Promise(resolve => {
        let start;
        function tick(now) {
          start ??= now;
          const elapsed=(now-start)/1000;
          paint(elapsed);
          if(elapsed>.85) layer.classList.add('assembled');
          if(elapsed<1.95)requestAnimationFrame(tick);else resolve();
        }
        requestAnimationFrame(tick);
      });
    }
  } catch {
    layer.classList.add('still');
  }
  await document.querySelector('.coverArt').decode().catch(()=>{});
  layer.classList.add('departing');
  await wait(reduced?40:510);
  layer.hidden=true;
  canvas.width=canvas.height=1;
  await wait(reduced?180:520);
}
