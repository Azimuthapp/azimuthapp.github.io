/* Распознавание документов моряка без интернета.
 * PDF: текстовый слой читается pdf.js; если текста нет (скан) — страницы распознаются Tesseract
 * (русский + английский). Фото: сразу Tesseract. Затем parse() находит тип документа, название,
 * номер, даты выдачи и окончания; для справки о плавании — судно, должность и периоды.
 * Всё — vendor/ (pdf.js Apache-2.0, tesseract.js Apache-2.0, tessdata_fast Apache-2.0). */
(function () {
  'use strict';
  const BASE = (document.currentScript && document.currentScript.src.replace(/[^/]*$/, '')) || './';
  let pdfjsP = null, workerP = null;

  function pdfjs() {
    if (!pdfjsP) pdfjsP = import(BASE + 'vendor/pdfjs/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = BASE + 'vendor/pdfjs/pdf.worker.min.mjs'; return m; });
    return pdfjsP;
  }
  function ocrWorker(progress) {
    if (!workerP) {
      workerP = Tesseract.createWorker(['rus', 'eng'], 1, {
        workerPath: BASE + 'vendor/tesseract/worker.min.js', corePath: BASE + 'vendor/tesseract/', langPath: BASE + 'vendor/tesseract/',
        gzip: false, cacheMethod: 'none', workerBlobURL: false,
        logger: (m) => { if (OCR.onProgress && m && typeof m.progress === 'number') OCR.onProgress(m.status, m.progress); }
      }).catch((e) => { workerP = null; throw e; });
    }
    return workerP;
  }
  const OCR = { onProgress: null };

  function canvasBlob(c) { return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.85)); }
  function loadImage(blob) { return new Promise((res, rej) => { const u = URL.createObjectURL(blob), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('image')); }; i.src = u; }); }
  // Картинка для распознавания: не больше 2200 px по длинной стороне, серая, с растянутым контрастом
  function prepCanvas(src, w, h) {
    // мелкие снимки увеличиваются: Tesseract плохо читает буквы ниже ~20 px
    const k = Math.min(2200 / Math.max(w, h), (Math.max(w, h) < 1200 ? 1800 / Math.max(w, h) : 1)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  // ink: печать и подпись синими (красными) чернилами убираются — цветные (насыщенные) точки становятся белыми,
  // серый и чёрный печатный текст остаётся
  function grayscale(c, kill, bin, ink) {
    const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), a = d.data;
    let lo = 255, hi = 0; const hist = new Uint32Array(256);
    let inkM = null;
    if (ink) { // синие и красные чернила + их серые края (на 1 точку вокруг, только не тёмный печатный текст)
      const w = c.width, n = a.length / 4; inkM = new Uint8Array(n);
      for (let i = 0; i < n; i++) { const r = a[i * 4], gg = a[i * 4 + 1], b = a[i * 4 + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); if (mx - mn > 30 || b - Math.max(r, gg) > 14) inkM[i] = 1; }
      const grow = new Uint8Array(n);
      for (let i = 0; i < n; i++) { if (inkM[i]) continue; const x = i % w; if ((x > 0 && inkM[i - 1]) || (x < w - 1 && inkM[i + 1]) || (i >= w && inkM[i - w]) || (i + w < n && inkM[i + w])) { const y = a[i * 4] * 0.299 + a[i * 4 + 1] * 0.587 + a[i * 4 + 2] * 0.114; if (y > 100) grow[i] = 1; } }
      for (let i = 0; i < n; i++) if (grow[i]) inkM[i] = 1;
    }
    for (let i = 0; i < a.length; i += 4) { const y = inkM && inkM[i / 4] ? 255 : (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) | 0; a[i] = y; hist[y]++; }
    const n = a.length / 4; let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.01) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.01) { hi = v; break; } }
    const sc = hi > lo ? 255 / (hi - lo) : 1;
    for (let i = 0; i < a.length; i += 4) { const y = Math.max(0, Math.min(255, (a[i] - lo) * sc)); a[i] = a[i + 1] = a[i + 2] = y; }
    if (bin !== false) binarize(a, c.width, c.height);
    if (kill !== false) killLines(a, c.width, c.height);
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').putImageData(d, 0, 0);
    return o;
  }
  // Местный порог (среднее по окну): тень и неравномерный свет на фото не съедают текст
  function binarize(a, w, h) {
    const W = w + 1, I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += a[(y * w + x) * 4]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
    const r = Math.max(8, Math.round(Math.max(w, h) / 60)), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
        out[y * w + x] = a[(y * w + x) * 4] < mean * 0.86 - 4 ? 0 : 255;
      }
    }
    for (let i = 0; i < out.length; i++) a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = out[i];
  }
  // Линии таблиц и рамок мешают Tesseract найти строки (целые строки таблицы пропадают). Буквы короче
  // ~3% страницы, поэтому тёмные отрезки длиннее этого по горизонтали или вертикали стираются.
  function killLines(a, w, h) {
    const dark = (i) => a[i * 4] < 140, minH = Math.max(60, w * 0.06), minV = Math.max(45, h * 0.035), wipe = [];
    for (let y = 0; y < h; y++) {
      let run = 0;
      for (let x = 0; x <= w; x++) {
        if (x < w && dark(y * w + x)) { run++; continue; }
        if (run >= minH) wipe.push([y * w + x - run, 1, run]);
        run = 0;
      }
    }
    for (let x = 0; x < w; x++) {
      let run = 0;
      for (let y = 0; y <= h; y++) {
        if (y < h && dark(y * w + x)) { run++; continue; }
        if (run >= minV) wipe.push([(y - run) * w + x, w, run]);
        run = 0;
      }
    }
    wipe.forEach(([i0, step, n]) => { for (let k = 0; k < n; k++) { const i = (i0 + k * step) * 4; a[i] = a[i + 1] = a[i + 2] = 255; } });
  }
  // Основной проход: без линий таблиц, автоматическая разметка страницы (PSM 3). Для справок о плавании
  // (таблицы) — ещё один проход с линиями и одним блоком текста (PSM 6), берётся тот, где больше периодов.
  async function ocrCanvasR(c, kill, psm, bin, ink) {
    const w = await ocrWorker();
    await w.setParameters({ tessedit_pageseg_mode: String(psm || 3) });
    const r = await w.recognize(grayscale(c, kill, bin, ink));
    const text = (r && r.data && r.data.text) || '', conf = (r && r.data && r.data.confidence) || 0;
    if (window.__ocrDebug) console.log('OCR', kill, psm, bin, Math.round(conf), quality(text));
    return { text, conf };
  }
  async function ocrCanvas(c, kill, psm, bin, ink) { return (await ocrCanvasR(c, kill, psm, bin, ink)).text; }
  // Сколько похожих на слова кусков
  const quality = (t) => (t.match(/[A-Za-zА-Яа-яЁё]{4,}/g) || []).length;
  function rotate(c, deg) {
    const o = document.createElement('canvas'), q = deg % 180 !== 0;
    o.width = q ? c.height : c.width; o.height = q ? c.width : c.height;
    const g = o.getContext('2d'); g.translate(o.width / 2, o.height / 2); g.rotate(deg * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
    return o;
  }
  // Страница боком или вверх ногами: у Tesseract падает уверенность — пробуем повернуть
  async function ocrPage(c, withDeg) {
    let best = await ocrCanvasR(c, true, 3); best.deg = 0;
    if (!(best.conf >= 62 && quality(best.text) >= 6)) {
      for (const deg of [90, 270, 180]) {
        const r = await ocrCanvasR(rotate(c, deg), true, 3);
        if (r.conf > best.conf + 8) { best = r; best.deg = deg; if (best.conf >= 70) break; }
      }
    }
    return withDeg ? best : best.text;
  }
  // Нижняя полоса документа (там машиночитаемая зона), увеличенная
  function bottomStrip(c, part) {
    const h = Math.round(c.height * part), k = Math.max(1, 2000 / c.width), o = document.createElement('canvas');
    o.width = Math.round(c.width * k); o.height = Math.round(h * k);
    const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, c.height - h, c.width, h, 0, 0, o.width, o.height);
    return o;
  }
  // Паспорт и УЛМ: если MRZ не прочиталась целиком, ещё несколько проходов по нижней полосе во всех ориентациях
  async function mrzPass(c, deg0) {
    const degs = [deg0].concat([0, 90, 270, 180].filter((d) => d !== deg0));
    for (const deg of degs) {
      const r = deg ? rotate(c, deg) : c;
      for (const [part, psm, bin, kill] of [[0.38, 6, true, false], [0.3, 6, false, false], [0.45, 11, true, false]]) {
        const t = await ocrCanvas(bottomStrip(r, part), kill, psm, bin);
        if (mrz(norm(t))) return t;
      }
    }
    return '';
  }
  // Часть страницы (доля сверху top … bottom), увеличенная до ~2000 px по ширине
  function band(c, top, bottom, left) {
    left = left || 0;
    const x0 = Math.round(c.width * left), cw = c.width - x0, y0 = Math.round(c.height * top), h = Math.round(c.height * (bottom - top)), k = Math.max(1, 2000 / cw), o = document.createElement('canvas');
    o.width = Math.round(cw * k); o.height = Math.round(h * k);
    const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, x0, y0, cw, h, 0, 0, o.width, o.height);
    return o;
  }
  // Даты выдачи и окончания у свидетельств стоят внизу, поверх печати и подписи — Tesseract их теряет.
  // Ещё проход по нижней половине страницы без цветных чернил.
  async function datesPass(c, deg) {
    const r = deg ? rotate(c, deg) : c; let out = '';
    for (const [top, psm, left] of [[0.5, 6, 0], [0.55, 6, 0.35], [0.45, 11, 0]]) {
      const t = await ocrCanvas(band(r, top, 1, left), false, psm, true, true);
      out += t + '\n';
      const p = parse(out);
      if (p.until || p.unlimited) break;
    }
    return out;
  }
  // Номер мореходной книжки (серия 2 буквы + 7 цифр) напечатан мелко, часто на развороте боком — отдельный проход
  const BOOK_NO = /(?<![A-ZА-Я])([MМ][KК]|[A-ZА-Я]{2})\s?[-№]?\s?(\d{7})(?!\d)/;
  async function bookNumberPass(c, deg0) {
    for (const deg of [deg0].concat([0, 90, 270, 180].filter((d) => d !== deg0))) {
      const r = deg ? rotate(c, deg) : c;
      for (const [left, psm] of [[0, 11], [0.5, 11], [0.5, 6]]) {
        const t = await ocrCanvas(band(r, 0, 1, left), false, psm, true);
        const m = BOOK_NO.exec(t.replace(/[О]/g, '0'));
        if (m && /[MМ][KК]/.test(m[1])) return 'Seaman book No ' + m[0];
      }
    }
    return '';
  }
  const NO_DATES_PASS = /^(passport|seaman_id|seaman_book|seatime)$/;
  async function ocrBest(canvases, onProgress) {
    let text = '';
    const degs = [];
    for (let i = 0; i < canvases.length; i++) { if (onProgress) onProgress('ocr', i / canvases.length); const r = await ocrPage(canvases[i], true); degs.push(r.deg); text += r.text + '\n'; }
    const t1 = norm(text), ty = classify(t1);
    if (canvases.length === 1 && (ty === 'passport' || ty === 'seaman_id' || ty === 'other') && !mrz(t1)) {
      if (onProgress) onProgress('ocr', 0.8);
      const extra = await mrzPass(canvases[0], degs[0]);
      if (extra) text += '\n' + extra;
    }
    let p1 = parse(text);
    if (p1.type === 'seaman_book' && !p1.number && canvases.length === 1) {
      if (onProgress) onProgress('ocr', 0.85);
      const extra = await bookNumberPass(canvases[0], degs[0]); if (extra) { text += '\n' + extra; p1 = parse(text); }
    }
    if (!p1.until && !p1.unlimited && !NO_DATES_PASS.test(p1.type)) {
      if (onProgress) onProgress('ocr', 0.9);
      for (let i = 0; i < canvases.length; i++) {
        text += '\n' + await datesPass(canvases[i], degs[i]);
        const p = parse(text); if (p.until || p.unlimited) break;
      }
    }
    if (classify(t1) === 'seatime') {
      const sc = (t) => seaService(norm(t)).reduce((n, c) => n + (c.vessel ? 2 : 1) + (c.rank ? 0.5 : 0), 0);
      let best = text, bs = sc(text);
      for (const [kill, psm, bin] of [[true, 3, false], [false, 6, false]]) {
        let alt = '';
        for (let i = 0; i < canvases.length; i++) alt += (await ocrCanvas(canvases[i], kill, psm, bin)) + '\n';
        const as = sc(alt); if (as > bs) { best = alt; bs = as; }
      }
      return best;
    }
    return text;
  }

  // Уменьшенная копия страницы для хранения (фото документа)
  function storeBlob(c) {
    const k = Math.min(1, 2000 / Math.max(c.width, c.height));
    if (k >= 1) return canvasBlob(c);
    const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
    o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
    return canvasBlob(o);
  }
  const MAX_PDF_PAGES = 60;
  // Файл -> { text, pages: [Blob…], parts: [текст каждой страницы] } (pages — картинки страниц, сохраняются как фото документа).
  // В одном PDF может быть много документов (скан всей папки): страницы читаются по одной, split() делит их на документы.
  async function read(file, onProgress) {
    OCR.onProgress = onProgress || null;
    const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '');
    if (isPdf) {
      const lib = await pdfjs();
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: BASE + 'vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'vendor/pdfjs/standard_fonts/', isEvalSupported: false }).promise;
      const pages = [], parts = [];
      const n = Math.min(doc.numPages, MAX_PDF_PAGES);
      for (let i = 1; i <= n; i++) {
        const prog = (st, pr) => { if (onProgress) onProgress(st, (i - 1 + (pr || 0)) / n, { page: i, pages: n }); };
        prog('pdf', 0);
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let text = '', line = '', lastY = null;
        tc.items.forEach((it) => { const y = it.transform ? Math.round(it.transform[5]) : 0; if (lastY !== null && Math.abs(y - lastY) > 3) { text += line + '\n'; line = ''; } line += (line && !/\s$/.test(line) ? ' ' : '') + it.str; lastY = y; if (it.hasEOL) { text += line + '\n'; line = ''; lastY = null; } });
        text += line + '\n';
        const vp = page.getViewport({ scale: 1 }), sc = Math.min(4, 2800 / Math.max(vp.width, vp.height));
        const v2 = page.getViewport({ scale: sc }), c = document.createElement('canvas');
        c.width = Math.round(v2.width); c.height = Math.round(v2.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: v2 }).promise;
        pages.push(await storeBlob(c));
        if (text.replace(/\s/g, '').length < 40) text = await ocrBest([c], (st, pr) => prog('ocr', 0.1 + 0.9 * (pr || 0)));
        parts.push(text);
        c.width = c.height = 1; // освободить память до следующей страницы
      }
      return { text: parts.join('\n'), pages, parts, ocr: false, total: doc.numPages };
    }
    const img = await loadImage(file);
    const c = prepCanvas(img, img.naturalWidth, img.naturalHeight);
    const text = await ocrBest([c], onProgress);
    return { text, pages: [await canvasBlob(c)], parts: [text], ocr: true };
  }
  // Страницы (тексты) -> документы: [[номера страниц], …]. Страница продолжает предыдущий документ, если у неё тот же
  // номер (русская и английская стороны свидетельства), если на ней нет ни номера, ни даты выдачи (вторая страница
  // диплома, разворот книжки) или если тип и даты совпадают (номер не прочитался на одной из сторон).
  function langOf(t) { const ru = (String(t).match(/[а-яё]/gi) || []).length, en = (String(t).match(/[a-z]/gi) || []).length; return ru > en * 2 ? 'ru' : en > ru * 2 ? 'en' : ''; }
  const FAM = /^(coc|gmdss|endorsement|cop)$/;
  const FIVE_YEARS = /^(bst|pscrb|frb|aff|ff|mfa|mcare|sdsd|sat|ecdis|radar|imdg|gas_detect|sash|oil_basic|oil_adv|chem_adv|gas_basic|gas_adv|igf_basic|igf_adv|polar_basic|polar_adv|brm|hv|dp)$/; // диплом и его вторая страница (подтверждение) часто распознаются разными типами
  function split(texts) {
    const ID = /^(passport|seaman_id|seaman_book)$/;
    const key = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length >= 5 ? d.slice(-6) : ''; };
    const groups = [];
    texts.forEach((t, i) => {
      const p = parse(t), k = key(p.number), g = groups[groups.length - 1], lang = langOf(t);
      const blank = !String(t || '').replace(/\s/g, '');
      let join = false;
      if (g) {
        if (blank) join = true;
        else if (k && g.keys.includes(k)) join = true;
        else if (ID.test(p.type) || (ID.test(g.type) && g.type !== 'seaman_book')) join = false;
        else if (!p.number && !p.issued && (p.type === g.type || p.type === 'other' || (g.type === 'other' && g.pages.length === 1) || (FAM.test(p.type) && FAM.test(g.type)))) join = true;
        else if (p.type === g.type && p.type !== 'other' && ((p.until && g.untils.includes(p.until)) || (p.issued && g.issueds.includes(p.issued)))) join = true;
        // русская и английская стороны одного свидетельства подряд, номер на одной из них не прочитался
        else if (g.pages.length === 1 && g.lang !== lang && (g.lang && lang ? true : p.type === g.type && p.type !== 'other') && (p.type === g.type || p.type === 'other' || g.type === 'other') && (!(k && g.keys.length) || (p.type === g.type && p.type !== 'other'))) join = true;
      }
      if (join) { g.pages.push(i); if (k) g.keys.push(k); if (p.until) g.untils.push(p.until); if (p.issued) g.issueds.push(p.issued); if (g.type === 'other') g.type = p.type; }
      else groups.push({ pages: [i], keys: k ? [k] : [], untils: p.until ? [p.until] : [], issueds: p.issued ? [p.issued] : [], type: p.type, lang });
    });
    return groups.map((g) => g.pages);
  }

  // ===== разбор текста =====
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    'январ': 1, 'феврал': 2, 'март': 3, 'апрел': 4, 'ма': 5, 'июн': 6, 'июл': 7, 'август': 8, 'сентябр': 9, 'октябр': 10, 'ноябр': 11, 'декабр': 12 };
  const RU_M = '(январ[ья]|феврал[ья]|марта?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|августа?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья])';
  const EN_M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const p2 = (n) => String(n).padStart(2, '0');
  function mk(d, m, y) {
    y = +y; if (y < 100) y += y > 50 ? 1900 : 2000;
    d = +d; m = +m;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1940 || y > 2100) return null;
    return y + '-' + p2(m) + '-' + p2(d);
  }
  function monthNum(w) {
    w = w.toLowerCase();
    if (/^[a-z]/.test(w)) return MON[w.slice(0, 3)];
    if (/^ма[йя]$/.test(w)) return 5;
    if (/^мар/.test(w)) return 3;
    for (const k in MON) if (/[а-я]/.test(k) && k !== 'ма' && w.startsWith(k)) return MON[k];
    return null;
  }
  // Все даты текста с позициями
  function findDates(t) {
    const out = [];
    const push = (i, len, v) => { if (v && !out.some((o) => i < o.i + o.len && o.i < i + len)) out.push({ i, len, v }); };
    let m;
    const iso = /\b(\d{4})[-.](\d{2})[-.](\d{2})\b/g; while ((m = iso.exec(t))) push(m.index, m[0].length, mk(m[3], m[2], m[1]));
    const num = /(?<![\d.])(\d{1,2})\s?[.\/\-]\s?(\d{1,2})\s?[.\/\-]\s?(\d{4}|\d{2}(?!\s\d))(?![\d])/g; while ((m = num.exec(t))) push(m.index, m[0].length, mk(m[1], m[2], m[3]));
    // распознавание со сбоями: «19:05/2023», «04.05.2 028», «12,04.2023»
    const fz = /(?<![\d.])(\d{2})(?:\s?[.,:\/]\s?|\s)(\d{2})\s?[.,:\/]\s?((?:[12]\s?[09]\s?\d\s?\d))(?!\s?\d)/g; while ((m = fz.exec(t))) push(m.index, m[0].length, mk(m[1], m[2], m[3].replace(/\s/g, '')));
    const ru = new RegExp('(?<!\\d)(\\d{1,2})\\s+' + RU_M + '\\s+(\\d{4})', 'gi'); while ((m = ru.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en1 = new RegExp('(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + EN_M + '\\.?,?\\s+(\\d{4})', 'gi'); while ((m = en1.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en3 = new RegExp('(?<!\\d)(\\d{1,2})[-/.]' + EN_M + '[-/.](\\d{4}|\\d{2})(?!\\d)', 'gi'); while ((m = en3.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en2 = new RegExp('\\b' + EN_M + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', 'gi'); while ((m = en2.exec(t))) push(m.index, m[0].length, mk(m[2], monthNum(m[1]), m[3]));
    return out.sort((a, b) => a.i - b.i);
  }
  const L_EXP = /(indicated\s*until|ограничений\s*,?\s*до|valid\s*(?:until|till|to|thru|through)|date\s*of\s*expiry|expiry\s*date|date\s*of\s*expiration|expiration\s*date|expires?(?:\s*on)?|действител[а-яёa-z]*\s*до|срок\s*действия(?:\s*до)?|годе[нн][а-яёa-z]*\s*до|дата\s*окончания(?:\s*срока)?(?:\s*действия)?|дата\s*истечения(?:\s*срока)?(?:\s*действия)?|действует\s*до)/gi;
  const L_ISS = /(date\s*of\s*issue|issue\s*date|issued\s*(?:on|date)?|date\s*issued|дата\s*выдачи|выдан[оа]?|дата\s*оформления|date\s*of\s*(?:examination|collection|test(?:ing)?|vaccination|medical)|examination\s*date|дата\s*(?:медицинского\s+)?(?:осмотра|обследования|освидетельствования|забора|вакцинации|прививки))/gi;
  const L_BIRTH = /(date\s*of\s*birth|of\s+birth|birth\s*date|дата\s*рождения|born)/gi;
  function near(t, re, dates, used) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(t))) {
      const end = m.index + m[0].length;
      const d = dates.find((x) => x.i >= end && x.i - end < 90 && !used.has(x));
      if (d) return d;
    }
    return null;
  }

  // [тип, вес, признаки]. Сначала узкие признаки (пункт Кодекса ПДНВ, точное название курса), затем общие слова.
  const TYPES = [
    ['seatime', 12, [/справк[а-яёa-z]*\s+о\s+плавании/i, /справк[а-яёa-z]*\s+о\s+стаже/i, /sea[\s-]*service/i, /certificate\s+of\s+service/i, /testimonial/i, /стаж[а-яёa-z]*\s+плавани/i, /sign[\s-]*on/i, /sign[\s-]*off/i, /дата\s+списания/i, /дата\s+посадки/i]],
    ['seaman_id', 10, [/удостоверени[а-яёa-z]*\s+личности\s+моряка/i, /паспорт[а-яёa-z]*\s+моряка/i, /seafarer'?s?\s+identity/i, /identity\s+document/i]],
    ['seaman_book', 10, [/мореходн[а-яёa-z]*\s+книжк/i, /seam[ae]n'?s?\s+(?:record\s+)?book/i, /discharge\s+book/i, /continuous\s+discharge/i, /record\s+book/i]],
    ['passport', 6, [/заграничн[а-яёa-z]*\s+паспорт/i, /\bpassport\b/i, /паспорт/i, /P<RUS/]],
    ['coc', 7, [/certificate\s+of\s+competen/i, /диплом/i, /^\W{0,6}диплом\b.{0,12}certificate/im, /валовой\s+вместимостью|gross\s+tonnage/i, /рабочий\s+диплом/i, /officer\s+in\s+charge/i, /chief\s+(?:mate|officer|engineer)/i, /regulation\s+I{1,3}\/\d/i, /правил[а-яёa-z]*\s+I{1,3}\/\d/i]],
    ['endorsement', 9, [/endorsement/i, /подтверждени[а-яёa-z]*\s+(?:диплома|выдачи|о\s+признании)/i, /признани/i]],
    ['cop', 8, [/certificate\s+of\s+proficiency/i, /свидетельств[а-яёa-z]*\s+о\s+квалификаци/i, /able\s+seafarer/i, /rating\s+forming\s+part/i, /вахтенн[а-яёa-z]*\s+(?:матрос|моторист)/i, /A-?II\/[45]/i, /A-?III\/[457]/i]],
    ['bst', 8, [/basic\s+(?:safety\s+)?training/i, /начальн[а-яёa-z]*\s+подготовк/i, /personal\s+survival/i, /A-?VI\/1(?![\d-])/i]],
    ['pscrb', 8, [/survival\s+craft/i, /rescue\s+boats?/i, /спасательн[а-яёa-z]*\s+шлюп/i, /спасательн[а-яёa-z]*\s+средств/i, /A-?VI\/2(?:-1)?(?![\d-])/i]],
    ['frb', 10, [/fast\s+rescue/i, /скоростн[а-яёa-z]*\s+дежурн/i, /A-?VI\/2-2/i]],
    ['aff', 8, [/advanced\s+fire/i, /fire\s*fighting/i, /борьб[а-яёa-z]*\s+с\s+пожар/i, /A-?VI\/3/i]],
    ['mfa', 8, [/medical\s+first\s+aid/i, /перв[а-яёa-z]*\s+медицинск[а-яёa-z]*\s+помощ/i, /A-?VI\/4-1/i]],
    ['mcare', 8, [/medical\s+care/i, /медицинск[а-яёa-z]*\s+уход/i, /A-?VI\/4-2/i]],
    ['sso', 10, [/ship\s+security\s+officer/i, /ответственн[а-яёa-z]*\s+за\s+охрану\s+судна/i, /\bSSO\b/, /A-?VI\/5/i]],
    ['sdsd', 10, [/designated\s+security\s+duties/i, /назначенн[а-яёa-z]*\s+обязанност/i, /A-?VI\/6-2/i, /\bSDSD\b/]],
    ['sat', 9, [/security\s+awareness/i, /осведомл[её]нност[а-яёa-z]*\s+.{0,20}охран/i, /по\s+вопросам\s+охраны/i, /A-?VI\/6-1/i, /\bSAT\b/]],
    ['security', 6, [/охран[а-яёa-z]*\s+суд/i, /ship\s+security/i, /\bISPS\b/i, /ОСПС/]],
    ['gmdss', 8, [/gmdss/i, /гмссб/i, /general\s+operator/i, /restricted\s+operator/i, /радиооператор/i, /\bGOC\b/, /\bROC\b/]],
    ['ecdis', 9, [/ecdis/i, /экнис/i, /electronic\s+chart\s+display/i, /электронн[а-яё]*\W{0,3}\s*[кх]артографическ/i]],
    ['radar', 9, [/\bARPA\b/, /radar\s+(?:observation|navigation|simulator|plotting)/i, /\bРЛС\b|САРП/, /радиолокац/i, /automatic\s+radar\s+plotting/i]],
    ['brm', 8, [/bridge\s+resource/i, /engine[\s-]*room\s+resource/i, /управлени[а-яёa-z]*\s+ресурсами/i, /\bBRM\b/, /\bERM\b/]],
    ['leadership', 8, [/leadership/i, /лидерств/i, /managerial\s+skills/i, /teamwork/i]],
    ['hv', 9, [/high\s+voltage/i, /высоковольт/i, /высокого\s+напряжения/i]],
    ['imdg', 9, [/\bIMDG\b/i, /dangerous\s+goods/i, /опасн[а-яёa-z]*\s+груз/i, /МОПОГ/, /опасн[а-яёa-z]*\s+веществ/i, /dangerous\s+and\s+hazardous/i, /hazardous\s+substances/i, /B-?V\/[bс]/i]],
    ['oil_basic', 12, [/basic\s+training\s+for\s+oil\s+and\s+chemical/i, /начальн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+(?:для|по)\s+грузов[а-яёa-z]*\s+операци[а-яёa-z]*\s+на\s+нефт/i, /A-?V\/1-1(?:-1|,?\s*(?:para(?:graph)?|пункт)\.?\s*1)(?![\d])/i]],
    ['oil_adv', 13, [/advanced\s+training\s+for\s+oil\s+tanker/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}нефтян/i, /A-?V\/1-1(?:-2|,?\s*(?:para(?:graph)?|пункт)\.?\s*2)(?![\d])/i]],
    ['chem_adv', 13, [/advanced\s+training\s+for\s+chemical\s+tanker/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}химовоз/i, /A-?V\/1-1(?:-3|,?\s*(?:para(?:graph)?|пункт)\.?\s*3)(?![\d])/i]],
    ['gas_basic', 12, [/basic\s+training\s+for\s+liquefied\s+gas/i, /начальн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}газовоз/i, /A-?V\/1-2(?:-1|,?\s*(?:para(?:graph)?|пункт)\.?\s*1)(?![\d])/i]],
    ['gas_adv', 13, [/advanced\s+training\s+for\s+liquefied\s+gas/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}газовоз/i, /A-?V\/1-2(?:-2|,?\s*(?:para(?:graph)?|пункт)\.?\s*2)(?![\d])/i]],
    ['gas_detect', 11, [/газового\s+контроля/i, /gas\s+(?:control|detect)/i, /газоанализ/i, /B-?VI\/[ \d]*\s*правило\s+19|regulation\s+19,?\s*p\.?\s*8\.1\.1/i]],
    ['sash', 12, [/sexual\s+(?:harassment|assault)/i, /violence\s+and\s+harassment/i, /\bSASH\b/, /домогательств/i, /насили[а-яё]*\s+и\s+домогат/i, /буллинг/i]],
    ['inland', 11, [/внутренн[а-яёa-z]*\s+водн[а-яёa-z]*\s+пут/i, /inland\s+waterways?/i, /бассейн[а-яёa-z]*\s+внутренн/i, /\bВВП\b/, /БВВП/]],
    ['ism', 9, [/\bISM\s+Code\b/i, /\bМКУБ\b/, /управлени[а-яёa-z]*\s+безопасн[а-яёa-z]*\s+эксплуатац/i, /internal\s+auditor/i]],
    ['bwm', 10, [/ballast\s+water\s+management/i, /балластн[а-яёa-z]*\s+вод/i, /\bBWM\b/]],
    ['tanker', 6, [/tanker/i, /танкер/i, /liquefied\s+gas/i, /сжиженн/i, /нефтеналивн/i]],
    ['passenger', 10, [/passenger\s+ship/i, /crowd\s+management/i, /crisis\s+management/i, /пассажирск[а-яёa-z]*\s+суд/i, /управлени[а-яёa-z]*\s+толп/i, /A-?V\/2/i]],
    ['igf', 11, [/\bIGF\b/i, /gases?\s+or\s+other\s+low[\s-]*flashpoint/i, /низкой\s+температурой\s+вспышки/i, /A-?V\/3/i]],
    ['polar', 11, [/polar\s+(?:waters|code)/i, /полярн[а-яёa-z]*\s+вод/i, /A-?V\/4/i]],
    ['dp', 10, [/dynamic\s+positioning/i, /динамическ[а-яёa-z]*\s+позиционир/i, /\bDPO\b/]],
    ['huet', 10, [/\bHUET\b/i, /\bBOSIET\b/i, /\bFOET\b/i, /helicopter\s+underwater/i, /вертол[её]т/i]],
    ['cook', 9, [/ship'?s?\s+cook/i, /судов[а-яёa-z]*\s+повар/i, /food\s+handling/i, /приготовлени[а-яёa-z]*\s+пищи/i]],
    ['peme', 11, [/pre[\s-]*employment/i, /\bPEME\b/, /physical\s+examination/i, /предрейсов/i, /предварительн[а-яёa-z]*\s+медицинск/i, /\bP\s*&\s*I\b/]],
    ['drug', 12, [/drug/i, /alcohol\s+test/i, /наркот/i, /алкогол/i, /toxicolog/i, /токсиколог/i, /urine/i]],
    ['medical', 8, [/medical\s+(?:certificate|fitness|examination)/i, /медицинск[а-яёa-z]*\s+(?:свидетельств|заключени|осмотр)/i, /fit\s+for\s+(?:duty|sea)/i, /годен\s+к\s+работе/i, /медкомисси/i]],
    ['yellow', 10, [/yellow\s+fever/i, /жёлт[а-яёa-z]*\s+лихорадк|желт[а-яёa-z]*\s+лихорадк/i]],
    ['vaccine', 7, [/vaccination/i, /вакцинаци|прививк/i, /immuniz/i]],
    ['visa', 7, [/\bvisa\b/i, /\bвиза\b/i, /schengen/i, /шенген/i]]
  ];
  // «пункты 1–3 раздела A-VI/4» и т. п.: какая именно подготовка, по пунктам раздела Кодекса ПДНВ
  const PARA = [[/(?:пункт[а-яё]*|paragraphs?)\s+1\s*[-–—]\s*3\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/4/i, 'mfa'], [/(?:пункт[а-яё]*|paragraphs?)\s+4\s*[-–—]\s*6\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/4/i, 'mcare'],
    [/(?:пункт[а-яё]*|paragraphs?)\s+1\s*(?:и|and|[-–—])\s*4\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/1/i, 'bst'], [/paragraph\s+4\s+of\s+section\s+A-?VI\/1/i, 'bst'],
    [/(?:пункт[а-яё]*|paragraphs?)\s+(?:e\s+)?4\s*[-–—]?\s*6\b/i, 'mcare'], [/(?:пункт[а-яё]*|paragraphs?)\s+1\s*[-–—]\s*3\b/i, 'mfa'],
    [/(?:пункт[а-яё]*|paragraphs?)\s+[1Тт|I]\s*(?:и|and)\s*4\b/i, 'bst'], [/(?:пункт[а-яё]*|paragraphs?)\s+6\s*[-–—]\s*8\b/i, 'sdsd'],
    [/(?:пункт[а-яё]*|paragraphs?)\s+1\s*[-–—]\s*4\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/2/i, 'pscrb'], [/(?:пункт[а-яё]*|paragraphs?)\s+1\s*[-–—]\s*4\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/3/i, 'aff'],
    [/(?:пункт[а-яё]*|paragraphs?)\s+6\s*[-–—]\s*8\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/6/i, 'sdsd'], [/(?:пункт[а-яё]*|paragraphs?)\s+1\s*[-–—]\s*4\s+(?:раздела\s+|section\s+)?[AА]-?V[I1l]\/6/i, 'sat']];
  function classify(t) {
    // на лицевой стороне диплома — перечень подготовок (ECDIS, РЛС…): для определения типа он не нужен
    t = t.replace(/(?:перечень\s+подготов|list\s+of\s+training)[\s\S]*?(?=\f|$)/gi, ' ');
    let best = 'other', bestScore = 0;
    const has = (re) => re.test(t);
    const para = PARA.find(([re]) => re.test(t)); if (para && !has(/перечень\s+подготов|list\s+of\s+training/i) && !/диплом/i.test(t.slice(0, 400))) return para[1];
    TYPES.forEach(([k, w, res]) => {
      let s = 0; res.forEach((re) => { if (re.test(t)) s += w; });
      if (k === 'passport' && /моряка|seafarer|seaman/i.test(t)) s -= 6;
      if (k === 'mfa' && /medical\s+care|медицинск[а-яёa-z]*\s+уход/i.test(t)) s -= 4;
      if (k === 'coc' && /endorsement|подтверждени|proficiency|квалификаци/i.test(t)) s -= 3;
      if (k === 'coc' && has(/gmdss|гмссб|радиооператор|general\s+operator|оператор\s+гмссб/i)) s -= 40;
      if (k === 'bst' && has(/tanker|танкер|нефт|химовоз|газовоз|liquefied|passenger|пассажир|IGF|polar|полярн/i)) s -= 10;
      if (k === 'pscrb' && has(/fast\s+rescue|скоростн/i)) s -= 10;
      if (k === 'medical' && has(/pre[\s-]*employment|PEME|предрейсов|drug|наркот|alcohol\s+test/i)) s -= 10;
      if (k === 'peme' && has(/drug|наркот|alcohol\s+test/i) && !has(/pre[\s-]*employment|PEME/i)) s -= 10;
      if (k === 'vaccine' && has(/yellow\s+fever|жёлт|желт/i)) s -= 10;
      if ((k === 'sat' || k === 'security') && has(/ship\s+security\s+officer|designated\s+security|ответственн[а-яёa-z]*\s+за\s+охрану\s+судна|назначенн/i)) s -= 10;
      if (k === 'security' && has(/security\s+awareness|по\s+вопросам\s+охраны/i)) s -= 4;
      if (k === 'tanker' && has(/basic\s+training\s+for|advanced\s+training\s+for|начальн|расширенн|A-?V\/1-[12]/i)) s -= 4;
      if (k === 'gas_basic' && has(/advanced\s+training\s+for\s+liquefied|расширенн/i)) s -= 13;
      if (k === 'oil_basic' && has(/advanced\s+training|расширенн/i)) s -= 13;
      if (s > bestScore) { bestScore = s; best = k; }
    });
    return best;
  }
  const cleanLine = (s) => s.replace(/[|_~=*<>«»"“”]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.,:;\-–—]+|[\s.,:;\-–—]+$/g, '');
  // Строка с названием: содержит ключ типа; ищем отдельно русскую и английскую
  function titleLines(t, type) {
    const all = t.split(/\n+/).map(cleanLine);
    const lines = all.map((l, i) => ({ l, i })).filter((x) => x.l.length >= 4 && x.l.length <= 140);
    const def = TYPES.find((x) => x[0] === type);
    const res = def ? def[2] : [];
    const GEN = /certificate|свидетельств|сертификат|диплом|удостоверени|книжк|паспорт|passport|book|document|report|testimonial|справк/i;
    const BAD = /в\s+соответствии|in\s+accordance|настоящим|this\s+is\s+to|certif(?:y|ies)\s+that|удостоверяется|прош[её]л|has\s+completed|has\s+been|regulation|section|convention|правил[оа]\s|раздел|конвенци|кодекс|code\b|date|дата|name\s+of|фамилия|born|рождени|:\s*(?:да|yes|нет|no)\b/i;
    const score = (x) => (GEN.test(x.l) ? 3 : 0) + res.filter((re) => re.test(x.l)).length * 3 + (x.l === x.l.toUpperCase() && /[A-ZА-Я]{4}/.test(x.l) ? 1.5 : 0)
      - (BAD.test(x.l) ? 7 : 0) - x.l.length / 45 - x.i * 0.08 - ((x.l.match(/[|\[\]{}]/g) || []).length * 2);
    const hit = lines.filter((x) => res.some((re) => re.test(x.l)) || (x.i < 10 && GEN.test(x.l))).sort((a, b) => score(b) - score(a)).filter((x) => score(x) > -2);
    const cnt = (l, re) => (l.match(re) || []).length;
    const isRu = (l) => cnt(l, /[а-яё]/gi) >= 3 && cnt(l, /[а-яё]/gi) > cnt(l, /[a-z]/gi) * 3;
    const isEn = (l) => cnt(l, /[a-z]/gi) >= 3 && cnt(l, /[a-z]/gi) > cnt(l, /[а-яё]/gi) * 3;
    const ru = (hit.find((x) => isRu(x.l)) || {}).l || '';
    const en = (hit.find((x) => isEn(x.l)) || {}).l || '';
    let both = (hit.find((x) => !isRu(x.l) && !isEn(x.l) && /[а-яё]{3}/i.test(x.l) && /[a-z]{3}/i.test(x.l)) || {}).l || '';
    // «НАЗВАНИЕ / TITLE» в одной строке — разделить
    let bRu = '', bEn = '';
    if (both && /\s\/\s/.test(both)) { both.split(/\s\/\s/).forEach((part) => { if (isRu(part) && !bRu) bRu = part; else if (isEn(part) && !bEn) bEn = part; }); }
    const lat = (x) => (isEn(x) ? x.replace(/[АВЕКМНОРСТУХаеорсух]/g, (c) => 'ABEKMHOPCTYXaeopcyx'['АВЕКМНОРСТУХаеорсух'.indexOf(c)]) : x);
    const tidy = (x) => x.replace(/^(?:No\.?|№)\s*\S+\s*/i, '').replace(/\s*(?:№|No\.?)\s*[\w\-\/]+\s*$/i, '').trim();
    return { ru: tidy(ru || bRu || (isRu(both) ? both : '')).slice(0, 120), en: tidy(lat(en || bEn || (isEn(both) ? both : ''))).slice(0, 120) };
  }
  // Номер из государственного реестра документов моряков: 3 буквы (код порта) + 9 цифр, ABC123456789
  function regNumber(t) {
    const CYR = 'АВСЕНКМОРТХУ', LAT = 'ABCEHKMOPTXY';
    const u = t.replace(/[АВСЕНКМОРТХУ]/g, (c) => LAT[CYR.indexOf(c)]);
    const m = /(?<![A-Z0-9])([A-Z]{3})\s?(\d{9})(?!\d)/.exec(u);
    if (m) return m[1] + m[2];
    // третья буква часто читается как цифра: «АВ0123456789» — это ABG123456789
    const m2 = /(?<![A-Z0-9])([A-Z]{2})([06])(\d{9})(?!\d)/.exec(u);
    return m2 ? m2[1] + 'G' + m2[3] : '';
  }
  const REG_TYPES = /^(coc|cop|gmdss|endorsement|sso|mcare|cook)$/;
  function findNumber(t, type) {
    const reg = regNumber(t); if (reg && REG_TYPES.test(type || '')) return reg;
    if (type === 'seaman_book') { const b = /(?<![A-ZА-Я])([MМ][KК])\s?[-№]?\s?(\d{7})(?!\d)/.exec(t.replace(/(?<=[MМ][KК]\s?)[ОO](?=\d)/g, '0')); if (b) return 'МК ' + b[2]; }
    const sid = /(?:УЛМ|SID)[^\n]{0,40}?\b(?:RUS|РУС)\s*[«"“']?\s*((?:\d\s?){7})(?!\d)/i.exec(t) || /(?:RUS|РУС)\s*[«"“']?\s*((?:\d\s?){7})(?!\s?\d)/.exec(t.split('\n').filter((l) => !/<</.test(l)).join('\n'));
    if (sid && /удостоверени[ея]\s+личности\s+моряка|seafarer.?s\s+identity/i.test(t)) return sid[1].replace(/\s/g, '');
    const re = /(?:№|N[oº°]\.?|N[e¢]|No:|Number|Номер|Cert(?:ificate)?\.?\s*No\.?|Серия\s+и\s+номер|Series\s+and\s+number)\s*[:.]?\s*([A-ZА-Я0-9][A-ZА-Я0-9\-\/ ]{2,24}[A-ZА-Я0-9])/gi;
    let m;
    while ((m = re.exec(t))) {
      let v = m[1].replace(/\s{2,}.*$/, '').split(/\s*\/\s+|\s+\/\s*/)[0].trim();
      const tok = v.split(' '); while (tok.length > 1 && !/\d/.test(tok[tok.length - 1])) tok.pop(); v = tok.join(' ');
      v = v.replace(/\s+(?:от|from|dated|issued|выдан|date)\b.*$/i, '').trim();
      if ((v.match(/\d/g) || []).length >= 5 && !/\d{2,3}-\d{2}-\d{2}/.test(v) && !/[а-яёa-z]{3,}/i.test(v) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v) && !/^\d{2}\.\d{2}\.\d{3}$/.test(v)) return v.slice(0, 24);
    }
    if (reg) return reg;
    // номер без метки: 7–10 цифр подряд, не телефон, не ИНН/ОГРН, не номер аккредитации
    const lines = t.split('\n').filter((l) => !/<<|тел|tel|факс|fax|\+7|ИНН|ОГРН|ИНН|e-?mail|ISO/i.test(l));
    const m3 = /(?<![\d.+])(\d{7,10})(?![\d.])/.exec(lines.join('\n'));
    if (m3) return m3[1];
    const m2 = /\b([A-Z0-9]{2}\s?\d{6,8})\b/.exec(t.split('\n').filter((l) => !/<</.test(l)).join('\n'));
    return m2 ? m2[1] : '';
  }
  const RANK_RE = [
['co', /chief\s+(?:mate|officer)|старш[а-яёa-z]*\s+помощник/i], ['2o', /(?:2nd|second)\s+(?:mate|officer)|втор[а-яёa-z]*\s+помощник|2-?й\s+помощник/i],
    ['3o', /(?:3rd|third)\s+(?:mate|officer)|трет[а-яёa-z]*\s+помощник|3-?й\s+помощник/i], ['ce', /chief\s+engineer|старш[а-яёa-z]*\s+механик/i], ['2e', /(?:2nd|second)\s+engineer|втор[а-яёa-z]*\s+механик|2-?й\s+механик/i],
    ['3e', /(?:3rd|third)\s+engineer|трет[а-яёa-z]*\s+механик|3-?й\s+механик/i], ['4e', /(?:4th|fourth)\s+engineer|четв[а-яёa-z]*\s+механик/i], ['eto', /electro[\s-]*technical|\bETO\b|электромеханик/i],
    ['bosun', /bosun|boatswain|боцман/i], ['ab', /\bAB\b|able\s+seam|матрос\s+1/i], ['os', /\bOS\b|ordinary\s+seam|матрос\s+2|матрос/i], ['motorman', /motorman|моторист/i],
    ['oiler', /\boiler\b/i], ['fitter', /fitter|сварщик/i], ['cook', /\bcook\b|повар|кок\b/i], ['steward', /steward|буфетчи/i], ['dcadet', /deck\s+cadet|курсант|практикант/i], ['master', /\bmaster\b|капитан/i]
  ];
  // «Сухогруз» раньше «балкера»: в справках сухогрузом называют и универсальные суда, балкер пишут явно
  const VT_RE = [['general', /general\s+cargo|сухогруз|генгруз|dry\s+cargo|multi-?purpose|многоцелев/i], ['bulk', /bulk|балкер|навалочн/i], ['container', /container|контейнер/i], ['oil', /oil\s+tanker|crude|product\s+tanker|нефтеналивн|танкер/i], ['chem', /chemical|химовоз/i],
    ['gas', /lpg|lng|gas\s+carrier|газовоз/i], ['roro', /ro-?ro|pctc|car\s+carrier|автомобилевоз/i], ['reefer', /reefer|рефрижератор/i],
    ['passenger', /passenger|cruise|пассажир/i], ['offshore', /offshore|psv|ahts|снабжен/i], ['tug', /\btug\b|буксир/i], ['fishing', /fishing|trawler|рыболов|траулер/i]];
  const FLAGS = [['Liberia', /liberia|либери/i], ['Panama', /panama|панам/i], ['Marshall Islands', /marshall|маршалл/i], ['Malta', /malta|мальт/i], ['Bahamas', /bahamas|багам/i],
    ['Cyprus', /cyprus|кипр/i], ['Russia', /russia|росси[ия]|РФ\b/i], ['Singapore', /singapore|сингапур/i], ['Hong Kong', /hong\s*kong|гонконг/i], ['Antigua and Barbuda', /antigua|антигуа/i],
    ['Portugal', /portugal|португал/i], ['Norway', /norway|норвеги/i], ['Greece', /greece|греци/i], ['Netherlands', /netherlands|нидерланд/i], ['Germany', /germany|германи/i],
    ['United Kingdom', /united\s+kingdom|великобритан/i], ['Comoros', /comoros|комор/i], ['Tanzania', /tanzania|танзани/i], ['Belize', /belize|белиз/i], ['Sierra Leone', /sierra\s+leone|сьерра/i],
    ['Cook Islands', /cook\s+islands|острова\s+кука/i], ['Palau', /palau|палау/i], ['Togo', /\btogo\b|того\b/i], ['Cameroon', /cameroon|камерун/i], ['Saint Kitts and Nevis', /kitts|китс/i],
    ['Madeira', /madeira|мадейр/i], ['Turkey', /turkey|турци/i], ['China', /china|китай/i], ['Vanuatu', /vanuatu|вануату/i], ['Gabon', /gabon|габон/i]];
  function findIn(list, s) { const x = list.find(([, re]) => re.test(s)); return x ? x[0] : ''; }
  // Поле справки «Должность: …», «Тип судна: …» (в той же строке или в следующей)
  function fieldIn(list, t, label) {
    const re = new RegExp('(?:' + label + ')\\s*[:\\-–—]?\\s*([^\\n]{0,70}(?:\\n[^\\n]{0,70})?)', 'ig'); let m;
    while ((m = re.exec(t))) { const v = findIn(list, m[1]); if (v) return v; }
    return '';
  }
  const RANK_LBL = 'должност[ьи]|в\\s+качестве|rank|capacity|position';
  const VT_LBL = 'тип\\s+судна|назначение\\s+судна|type\\s+of\\s+(?:the\\s+)?(?:ship|vessel)|ship\\s+type|vessel\\s+type';
  // Справка, в которой не нашлись периоды «с … по …»: берём судно и крайние даты, помечаем «проверь»
  function seaGuess(t) {
    const vs = findVessels(t)[0];
    const ds = findDates(t).filter((d) => !/рождени|birth|выдачи|выдана|issued?|date\s+of\s+issue|дата\s*:?\s*$/i.test(t.slice(Math.max(0, d.i - 40), d.i))).map((d) => d.v).sort();
    const uniq = ds.filter((v, i) => v !== ds[i - 1]);
    if (!vs && uniq.length < 2) return [];
    const from = uniq.length >= 2 ? uniq[0] : '', to = uniq.length >= 2 ? uniq[uniq.length - 1] : '';
    return [{ vessel: vs ? vs.v : '', imo: (/IMO\s*(?:No\.?|№)?\s*[:.]?\s*(\d{7})/i.exec(t) || [])[1] || '', gt: '', kw: '', flag: findIn(FLAGS, t), rank: fieldIn(RANK_RE, t, RANK_LBL) || findIn(RANK_RE, t), vtype: fieldIn(VT_RE, t, VT_LBL) || findIn(VT_RE, t), from, to, guess: true }];
  }
  function findVessels(t) {
    const vessRe = /(?:т\/х|м\/т|м\/с|т\/к|т\/с|с\/с|судн[оае]|vessel(?!s)|m\/v|m\/t|\bmv\b|\bmt\b|name\s+of\s+(?:the\s+)?(?:ship|vessel)|наименование\s+судна|название\s+судна)\s*[:.]?\s*[«"“']?([A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9 .\-]{1,30}?)(?:[»"”']|\s{2,}|,|\n|\s+(?:IMO|флаг|flag|в\s+должности|\())/gi;
    const vessels = []; let m;
    while ((m = vessRe.exec(t))) { const v = cleanLine(m[1]).toUpperCase(); if (v.length >= 2 && !/^(ТИП|TYPE|NAME|FLAG|ФЛАГ|IMO|RANK|SIGN|ДОЛЖНОСТЬ|S|OF|ON)$/.test(v) && !/^(IMO|FLAG|TYPE|RANK|ФЛАГ|ТИП)\b/.test(v)) vessels.push({ i: m.index, v }); }
    return vessels;
  }
  function seaService(t) {
    const dates = findDates(t);
    const vessRe = /(?:т\/х|м\/т|м\/с|т\/к|т\/с|с\/с|судн[оае]|vessel(?!s)|m\/v|m\/t|\bmv\b|\bmt\b|name\s+of\s+(?:the\s+)?(?:ship|vessel)|наименование\s+судна|название\s+судна)\s*[:.]?\s*[«"“']?([A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9 .\-]{1,30}?)(?:[»"”']|\s{2,}|,|\n|\s+(?:IMO|флаг|flag|в\s+должности|\())/gi;
    const vessels = []; let m;
    while ((m = vessRe.exec(t))) { const v = cleanLine(m[1]).toUpperCase(); if (v.length >= 2 && !/^(ТИП|TYPE|NAME|FLAG|ФЛАГ|IMO|RANK|SIGN|ДОЛЖНОСТЬ|S|OF|ON)$/.test(v) && !/^(IMO|FLAG|TYPE|RANK|ФЛАГ|ТИП)\b/.test(v)) vessels.push({ i: m.index, v }); }
    const out = []; let prevEnd = 0;
    // Периоды: «с … по …», «from … to …», либо пары дат подряд; строка таблицы — от конца прошлого периода
    for (let k = 0; k + 1 < dates.length; k++) {
      const a = dates[k], b = dates[k + 1];
      const between = t.slice(a.i + a.len, b.i);
      const linked = /^\s*(?:по|до|to|till|until|[-–—])(?:\s|$)/i.test(between);
      if (linked ? between.length > 160 || (between.match(/\n/g) || []).length > 5 : between.length > 40 || (between.match(/\n/g) || []).length > 1) continue;
      if (!(a.v < b.v)) continue;
      if (/рождени|birth|выдачи|issue/i.test(t.slice(Math.max(0, a.i - 40), a.i))) continue;
      const end = b.i + b.len, row = t.slice(prevEnd, end);
      let vs = vessels.filter((x) => x.i >= prevEnd && x.i < a.i).pop();
      if (!vs) vs = vessels.find((x) => x.i >= a.i && x.i < end);
      if (!vs) vs = vessels.find((x) => x.i >= end && x.i - end < 80);
      if (!vs) { // таблица без «т/х», «M/V»: название — первые заглавные слова строки с датой
        const ls = t.lastIndexOf('\n', a.i - 1) + 1, line = t.slice(Math.max(ls, prevEnd), a.i);
        const nm = /^\s*(?:\d{1,2}[.)]?\s+)?[«"“']?([A-ZА-ЯЁ][A-ZА-ЯЁ0-9.\-]*(?:\s+[A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9.\-]*){0,3})/.exec(line);
        if (nm && nm[1].replace(/[^A-ZА-ЯЁ]/g, '').length >= 3 && !/^(IMO|GT|NO|DATE|ДАТА|С|ПО)\b/.test(nm[1])) vs = { v: nm[1].replace(/\s+\d{5,}.*$/, '').trim() };
      }
      const imo = /IMO\s*(?:No\.?|№)?\s*[:.]?\s*(\d{7})/i.exec(row) || /(?<![\d,.])([6-9]\d{6})(?![\d,.])/.exec(row);
      const gt = /(?:GT|GRT|валовая\s+вместимость|ВВ)\s*[:.]?\s*(\d[\d ]{2,7}\d)/i.exec(row);
      const kw = /(?<!\d)(\d{1,3} \d{3}|\d{3,5})(?!\d)\s*\n?\s*(?:kW|кВт)/i.exec(row);
      out.push({ vessel: vs ? vs.v : '', imo: imo ? imo[1] : '', gt: gt ? gt[1].replace(/\s/g, '') : '', kw: kw ? kw[1].replace(/\s/g, '') : '', flag: findIn(FLAGS, row),
        rank: fieldIn(RANK_RE, row, RANK_LBL) || findIn(RANK_RE, row), vtype: fieldIn(VT_RE, row, VT_LBL) || findIn(VT_RE, row), from: a.v, to: b.v });
      prevEnd = end; k++;
    }
    // справка на одно судно: должность и тип, не найденные в строке периода, берём из всей справки
    if (out.length && new Set(out.map((x) => x.vessel)).size <= 1) {
      const rk = fieldIn(RANK_RE, t, RANK_LBL) || findIn(RANK_RE, t), vtF = fieldIn(VT_RE, t, VT_LBL), vt = vtF || findIn(VT_RE, t);
      out.forEach((x) => { if (!x.rank) x.rank = rk; if (vtF) x.vtype = vtF; else if (!x.vtype) x.vtype = vt; });
    }
    return out;
  }
  // Машиночитаемая зона (MRZ) паспорта и удостоверения моряка: номер и срок с проверкой контрольных цифр (ICAO 9303)
  function mrzCheck(str) {
    const W = [7, 3, 1]; let sum = 0;
    for (let i = 0; i < str.length; i++) { const c = str[i]; const v = c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55; sum += v * W[i % 3]; }
    return String(sum % 10);
  }
  function mrz(t) {
    const CYR = 'АВЕКМНОРСТХУЗ', LAT = 'ABEKMHOPCTXY3';
    const lines = t.toUpperCase().split(/\n+/).map((l) => l.replace(/[АВЕКМНОРСТХУЗ]/g, (c) => LAT[CYR.indexOf(c)]).replace(/[«‹]/g, '<').replace(/\s+/g, ''));
    for (const l of lines) {
      const re = /(\d{6})(\d)([MF<])(\d{6})(\d)/g; let m;
      while ((m = re.exec(l))) {
        if (mrzCheck(m[1]) !== m[2] || mrzCheck(m[4]) !== m[5]) continue;
        const yy = +m[4].slice(0, 2), until = (yy > 60 ? '19' : '20') + m[4].slice(0, 2) + '-' + m[4].slice(2, 4) + '-' + m[4].slice(4, 6);
        // номер документа: 9 знаков + контрольная цифра, перед гражданством (3 знака) и датой рождения
        const head = l.slice(0, m.index); let number = '';
        for (let k = Math.max(0, head.length - 16); k + 10 <= head.length; k++) {
          const nn = head.slice(k, k + 9), cd = head[k + 9];
          if (/^[A-Z0-9<]{9}$/.test(nn) && /\d/.test(nn) && mrzCheck(nn) === cd) { number = nn.replace(/<+$/, ''); break; }
        }
        return { until, number };
      }
    }
    return null;
  }
  // Год, искажённый распознаванием (2091 вместо 2031): одна цифра в годе, чтобы срок стал правдоподобным
  function fixYear(issued, until) {
    const iy = +issued.slice(0, 4), uy = +until.slice(0, 4);
    if (uy - iy <= 20) return until;
    const tail = until.slice(4), cands = [];
    for (let pos = 2; pos < 4; pos++) for (let dgt = 0; dgt <= 9; dgt++) {
      const y = until.slice(0, pos) + dgt + until.slice(pos + 1, 4), d = +y - iy;
      if (d >= 1 && d <= 15) cands.push({ y, w: d === 10 || d === 5 ? 0 : 1 });
    }
    cands.sort((a, b) => a.w - b.w);
    return cands.length ? cands[0].y + tail : until;
  }
  // Диплом ПДНВ: название по должности (шапка диплома одинаковая у всех и плохо читается)
  const COC_CAP = [
    [/chief\s+mate|старш[а-яё]*\s+помощник/i, 'Диплом старшего помощника капитана', 'Certificate of Competency: Chief Mate'],
    [/\bmaster\b|капитан\s*\//i, 'Диплом капитана', 'Certificate of Competency: Master'],
    [/second\s+engineer|втор[а-яё]*\s+механик/i, 'Диплом второго механика', 'Certificate of Competency: Second Engineer Officer'],
    [/chief\s+engineer|старш[а-яё]*\s+механик/i, 'Диплом старшего механика', 'Certificate of Competency: Chief Engineer Officer'],
    [/officer\s+in\s+charge\s+of\s+a\s+navigational|вахтенн[а-яё]*\s+помо[а-яё]*\s+капитан/i, 'Диплом вахтенного помощника капитана', 'Certificate of Competency: Officer in charge of a navigational watch'],
    [/officer\s+in\s+charge\s+of\s+an\s+engineering|вахтенн[а-яё]*\s+механик/i, 'Диплом вахтенного механика', 'Certificate of Competency: Officer in charge of an engineering watch'],
    [/electro[\s-]*technical\s+officer|электромеханик/i, 'Диплом электромеханика', 'Certificate of Competency: Electro-technical Officer'],
  ];
  const KEEP_TITLE = /^(other|visa|tanker|security|vaccine|cook|endorsement|cop|brm|leadership|huet|dp)$/;
  function norm(text) { return String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' '); }
  function parse(text) {
    const t = norm(text);
    const type = classify(t);
    // даты после «№» — это номера («№ 22.08.321»), а не даты
    const nowY = new Date().getFullYear();
    // и даты приказов, резолюций («приказом Минтранса от 19 января 2018 г. № 19»)
    const allDates = findDates(t), dates = allDates.filter((d) => !/(?:№|N[oº°e]\.?)\s*$/i.test(t.slice(Math.max(0, d.i - 6), d.i)) && +d.v.slice(0, 4) <= nowY + 12
      && !/^\s*(?:[гГ]\.?|года)?\s*(?:№|N[oº]\b)/.test(t.slice(d.i + d.len, d.i + d.len + 10))), used = new Set();
    const birth = near(t, L_BIRTH, dates, used); if (birth) used.add(birth);
    // дата рождения встречается на обеих сторонах и в подписи с плохо прочитанной меткой; совсем старые даты — тоже не сроки
    const z0 = mrz(t), maxY = Math.max(z0 ? +z0.until.slice(0, 4) : 0, ...dates.map((d) => +d.v.slice(0, 4)));
    dates.forEach((d) => { if ((birth && d.v === birth.v) || +d.v.slice(0, 4) < maxY - 20) used.add(d); });
    let until = near(t, L_EXP, dates, used); if (until) { used.add(until); until = { ...until, label: true }; }
    let issued = near(t, L_ISS, dates, used); if (issued) used.add(issued);
    const free = dates.filter((d) => !used.has(d)).map((d) => d.v).sort();
    if (!until && free.length >= 2) { const last = free[free.length - 1]; if (!issued || last > issued.v) until = { v: last }; }
    if (!issued && free.length) { const first = free.find((v) => !until || v < until.v); if (first) issued = { v: first }; }
    if (issued && until && issued.v > until.v) { const x = issued; issued = until; until = x; }
    // «Дата выдачи» прочиталась с ошибкой, и рядом с меткой оказалась дата окончания (она в будущем)
    const today = new Date().toISOString().slice(0, 10);
    if (issued && until && issued.v > today) { const f3 = dates.filter((d) => !(birth && d.v === birth.v) && d.v < today && d.v < until.v).map((d) => d.v).sort(); issued = f3.length ? { v: f3[f3.length - 1] } : null; }
    // одна и та же дата на русской и английской странице: если одна копия прочиталась с ошибкой в числе, верим большинству
    const vote = (x) => {
      if (!x) return x;
      const cnt = {}; dates.forEach((d) => { if (d.v.slice(0, 7) === x.v.slice(0, 7) && Math.abs(+d.v.slice(8) - +x.v.slice(8)) <= 10) cnt[d.v] = (cnt[d.v] || 0) + 1; });
      const best = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      return best && cnt[best] > (cnt[x.v] || 0) ? { ...x, v: best } : x;
    };
    until = vote(until); issued = vote(issued);
    // Свидетельства о подготовке выдаются на 5 лет: «до» = выдача + 5 лет (минус день). Если одна из дат прочиталась с ошибкой
    // (печать закрыла цифру), исправляем её по второй — той, что встретилась в тексте чаще или стоит в правильном году.
    if (issued && until && FIVE_YEARS.test(type)) {
      const add = (v, y, dd) => { const [Y, M, D] = v.split('-').map(Number); const e = new Date(Date.UTC(Y + y, M - 1, D + dd)); return e.toISOString().slice(0, 10); };
      const e1 = add(issued.v, 5, -1), e2 = add(issued.v, 5, 0), n = (v) => dates.filter((d) => d.v === v).length;
      const dy = +until.v.slice(0, 4) - +issued.v.slice(0, 4);
      const c1 = add(until.v, -5, 1), c2 = add(until.v, -5, 0);
      if (until.v !== e1 && until.v !== e2 && (n(e1) || n(e2))) until = { ...until, v: n(e1) ? e1 : e2 };
      else if (until.v !== e1 && until.v !== e2 && (n(c1) || n(c2))) issued = { ...issued, v: n(c2) ? c2 : c1 };
      else if (until.v !== e1 && until.v !== e2) {
        if (dy === 5 && until.v.slice(0, 7) === e1.slice(0, 7)) {
          if (n(issued.v) > n(until.v)) until = { ...until, v: e1 };
          else if (n(until.v) > n(issued.v)) issued = { ...issued, v: add(until.v, -5, 1) };
        } else if (dy !== 5 && (until.v.slice(5) === issued.v.slice(5) || add(until.v, 0, 1).slice(5) === issued.v.slice(5) || Math.abs(dy - 5) <= 9 && until.v.slice(5, 7) === issued.v.slice(5, 7))) {
          // год прочитан неверно у одной из дат: верим той, что ближе к сегодняшнему дню по смыслу (окончание — в будущем, выдача — в прошлом)
          if (until.v > today) issued = { ...issued, v: add(until.v, -5, 1) };
          else if (issued.v <= today) until = { ...until, v: e1 };
        }
      }
    }
    if (issued && !until && issued.v > today) { until = issued; issued = null; const f2 = free.filter((v) => v < until.v); if (f2.length) issued = { v: f2[0] }; }
    // «Valid for 5 years / 12 months», «действительно в течение 5 лет»
    if (!until && issued) {
      const per = /(?:valid(?:ity)?\s*(?:for|period)?\s*[:.]?|действител[а-яёa-z]*\s+в\s+течени[ея]|срок\s+действия\s*[:.\-]?)\s*(\d{1,2}|one|two|three|five|один|одного|два|двух|три|трёх|трех|пять|пяти)\s*\(?[a-zа-я ]*\)?\s*(years?|months?|лет|года?|год|месяц[а-яё]*)/i.exec(t);
      if (per) {
        const W = { one: 1, two: 2, three: 3, five: 5, 'один': 1, 'одного': 1, 'два': 2, 'двух': 2, 'три': 3, 'трёх': 3, 'трех': 3, 'пять': 5, 'пяти': 5 };
        const n = /^\d+$/.test(per[1]) ? +per[1] : W[per[1].toLowerCase()] || 0;
        const months = /^(month|месяц)/i.test(per[2]) ? n : n * 12;
        if (months > 0 && months <= 240) { const [y, mo, d] = issued.v.split('-').map(Number); const e = new Date(y, mo - 1 + months, d - 1); until = { v: e.getFullYear() + '-' + p2(e.getMonth() + 1) + '-' + p2(e.getDate()), calc: true }; }
      }
    }
    const tl = titleLines(t, type);
    const res = { type, titleRu: tl.ru, titleEn: tl.en, number: findNumber(t, type), issued: issued ? issued.v : '', until: until ? until.v : '', untilCalc: !!(until && until.calc), unlimited: /бессрочн|unlimited|без\s+ограничения\s+срока|no\s+expiry|life\s+of\s+(?:the\s+)?person|for\s+life|пожизненн/i.test(t), contracts: [] };
    const z = mrz(t);
    if (z) {
      if (res.type === 'other') { const up = t.toUpperCase().replace(/\s+/g, ''); if (/I[S5][<«]?RUS/.test(up)) res.type = 'seaman_id'; else if (/P[<«][A-Z]{3}/.test(up)) res.type = 'passport'; else if (/^\d{7}$/.test(z.number)) res.type = 'seaman_id'; else if (/^\d{9}$/.test(z.number)) res.type = 'passport'; }
      res.until = z.until; res.untilCalc = false;
      if (z.number) res.number = res.type === 'passport' && /^\d{9}$/.test(z.number) ? z.number.slice(0, 2) + ' ' + z.number.slice(2) : z.number;
    }
    // Паспорт и УЛМ: в MRZ даты выдачи нет. Ищем её среди дат документа: раньше окончания не больше чем на 10 лет
    // с небольшим запасом, не дата рождения (она обычно на десятилетия раньше), ближайшая к «окончание − 10 или 5 лет»
    if (!res.issued && res.until && (res.type === 'seaman_id' || res.type === 'passport')) {
      const [Y, M, D] = res.until.split('-').map(Number), U = Date.UTC(Y, M - 1, D), yr = 365.25 * 86400000;
      const cand = findDates(t).filter((d) => !/рождени|birth/i.test(t.slice(Math.max(0, d.i - 50), d.i))).map((d) => d.v).filter((v) => {
        const [y, m, dd] = v.split('-').map(Number), x = Date.UTC(y, m - 1, dd); return x < U && U - x <= 10.1 * yr && U - x >= 4.9 * yr; });
      const score = (v) => { const [y, m, dd] = v.split('-').map(Number), age = (U - Date.UTC(y, m - 1, dd)) / yr; return Math.min(Math.abs(age - 10), Math.abs(age - 5)); };
      cand.sort((a2, b2) => score(a2) - score(b2));
      if (cand.length && score(cand[0]) < 0.05) res.issued = cand[0];
    }
    if (res.issued && res.until && !res.untilCalc) res.until = fixYear(res.issued, res.until);
    // место выдачи: «Место выдачи: Новороссийск», «Place of issue: Saint Petersburg»
    { const pm = /(?:место\s+выдачи|выдан[оа]?\s+в\s+г(?:ороде|\.)|place\s+of\s+issue)\s*[:\/.\-–]?\s*(?:(?:place\s+of\s+issue|место\s+выдачи)\s*[:.]?\s*)?(?:г(?:ород|\.)\s*)?([A-ZА-ЯЁ][A-Za-zА-Яа-яЁё\-]+(?:[ \-][A-ZА-ЯЁ][A-Za-zА-Яа-яЁё\-]+){0,2})/i.exec(t);
      if (pm && !/^(date|дата|number|номер|the|of)$/i.test(pm[1])) res.place = pm[1].replace(/\s+(Date|Дата|Valid|Действ).*$/i, '').trim(); }
    // У известного типа название берётся из справочника типов (в приложении); строка с распознанным названием —
    // только у «другого» документа, визы и общих типов, где название из справочника слишком общее
    if (!KEEP_TITLE.test(res.type)) { res.titleRu = ''; res.titleEn = ''; }
    if (res.type === 'radar') { // РЛС и САРП — обычно два разных свидетельства
      if (/\bARPA\b|САРП|автоматическ[а-яё]*\s+радиолокац|automatic\s+radar/i.test(t)) { res.titleRu = 'Использование САРП'; res.titleEn = 'Operational Use of ARPA'; }
      else if (/radar\s+observation|радиолокационн[а-яё]*\s+станци|радиолокационн[а-яё]*\s+наблюд/i.test(t)) { res.titleRu = 'Использование РЛС (радиолокационное наблюдение и прокладка)'; res.titleEn = 'Radar Observation and Plotting'; }
    }
    if (type === 'coc') {
      const cap = /capacity|должност/i.exec(t), tail = cap ? t.slice(cap.index) : t;
      const c = COC_CAP.find(([re]) => re.test(tail));
      if (c) { res.titleRu = c[1]; res.titleEn = c[2]; }
    }
    if (type === 'seatime') res.contracts = seaService(t);
    if (res.unlimited && !(until && until.label)) { res.until = ''; res.untilCalc = false; }
    if ((res.type === 'seaman_book' || res.type === 'inland') && !(until && until.label)) { res.until = ''; res.untilCalc = false; }
    if (res.type === 'inland') { const m = /(\d{2}[.\/]\d{2}[.\/]\d{4})\s*\n?\s*дата\s+выдачи/i.exec(t); if (m) { const d = findDates(m[1])[0]; if (d) res.issued = d.v; } }
    if (res.type === 'passport' && res.until && (!res.issued || res.issued >= res.until || res.issued > today)) res.issued = (+res.until.slice(0, 4) - 10) + res.until.slice(4);
    // Даты, которые стоит проверить глазами: у 5-летних свидетельств нет даты выдачи или срок не равен «выдача + 5 лет»; у диплома нет даты выдачи
    if (FIVE_YEARS.test(res.type) && !res.unlimited) {
      const plus5 = (v, dd) => { const [Y, M, D] = v.split('-').map(Number); return new Date(Date.UTC(Y + 5, M - 1, D + dd)).toISOString().slice(0, 10); };
      res.doubt = !res.issued || !res.until || (res.until !== plus5(res.issued, -1) && res.until !== plus5(res.issued, 0));
    } else if (/^(coc|gmdss)$/.test(res.type)) res.doubt = !res.issued;
    return res;
  }

  // Номер документа часто повторяется на других страницах того же файла (перечень свидетельств в дипломе).
  // Если номер нигде больше не встречается, а на других страницах есть такой же, отличающийся одной цифрой, — это ошибка чтения.
  function crossNumbers(numbers, texts) {
    const digitsOf = (n) => (n || '').replace(/\D/g, '');
    const all = numbers.map(digitsOf);
    return numbers.map((n, i) => {
      const d = all[i]; if (d.length < 6) return n;
      const others = texts.filter((_, j) => j !== i).join(' ').replace(/(\d)[ \u00a0](?=\d)/g, '$1');
      const runs = others.match(/\d+/g) || [];
      if (runs.includes(d)) return n;
      const cand = [...new Set(runs.filter((r) => r.length === d.length && r !== d && !all.includes(r) && [...r].filter((c, k) => c !== d[k]).length === 1))];
      if (cand.length !== 1) return n;
      let k = 0; return n.replace(/\d/g, () => cand[0][k++]);
    });
  }
  window.CrewScan = { read, parse, split, crossNumbers, findDates, seaService: (x) => seaService(norm(x)), seaGuess: (x) => seaGuess(norm(x)), warm: () => ocrWorker().then(() => true).catch(() => false) };
})();
