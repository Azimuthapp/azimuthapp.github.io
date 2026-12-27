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
  function grayscale(c, kill, bin) {
    const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), a = d.data;
    let lo = 255, hi = 0; const hist = new Uint32Array(256);
    for (let i = 0; i < a.length; i += 4) { const y = (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) | 0; a[i] = y; hist[y]++; }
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
  async function ocrCanvasR(c, kill, psm, bin) {
    const w = await ocrWorker();
    await w.setParameters({ tessedit_pageseg_mode: String(psm || 3) });
    const r = await w.recognize(grayscale(c, kill, bin));
    const text = (r && r.data && r.data.text) || '', conf = (r && r.data && r.data.confidence) || 0;
    if (window.__ocrDebug) console.log('OCR', kill, psm, bin, Math.round(conf), quality(text));
    return { text, conf };
  }
  async function ocrCanvas(c, kill, psm, bin) { return (await ocrCanvasR(c, kill, psm, bin)).text; }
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

  // Файл -> { text, pages: [Blob…] } (pages — картинки страниц, сохраняются как фото документа)
  async function read(file, onProgress) {
    OCR.onProgress = onProgress || null;
    const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '');
    if (isPdf) {
      const lib = await pdfjs();
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: BASE + 'vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'vendor/pdfjs/standard_fonts/', isEvalSupported: false }).promise;
      const pages = [], canv = []; let text = '';
      const n = Math.min(doc.numPages, 6);
      for (let i = 1; i <= n; i++) {
        if (onProgress) onProgress('pdf', (i - 1) / n);
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let line = '', lastY = null;
        tc.items.forEach((it) => { const y = it.transform ? Math.round(it.transform[5]) : 0; if (lastY !== null && Math.abs(y - lastY) > 3) { text += line + '\n'; line = ''; } line += (line && !/\s$/.test(line) ? ' ' : '') + it.str; lastY = y; if (it.hasEOL) { text += line + '\n'; line = ''; lastY = null; } });
        text += line + '\n';
        const vp = page.getViewport({ scale: 1 }), sc = Math.min(2.5, 2000 / Math.max(vp.width, vp.height));
        const v2 = page.getViewport({ scale: sc }), c = document.createElement('canvas');
        c.width = Math.round(v2.width); c.height = Math.round(v2.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: v2 }).promise;
        canv.push(c); pages.push(await canvasBlob(c));
      }
      if (text.replace(/\s/g, '').length < 40) {
        text = await ocrBest(canv, onProgress);
      }
      return { text, pages, ocr: false };
    }
    const img = await loadImage(file);
    const c = prepCanvas(img, img.naturalWidth, img.naturalHeight);
    const text = await ocrBest([c], onProgress);
    return { text, pages: [await canvasBlob(c)], ocr: true };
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
    const num = /(?<![\d.])(\d{1,2})\s?[.\/\-]\s?(\d{1,2})\s?[.\/\-]\s?(\d{4}|\d{2})(?![\d])/g; while ((m = num.exec(t))) push(m.index, m[0].length, mk(m[1], m[2], m[3]));
    const ru = new RegExp('(?<!\\d)(\\d{1,2})\\s+' + RU_M + '\\s+(\\d{4})', 'gi'); while ((m = ru.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en1 = new RegExp('(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + EN_M + '\\.?,?\\s+(\\d{4})', 'gi'); while ((m = en1.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en3 = new RegExp('(?<!\\d)(\\d{1,2})[-/.]' + EN_M + '[-/.](\\d{4}|\\d{2})(?!\\d)', 'gi'); while ((m = en3.exec(t))) push(m.index, m[0].length, mk(m[1], monthNum(m[2]), m[3]));
    const en2 = new RegExp('\\b' + EN_M + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', 'gi'); while ((m = en2.exec(t))) push(m.index, m[0].length, mk(m[2], monthNum(m[1]), m[3]));
    return out.sort((a, b) => a.i - b.i);
  }
  const L_EXP = /(indicated\s*until|ограничений\s*,?\s*до|valid\s*(?:until|till|to|thru|through)|date\s*of\s*expiry|expiry\s*date|date\s*of\s*expiration|expiration\s*date|expires?(?:\s*on)?|действител[а-яёa-z]*\s*до|срок\s*действия(?:\s*до)?|годе[нн][а-яёa-z]*\s*до|дата\s*окончания(?:\s*срока)?(?:\s*действия)?|дата\s*истечения(?:\s*срока)?(?:\s*действия)?|действует\s*до)/gi;
  const L_ISS = /(date\s*of\s*issue|issue\s*date|issued\s*(?:on|date)?|date\s*issued|дата\s*выдачи|выдан[оа]?|дата\s*оформления|date\s*of\s*(?:examination|collection|test(?:ing)?|vaccination|medical)|examination\s*date|дата\s*(?:медицинского\s+)?(?:осмотра|обследования|освидетельствования|забора|вакцинации|прививки))/gi;
  const L_BIRTH = /(date\s*of\s*birth|birth\s*date|дата\s*рождения|born)/gi;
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
    ['coc', 7, [/certificate\s+of\s+competen/i, /диплом/i, /рабочий\s+диплом/i, /officer\s+in\s+charge/i, /chief\s+(?:mate|officer|engineer)/i, /regulation\s+I{1,3}\/\d/i, /правил[а-яёa-z]*\s+I{1,3}\/\d/i]],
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
    ['ecdis', 9, [/ecdis/i, /экнис/i, /electronic\s+chart\s+display/i]],
    ['radar', 9, [/\bARPA\b/, /radar\s+(?:observation|navigation|simulator)/i, /\bРЛС\b|САРП/, /радиолокац/i]],
    ['brm', 8, [/bridge\s+resource/i, /engine[\s-]*room\s+resource/i, /управлени[а-яёa-z]*\s+ресурсами/i, /\bBRM\b/, /\bERM\b/]],
    ['leadership', 8, [/leadership/i, /лидерств/i, /managerial\s+skills/i, /teamwork/i]],
    ['hv', 9, [/high\s+voltage/i, /высоковольт/i, /высокого\s+напряжения/i]],
    ['imdg', 9, [/\bIMDG\b/i, /dangerous\s+goods/i, /опасн[а-яёa-z]*\s+груз/i, /МОПОГ/]],
    ['oil_basic', 12, [/basic\s+training\s+for\s+oil\s+and\s+chemical/i, /начальн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+(?:для|по)\s+грузов[а-яёa-z]*\s+операци[а-яёa-z]*\s+на\s+нефт/i, /A-?V\/1-1(?:-1|,?\s*(?:para(?:graph)?|пункт)\.?\s*1)(?![\d])/i]],
    ['oil_adv', 13, [/advanced\s+training\s+for\s+oil\s+tanker/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}нефтян/i, /A-?V\/1-1(?:-2|,?\s*(?:para(?:graph)?|пункт)\.?\s*2)(?![\d])/i]],
    ['chem_adv', 13, [/advanced\s+training\s+for\s+chemical\s+tanker/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}химовоз/i, /A-?V\/1-1(?:-3|,?\s*(?:para(?:graph)?|пункт)\.?\s*3)(?![\d])/i]],
    ['gas_basic', 12, [/basic\s+training\s+for\s+liquefied\s+gas/i, /начальн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}газовоз/i, /A-?V\/1-2(?:-1|,?\s*(?:para(?:graph)?|пункт)\.?\s*1)(?![\d])/i]],
    ['gas_adv', 13, [/advanced\s+training\s+for\s+liquefied\s+gas/i, /расширенн[а-яёa-z]*\s+подготовк[а-яёa-z]*\s+.{0,60}газовоз/i, /A-?V\/1-2(?:-2|,?\s*(?:para(?:graph)?|пункт)\.?\s*2)(?![\d])/i]],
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
  function classify(t) {
    let best = 'other', bestScore = 0;
    const has = (re) => re.test(t);
    TYPES.forEach(([k, w, res]) => {
      let s = 0; res.forEach((re) => { if (re.test(t)) s += w; });
      if (k === 'passport' && /моряка|seafarer|seaman/i.test(t)) s -= 6;
      if (k === 'mfa' && /medical\s+care|медицинск[а-яёa-z]*\s+уход/i.test(t)) s -= 4;
      if (k === 'coc' && /endorsement|подтверждени|proficiency|квалификаци/i.test(t)) s -= 3;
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
  function findNumber(t) {
    const sid = /(?:УЛМ|SID)[^\n]{0,40}?\b(?:RUS|РУС)\s*[«"“']?\s*((?:\d\s?){7})(?!\d)/i.exec(t) || /(?:RUS|РУС)\s*[«"“']?\s*((?:\d\s?){7})(?!\s?\d)/.exec(t.split('\n').filter((l) => !/<</.test(l)).join('\n'));
    if (sid && /удостоверени[ея]\s+личности\s+моряка|seafarer.?s\s+identity/i.test(t)) return sid[1].replace(/\s/g, '');
    const re = /(?:№|N[oº°]\.?|No:|Number|Номер|Cert(?:ificate)?\.?\s*No\.?|Серия\s+и\s+номер|Series\s+and\s+number)\s*[:.]?\s*([A-ZА-Я0-9][A-ZА-Я0-9\-\/ ]{2,24}[A-ZА-Я0-9])/gi;
    let m;
    while ((m = re.exec(t))) {
      let v = m[1].replace(/\s{2,}.*$/, '').split(/\s*\/\s+|\s+\/\s*/)[0].trim();
      const tok = v.split(' '); while (tok.length > 1 && !/\d/.test(tok[tok.length - 1])) tok.pop(); v = tok.join(' ');
      v = v.replace(/\s+(?:от|from|dated|issued|выдан|date)\b.*$/i, '').trim();
      if (/\d/.test(v) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v)) return v.slice(0, 24);
    }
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
  const VT_RE = [['bulk', /bulk|балкер|навалочн/i], ['container', /container|контейнер/i], ['oil', /oil\s+tanker|crude|product\s+tanker|нефтеналивн|танкер/i], ['chem', /chemical|химовоз/i],
    ['gas', /lpg|lng|gas\s+carrier|газовоз/i], ['roro', /ro-?ro|pctc|car\s+carrier|автомобилевоз/i], ['reefer', /reefer|рефрижератор/i], ['general', /general\s+cargo|сухогруз|генгруз/i],
    ['passenger', /passenger|cruise|пассажир/i], ['offshore', /offshore|psv|ahts|снабжен/i], ['tug', /\btug\b|буксир/i], ['fishing', /fishing|trawler|рыболов|траулер/i]];
  const FLAGS = [['Liberia', /liberia|либери/i], ['Panama', /panama|панам/i], ['Marshall Islands', /marshall|маршалл/i], ['Malta', /malta|мальт/i], ['Bahamas', /bahamas|багам/i],
    ['Cyprus', /cyprus|кипр/i], ['Russia', /russia|росси[ия]|РФ\b/i], ['Singapore', /singapore|сингапур/i], ['Hong Kong', /hong\s*kong|гонконг/i], ['Antigua and Barbuda', /antigua|антигуа/i],
    ['Portugal', /portugal|португал/i], ['Norway', /norway|норвеги/i], ['Greece', /greece|греци/i], ['Netherlands', /netherlands|нидерланд/i], ['Germany', /germany|германи/i],
    ['United Kingdom', /united\s+kingdom|великобритан/i], ['Comoros', /comoros|комор/i], ['Tanzania', /tanzania|танзани/i], ['Belize', /belize|белиз/i], ['Sierra Leone', /sierra\s+leone|сьерра/i],
    ['Cook Islands', /cook\s+islands|острова\s+кука/i], ['Palau', /palau|палау/i], ['Togo', /\btogo\b|того\b/i], ['Cameroon', /cameroon|камерун/i], ['Saint Kitts and Nevis', /kitts|китс/i],
    ['Madeira', /madeira|мадейр/i], ['Turkey', /turkey|турци/i], ['China', /china|китай/i], ['Vanuatu', /vanuatu|вануату/i], ['Gabon', /gabon|габон/i]];
  function findIn(list, s) { const x = list.find(([, re]) => re.test(s)); return x ? x[0] : ''; }
  // Справка, в которой не нашлись периоды «с … по …»: берём судно и крайние даты, помечаем «проверь»
  function seaGuess(t) {
    const vs = findVessels(t)[0];
    const ds = findDates(t).filter((d) => !/рождени|birth|выдачи|выдана|issued?|date\s+of\s+issue|дата\s*:?\s*$/i.test(t.slice(Math.max(0, d.i - 40), d.i))).map((d) => d.v).sort();
    const uniq = ds.filter((v, i) => v !== ds[i - 1]);
    if (!vs && uniq.length < 2) return [];
    const from = uniq.length >= 2 ? uniq[0] : '', to = uniq.length >= 2 ? uniq[uniq.length - 1] : '';
    return [{ vessel: vs ? vs.v : '', imo: (/IMO\s*(?:No\.?|№)?\s*[:.]?\s*(\d{7})/i.exec(t) || [])[1] || '', gt: '', kw: '', flag: findIn(FLAGS, t), rank: findIn(RANK_RE, t), vtype: findIn(VT_RE, t), from, to, guess: true }];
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
        rank: findIn(RANK_RE, row), vtype: findIn(VT_RE, row), from: a.v, to: b.v });
      prevEnd = end; k++;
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
    [/officer\s+in\s+charge\s+of\s+a\s+navigational|вахтенн[а-яё]*\s+помо[а-яё]*\s+капитан/i, 'Диплом вахтенного помощника капитана', 'Certificate of Competency: Officer in charge of a navigational watch'],
    [/chief\s+mate|старш[а-яё]*\s+помощник/i, 'Диплом старшего помощника капитана', 'Certificate of Competency: Chief Mate'],
    [/\bmaster\b|капитан\s*\//i, 'Диплом капитана', 'Certificate of Competency: Master'],
    [/officer\s+in\s+charge\s+of\s+an\s+engineering|вахтенн[а-яё]*\s+механик/i, 'Диплом вахтенного механика', 'Certificate of Competency: Officer in charge of an engineering watch'],
    [/second\s+engineer|втор[а-яё]*\s+механик/i, 'Диплом второго механика', 'Certificate of Competency: Second Engineer Officer'],
    [/chief\s+engineer|старш[а-яё]*\s+механик/i, 'Диплом старшего механика', 'Certificate of Competency: Chief Engineer Officer'],
    [/electro[\s-]*technical\s+officer|электромеханик/i, 'Диплом электромеханика', 'Certificate of Competency: Electro-technical Officer'],
  ];
  function norm(text) { return String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' '); }
  function parse(text) {
    const t = norm(text);
    const type = classify(t);
    const dates = findDates(t), used = new Set();
    const birth = near(t, L_BIRTH, dates, used); if (birth) used.add(birth);
    let until = near(t, L_EXP, dates, used); if (until) used.add(until);
    let issued = near(t, L_ISS, dates, used); if (issued) used.add(issued);
    const free = dates.filter((d) => !used.has(d)).map((d) => d.v).sort();
    if (!until && free.length >= 2) { const last = free[free.length - 1]; if (!issued || last > issued.v) until = { v: last }; }
    if (!issued && free.length) { const first = free.find((v) => !until || v < until.v); if (first) issued = { v: first }; }
    if (issued && until && issued.v > until.v) { const x = issued; issued = until; until = x; }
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
    const res = { type, titleRu: tl.ru, titleEn: tl.en, number: findNumber(t), issued: issued ? issued.v : '', until: until ? until.v : '', untilCalc: !!(until && until.calc), unlimited: /бессрочн|unlimited|без\s+ограничения\s+срока|no\s+expiry|life\s+of\s+(?:the\s+)?person|for\s+life|пожизненн/i.test(t), contracts: [] };
    const z = mrz(t);
    if (z) {
      if (res.type === 'other') { const up = t.toUpperCase().replace(/\s+/g, ''); if (/I[S5][<«]?RUS/.test(up)) res.type = 'seaman_id'; else if (/P[<«][A-Z]{3}/.test(up)) res.type = 'passport'; else if (/^\d{7}$/.test(z.number)) res.type = 'seaman_id'; else if (/^\d{9}$/.test(z.number)) res.type = 'passport'; }
      res.until = z.until; res.untilCalc = false;
      if (z.number) res.number = res.type === 'passport' && /^\d{9}$/.test(z.number) ? z.number.slice(0, 2) + ' ' + z.number.slice(2) : z.number;
    }
    if (res.issued && res.until && !res.untilCalc) res.until = fixYear(res.issued, res.until);
    if (res.type === 'passport' || res.type === 'seaman_id') { res.titleRu = ''; res.titleEn = ''; } // название берётся из типа документа
    if (type === 'coc') {
      const cap = /capacity|должност/i.exec(t), tail = cap ? t.slice(cap.index) : t;
      const c = COC_CAP.find(([re]) => re.test(tail));
      if (c) { res.titleRu = c[1]; res.titleEn = c[2]; }
    }
    if (type === 'seatime') res.contracts = seaService(t);
    if (res.unlimited && !until) res.until = '';
    return res;
  }

  window.CrewScan = { read, parse, findDates, seaService: (x) => seaService(norm(x)), seaGuess: (x) => seaGuess(norm(x)), warm: () => ocrWorker().then(() => true).catch(() => false) };
})();
