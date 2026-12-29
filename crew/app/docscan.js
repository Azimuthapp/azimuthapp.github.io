/* Встроенный сканер документов: камера телефона прямо в приложении.
 * Живая подсветка краёв листа, снимок, правка углов пальцем, выравнивание перспективы,
 * «отбеливание» фона (тени и жёлтый свет убираются), несколько страниц подряд.
 * Без библиотек и без интернета. Если живая камера недоступна — снимок системной камерой или из галереи,
 * дальше те же правка углов и выравнивание.
 * DocScan.open({ onDone(blobs), onCancel() }) — blobs: JPEG страниц по порядку. */
(function () {
  'use strict';
  const CSS = `
.ds-root{position:fixed;inset:0;z-index:9999;background:#05080f;color:#f4efe4;display:flex;flex-direction:column;font:15px/1.35 Inter,system-ui,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none}
.ds-top{display:flex;align-items:center;gap:10px;padding:calc(10px + env(safe-area-inset-top)) 14px 10px}
.ds-top .t{flex:1;font-weight:650;letter-spacing:.02em}
.ds-btn{appearance:none;border:1px solid rgba(214,181,118,.45);background:rgba(255,255,255,.06);color:#f4efe4;border-radius:999px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer}
.ds-btn.gold{background:linear-gradient(180deg,#e2c48a,#b8924f);color:#1a1408;border-color:transparent}
.ds-btn:disabled{opacity:.4}
.ds-stage{position:relative;flex:1;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center}
.ds-stage video,.ds-stage .ds-img{max-width:100%;max-height:100%;display:block}
.ds-stage canvas.ds-ov{position:absolute;pointer-events:none}
.ds-hint{position:absolute;left:50%;top:14px;transform:translateX(-50%);background:rgba(5,8,15,.72);border:1px solid rgba(214,181,118,.35);padding:7px 14px;border-radius:999px;font-size:13px;white-space:nowrap}
.ds-bar{display:flex;align-items:center;justify-content:space-between;gap:10px 12px;flex-wrap:wrap;padding:12px 16px calc(14px + env(safe-area-inset-bottom))}
.ds-tools{display:flex;gap:10px;justify-content:center;flex-basis:100%}
.ds-shot{width:74px;height:74px;border-radius:50%;border:4px solid #e2c48a;background:radial-gradient(circle,#f4efe4 0 58%,transparent 60%);cursor:pointer;flex:none}
.ds-shot:active{transform:scale(.94)}
.ds-thumbs{display:flex;gap:6px;overflow-x:auto;padding:0 16px 6px;min-height:0}
.ds-thumbs img{height:54px;border-radius:6px;border:1px solid rgba(214,181,118,.5);flex:none}
.ds-h{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #e2c48a;background:rgba(226,196,138,.18);touch-action:none;cursor:grab}
.ds-seg{display:flex;border:1px solid rgba(214,181,118,.45);border-radius:999px;overflow:hidden}
.ds-seg button{appearance:none;border:0;background:transparent;color:#f4efe4;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
.ds-seg button.on{background:rgba(226,196,138,.22);color:#e2c48a}
.ds-msg{padding:24px;text-align:center;max-width:420px;margin:auto}
.ds-pick{position:relative;overflow:hidden}
.ds-pick input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
`;
  let cssDone = false;
  const T = (x) => (window.CrewI18n ? window.CrewI18n.tr(x) : x);
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = T(html); return e; }

  // ===== поиск листа на кадре =====
  // Яркий лист на более тёмном фоне: порог Оцу, самая большая связная светлая область, 4 крайние точки.
  // Возвращает углы [TL, TR, BR, BL] в долях кадра или null.
  function detectQuad(src, w0, h0) {
    const W = 220, k = W / w0, w = W, h = Math.max(20, Math.round(h0 * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h);
    const a = g.getImageData(0, 0, w, h).data, n = w * h, y = new Uint8Array(n);
    for (let i = 0; i < n; i++) y[i] = (a[i * 4] * 0.3 + a[i * 4 + 1] * 0.59 + a[i * 4 + 2] * 0.11) | 0;
    // размытие 5×5 (две прохода по 3)
    const b = new Uint8Array(n);
    for (let pass = 0; pass < 2; pass++) {
      const s = pass ? b : y, d = pass ? y : b;
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        let sum = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) { const r = yy + dy; if (r < 0 || r >= h) continue; for (let dx = -1; dx <= 1; dx++) { const q = xx + dx; if (q < 0 || q >= w) continue; sum += s[r * w + q]; cnt++; } }
        d[yy * w + xx] = sum / cnt;
      }
    }
    const hist = new Float64Array(256); for (let i = 0; i < n; i++) hist[y[i]]++;
    let total = 0; for (let v = 0; v < 256; v++) total += v * hist[v];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let v = 0; v < 256; v++) { wB += hist[v]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += v * hist[v]; const mB = sB / wB, mF = (total - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF); if (between > best) { best = between; th = v; } }
    const mask = new Uint8Array(n); for (let i = 0; i < n; i++) mask[i] = y[i] > th ? 1 : 0;
    // самая большая связная область
    const lab = new Int32Array(n), stack = new Int32Array(n); let bestLab = 0, bestSize = 0, cur = 0;
    for (let i = 0; i < n; i++) {
      if (!mask[i] || lab[i]) continue;
      cur++; let sp = 0, size = 0; stack[sp++] = i; lab[i] = cur;
      while (sp) { const p = stack[--sp]; size++; const px = p % w, py = (p / w) | 0;
        if (px > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; stack[sp++] = p - 1; }
        if (px < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; stack[sp++] = p + 1; }
        if (py > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cur; stack[sp++] = p - w; }
        if (py < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cur; stack[sp++] = p + w; } }
      if (size > bestSize) { bestSize = size; bestLab = cur; }
    }
    if (bestSize < n * 0.12 || bestSize > n * 0.97) return null;
    let tl = null, tr = null, br = null, bl = null, mTL = Infinity, mTR = -Infinity, mBR = -Infinity, mBL = Infinity;
    for (let i = 0; i < n; i++) {
      if (lab[i] !== bestLab) continue;
      const px = i % w, py = (i / w) | 0, s = px + py, d = px - py;
      if (s < mTL) { mTL = s; tl = [px, py]; } if (s > mBR) { mBR = s; br = [px, py]; }
      if (d > mTR) { mTR = d; tr = [px, py]; } if (d < mBL) { mBL = d; bl = [px, py]; }
    }
    const q = [tl, tr, br, bl].map(([px, py]) => [(px + 0.5) / w, (py + 0.5) / h]);
    // четырёхугольник должен быть выпуклым и не вырожденным
    const area = Math.abs(polyArea(q));
    if (area < 0.12 || !convex(q)) return null;
    // область должна заполнять найденный четырёхугольник (иначе это не лист, а пятно света)
    if (bestSize / n < area * 0.75) return null;
    return q;
  }
  function polyArea(q) { let s = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; s += x1 * y2 - x2 * y1; } return s / 2; }
  function convex(q) { let sign = 0; for (let i = 0; i < 4; i++) { const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4], [cx, cy] = q[(i + 2) % 4]; const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx); if (Math.abs(z) < 1e-6) return false; if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false; } return true; }

  // ===== выравнивание перспективы =====
  // Гомография: точки прямоугольника (u,v) -> точки четырёхугольника на снимке
  function homography(src, dst) {
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [X, Y] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); B.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); B.push(Y);
    }
    for (let c = 0; c < 8; c++) { // Гаусс с выбором главного элемента
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
      for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
    }
    return B.map((v, i) => v / A[i][i]).concat([1]);
  }
  function warp(img, iw, ih, quad, maxSide) {
    const P = quad.map(([x, y]) => [x * iw, y * ih]);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), H = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
    const k = Math.min(1.4, maxSide / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
    const s = document.createElement('canvas'); s.width = iw; s.height = ih;
    const sg = s.getContext('2d', { willReadFrequently: true }); sg.drawImage(img, 0, 0, iw, ih);
    const sd = sg.getImageData(0, 0, iw, ih).data;
    const o = document.createElement('canvas'); o.width = W; o.height = H;
    const og = o.getContext('2d'), od = og.createImageData(W, H), D = od.data;
    const m = homography([[0, 0], [W, 0], [W, H], [0, H]], P);
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
      const z = m[6] * u + m[7] * v + 1, x = (m[0] * u + m[1] * v + m[2]) / z, y = (m[3] * u + m[4] * v + m[5]) / z;
      const x0 = Math.max(0, Math.min(iw - 2, x | 0)), y0 = Math.max(0, Math.min(ih - 2, y | 0)), fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0));
      const i00 = (y0 * iw + x0) * 4, i10 = i00 + 4, i01 = i00 + iw * 4, i11 = i01 + 4, o4 = (v * W + u) * 4;
      for (let ch = 0; ch < 3; ch++) D[o4 + ch] = (sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx) * (1 - fy) + (sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx) * fy;
      D[o4 + 3] = 255;
    }
    og.putImageData(od, 0, 0);
    return o;
  }
  // «Документ»: фон листа становится ровно белым (тень, жёлтый свет и градиент убираются), цвет печатей сохраняется
  function enhance(c) {
    const w = c.width, h = c.height, g = c.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, w, h), a = d.data;
    // фон: уменьшенная копия, где каждая клетка — самая светлая точка окрестности, затем размытие
    const S = 24, bw = Math.ceil(w / S), bh = Math.ceil(h / S), bg = new Float32Array(bw * bh * 3);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const vals = [[], [], []];
      for (let yy = by * S; yy < Math.min(h, by * S + S); yy += 3) for (let xx = bx * S; xx < Math.min(w, bx * S + S); xx += 3) { const i = (yy * w + xx) * 4; vals[0].push(a[i]); vals[1].push(a[i + 1]); vals[2].push(a[i + 2]); }
      for (let ch = 0; ch < 3; ch++) { const v = vals[ch].sort((p, q) => p - q); bg[(by * bw + bx) * 3 + ch] = v[Math.floor(v.length * 0.9)] || 255; }
    }
    const tmp = new Float32Array(bg.length);
    for (let pass = 0; pass < 3; pass++) {
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) for (let ch = 0; ch < 3; ch++) {
        let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = by + dy, xx = bx + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue; s += bg[(yy * bw + xx) * 3 + ch]; n++; }
        tmp[(by * bw + bx) * 3 + ch] = s / n;
      }
      bg.set(tmp);
    }
    for (let yy = 0; yy < h; yy++) {
      const fy = Math.min(bh - 1.001, Math.max(0, yy / S - 0.5)), y0 = fy | 0, ty = fy - y0;
      for (let xx = 0; xx < w; xx++) {
        const fx = Math.min(bw - 1.001, Math.max(0, xx / S - 0.5)), x0 = fx | 0, tx = fx - x0, i = (yy * w + xx) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const b00 = bg[(y0 * bw + x0) * 3 + ch], b10 = bg[(y0 * bw + x0 + 1) * 3 + ch], b01 = bg[((y0 + 1) * bw + x0) * 3 + ch], b11 = bg[((y0 + 1) * bw + x0 + 1) * 3 + ch];
          const B = Math.max(40, (b00 * (1 - tx) + b10 * tx) * (1 - ty) + (b01 * (1 - tx) + b11 * tx) * ty);
          let v = (a[i + ch] / B) * 255; v = 255 - (255 - v) * 1.25; // чуть больше контраста у текста
          a[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
    g.putImageData(d, 0, 0);
    return c;
  }
  // «Ч/Б»: как «Документ», затем оттенки серого с усиленным контрастом (печать и подписи остаются читаемыми)
  function bw(c) {
    enhance(c);
    const g = c.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) { let v = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; v = v > 215 ? 255 : v * 0.92; a[i] = a[i + 1] = a[i + 2] = v; }
    g.putImageData(d, 0, 0); return c;
  }
  // Фото документа из галереи → чистый скан: найти края листа, выровнять, белый фон.
  // Если края листа не найдены уверенно, возвращает исходный файл (лучше фото целиком, чем обрезанный текст).
  async function clean(file, mode) {
    if (!file || !/^image\//.test(file.type || '')) return file;
    try {
      const img = await loadFile(file), iw = img.naturalWidth, ih = img.naturalHeight;
      const q = detectQuad(img, iw, ih);
      if (!q || !convex(q) || Math.abs(polyArea(q)) < 0.25) return file;
      let out = warp(img, iw, ih, q, 2400);
      out = mode === 'bw' ? bw(out) : mode === 'color' ? out : enhance(out);
      const b = await toBlob(out);
      return b ? new File([b], (file.name || 'scan').replace(/\.[^.]+$/, '') + '-scan.jpg', { type: 'image/jpeg' }) : file;
    } catch (e) { return file; }
  }
  function rotate90(c) { const o = document.createElement('canvas'); o.width = c.height; o.height = c.width; const g = o.getContext('2d'); g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); return o; }
  const toBlob = (c) => new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.9));
  function loadFile(f) { return new Promise((res, rej) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = u; }); }

  // ===== экран =====
  function open(opts) {
    if (!cssDone) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); cssDone = true; }
    const root = el('div', 'ds-root'); document.body.appendChild(root);
    const pages = []; let stream = null, loop = 0, closed = false, lastQuad = null, stable = 0;
    const top = el('div', 'ds-top'), title = el('div', 't', 'Сканер документов'), close = el('button', 'ds-btn', 'Закрыть');
    top.append(title, close); root.appendChild(top);
    const stage = el('div', 'ds-stage'); root.appendChild(stage);
    const thumbs = el('div', 'ds-thumbs'); root.appendChild(thumbs);
    const bar = el('div', 'ds-bar'); root.appendChild(bar);
    function stop() { cancelAnimationFrame(loop); clearTimeout(loop); if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; }
    function finish(ok) { if (closed) return; closed = true; stop(); root.remove(); if (ok && pages.length) opts.onDone && opts.onDone(pages.slice()); else opts.onCancel && opts.onCancel(); }
    close.onclick = () => finish(false);
    function renderThumbs() {
      thumbs.innerHTML = ''; pages.forEach((b) => { const i = el('img'); i.src = URL.createObjectURL(b); thumbs.appendChild(i); });
      title.textContent = pages.length ? T('Сканер · страниц:') + ' ' + pages.length : T('Сканер документов');
    }
    const doneBtn = () => { const b = el('button', 'ds-btn gold', 'Готово'); b.disabled = !pages.length; b.onclick = () => finish(true); return b; };
    const fileBtn = (label, capture) => { const l = el('label', 'ds-btn ds-pick', label), inp = el('input'); inp.type = 'file'; inp.accept = 'image/*'; if (capture) inp.setAttribute('capture', 'environment');
      inp.onchange = async () => { const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return; try { const img = await loadFile(f); stop(); edit(img, img.naturalWidth, img.naturalHeight); } catch (e) { /* не картинка */ } }; l.appendChild(inp); return l; };

    // живая камера
    async function camera() {
      stage.innerHTML = ''; bar.innerHTML = '';
      if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return noCamera();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false });
      } catch (e) { return noCamera(); }
      if (closed) { stop(); return; }
      const v = el('video'); v.setAttribute('playsinline', ''); v.muted = true; v.srcObject = stream; stage.appendChild(v);
      const ov = el('canvas', 'ds-ov'); stage.appendChild(ov);
      const hint = el('div', 'ds-hint', 'Наведите камеру на документ'); stage.appendChild(hint);
      const shot = el('button', 'ds-shot'); shot.setAttribute('aria-label', T('Снять'));
      bar.append(fileBtn('Из галереи'), shot, doneBtn());
      try { await v.play(); } catch (e) { /* автозапуск */ }
      const tick = () => {
        if (closed || !v.videoWidth) { loop = setTimeout(tick, 200); return; }
        const r = v.getBoundingClientRect(), sr = stage.getBoundingClientRect();
        ov.style.left = (r.left - sr.left) + 'px'; ov.style.top = (r.top - sr.top) + 'px'; ov.width = r.width; ov.height = r.height;
        const q = detectQuad(v, v.videoWidth, v.videoHeight), g = ov.getContext('2d'); g.clearRect(0, 0, ov.width, ov.height);
        if (q) {
          const moved = !lastQuad || q.some((p, i) => Math.hypot(p[0] - lastQuad[i][0], p[1] - lastQuad[i][1]) > 0.02); stable = moved ? 0 : stable + 1; lastQuad = q;
          g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x * ov.width, y * ov.height) : g.moveTo(x * ov.width, y * ov.height))); g.closePath();
          g.fillStyle = 'rgba(226,196,138,0.16)'; g.fill(); g.lineWidth = 3; g.strokeStyle = stable > 2 ? '#7fd1a0' : '#e2c48a'; g.stroke();
          hint.textContent = T(stable > 2 ? 'Держите ровно и нажмите кнопку' : 'Лист найден');
        } else { lastQuad = null; stable = 0; hint.textContent = T('Положите документ на тёмный фон, весь лист в кадре'); }
        loop = setTimeout(tick, 220);
      };
      tick();
      shot.onclick = () => {
        if (!v.videoWidth) return;
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
        stop(); edit(c, c.width, c.height);
      };
    }
    function noCamera() {
      stage.innerHTML = ''; bar.innerHTML = '';
      const m = el('div', 'ds-msg', '<div style="font-weight:650;font-size:17px;margin-bottom:8px">Камера в приложении недоступна</div><div style="opacity:.75">Разрешите доступ к камере в настройках телефона или сделайте снимок обычной камерой: углы и выравнивание поправим здесь же.</div>');
      const row = el('div'); row.style.cssText = 'display:flex;gap:10px;justify-content:center;margin-top:18px;flex-wrap:wrap';
      row.append(fileBtn('Сделать снимок', true), fileBtn('Из галереи')); m.appendChild(row); stage.appendChild(m);
      bar.append(el('span'), doneBtn());
    }
    // правка углов
    function edit(img, iw, ih) {
      stage.innerHTML = ''; bar.innerHTML = ''; thumbs.style.display = 'none';
      let quad = detectQuad(img, iw, ih) || [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]], mode = 'doc';
      const show = document.createElement('canvas'), sk = Math.min(1, 1400 / Math.max(iw, ih)); show.width = Math.round(iw * sk); show.height = Math.round(ih * sk);
      show.getContext('2d').drawImage(img, 0, 0, show.width, show.height); show.className = 'ds-img'; stage.appendChild(show);
      const ov = el('canvas', 'ds-ov'); stage.appendChild(ov);
      const hint = el('div', 'ds-hint', 'Передвиньте углы на края листа'); stage.appendChild(hint);
      const hs = quad.map(() => { const h = el('div', 'ds-h'); stage.appendChild(h); return h; });
      const geom = () => { const r = show.getBoundingClientRect(), sr = stage.getBoundingClientRect(); return { x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height }; };
      const draw = () => {
        const G = geom(); ov.style.left = G.x + 'px'; ov.style.top = G.y + 'px'; ov.width = G.w; ov.height = G.h;
        const g = ov.getContext('2d'); g.clearRect(0, 0, G.w, G.h); g.fillStyle = 'rgba(5,8,15,0.45)'; g.fillRect(0, 0, G.w, G.h);
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); quad.forEach(([x, y], i) => (i ? g.lineTo(x * G.w, y * G.h) : g.moveTo(x * G.w, y * G.h))); g.closePath(); g.fill();
        g.globalCompositeOperation = 'source-over'; g.lineWidth = 2.5; g.strokeStyle = '#e2c48a'; g.stroke();
        hs.forEach((h, i) => { h.style.left = (G.x + quad[i][0] * G.w) + 'px'; h.style.top = (G.y + quad[i][1] * G.h) + 'px'; });
      };
      hs.forEach((h, i) => {
        h.onpointerdown = (e) => {
          e.preventDefault(); h.setPointerCapture(e.pointerId);
          const move = (ev) => { const G = geom(), sr = stage.getBoundingClientRect(); quad[i] = [Math.min(1, Math.max(0, (ev.clientX - sr.left - G.x) / G.w)), Math.min(1, Math.max(0, (ev.clientY - sr.top - G.y) / G.h))]; draw(); };
          const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
          h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
        };
      });
      requestAnimationFrame(draw); window.addEventListener('resize', draw);
      const seg = el('div', 'ds-seg'), bDoc = el('button', 'on', 'Документ'), bBw = el('button', '', 'Ч/Б'), bCol = el('button', '', 'Цвет');
      const pick = (m, b) => { mode = m; [bDoc, bBw, bCol].forEach((x) => { x.className = x === b ? 'on' : ''; }); };
      bDoc.onclick = () => pick('doc', bDoc); bBw.onclick = () => pick('bw', bBw); bCol.onclick = () => pick('color', bCol);
      seg.append(bDoc, bBw, bCol);
      const again = el('button', 'ds-btn', 'Переснять'), ok = el('button', 'ds-btn gold', 'Сохранить');
      again.onclick = () => { window.removeEventListener('resize', draw); thumbs.style.display = ''; camera(); };
      ok.onclick = async () => {
        if (!convex(quad)) { hint.textContent = T('Углы перепутаны: поставьте их по краям листа'); return; }
        ok.disabled = true; hint.textContent = T('Выравниваю…');
        await new Promise((r) => setTimeout(r, 30));
        let out = warp(img, iw, ih, quad, 2400);
        if (mode === 'doc') out = enhance(out); else if (mode === 'bw') out = bw(out);
        pages.push(await toBlob(out)); window.removeEventListener('resize', draw); thumbs.style.display = ''; renderThumbs();
        if (opts.single) { finish(true); return; }
        camera();
      };
      const rot = el('button', 'ds-btn', '↻'); rot.title = T('Повернуть');
      rot.onclick = () => { const c = rotate90(img instanceof HTMLCanvasElement ? img : (() => { const t = document.createElement('canvas'); t.width = iw; t.height = ih; t.getContext('2d').drawImage(img, 0, 0); return t; })()); window.removeEventListener('resize', draw); edit(c, c.width, c.height); };
      const tools = el('div', 'ds-tools'); tools.append(seg, rot);
      bar.append(tools, again, ok);
    }
    renderThumbs(); camera();
    return { close: () => finish(false) };
  }
  window.DocScan = { open, detectQuad, warp, enhance, bw, clean, homography };
})();
