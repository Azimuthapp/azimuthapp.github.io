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
    const k = Math.min(1, 2200 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  function grayscale(c) {
    const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), a = d.data;
    let lo = 255, hi = 0; const hist = new Uint32Array(256);
    for (let i = 0; i < a.length; i += 4) { const y = (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) | 0; a[i] = y; hist[y]++; }
    const n = a.length / 4; let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.01) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.01) { hi = v; break; } }
    const sc = hi > lo ? 255 / (hi - lo) : 1;
    for (let i = 0; i < a.length; i += 4) { const y = Math.max(0, Math.min(255, (a[i] - lo) * sc)); a[i] = a[i + 1] = a[i + 2] = y; }
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').putImageData(d, 0, 0);
    return o;
  }
  async function ocrCanvas(c) {
    const w = await ocrWorker();
    const r = await w.recognize(grayscale(c));
    return (r && r.data && r.data.text) || '';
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
        text = '';
        for (let i = 0; i < canv.length; i++) { if (onProgress) onProgress('ocr', i / canv.length); text += (await ocrCanvas(canv[i])) + '\n'; }
      }
      return { text, pages, ocr: false };
    }
    const img = await loadImage(file);
    const c = prepCanvas(img, img.naturalWidth, img.naturalHeight);
    const text = await ocrCanvas(c);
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
    const en2 = new RegExp('\\b' + EN_M + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', 'gi'); while ((m = en2.exec(t))) push(m.index, m[0].length, mk(m[2], monthNum(m[1]), m[3]));
    return out.sort((a, b) => a.i - b.i);
  }
  const L_EXP = /(valid\s*(?:until|till|to|thru|through)|date\s*of\s*expiry|expiry\s*date|date\s*of\s*expiration|expiration\s*date|expires?(?:\s*on)?|действител[а-яёa-z]*\s*до|срок\s*действия(?:\s*до)?|годе[нн][а-яёa-z]*\s*до|дата\s*окончания(?:\s*срока)?(?:\s*действия)?|дата\s*истечения(?:\s*срока)?(?:\s*действия)?|действует\s*до)/gi;
  const L_ISS = /(date\s*of\s*issue|issue\s*date|issued\s*(?:on|date)?|date\s*issued|дата\s*выдачи|выдан[оа]?|дата\s*оформления)/gi;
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

  const TYPES = [
    ['seatime', 12, [/справк[а-яёa-z]*\s+о\s+плавании/i, /справк[а-яёa-z]*\s+о\s+стаже/i, /sea[\s-]*service/i, /certificate\s+of\s+service/i, /testimonial/i, /стаж[а-яёa-z]*\s+плавани/i, /sign[\s-]*on/i, /sign[\s-]*off/i, /дата\s+списания/i, /дата\s+посадки/i]],
    ['seaman_id', 10, [/удостоверени[а-яёa-z]*\s+личности\s+моряка/i, /seafarer'?s?\s+identity/i, /identity\s+document/i]],
    ['seaman_book', 10, [/мореходн[а-яёa-z]*\s+книжк/i, /seam[ae]n'?s?\s+(?:record\s+)?book/i, /discharge\s+book/i, /continuous\s+discharge/i]],
    ['passport', 6, [/заграничн[а-яёa-z]*\s+паспорт/i, /\bpassport\b/i, /паспорт/i, /P<RUS/]],
    ['coc', 7, [/certificate\s+of\s+competen/i, /диплом/i, /рабочий\s+диплом/i, /officer\s+in\s+charge/i, /chief\s+(?:mate|officer|engineer)/i, /regulation\s+I{1,3}\/\d/i, /правил[а-яёa-z]*\s+I{1,3}\/\d/i]],
    ['endorsement', 9, [/endorsement/i, /подтверждени[а-яёa-z]*\s+(?:диплома|выдачи|о\s+признании)/i, /признани/i]],
    ['bst', 8, [/basic\s+(?:safety\s+)?training/i, /начальн[а-яёa-z]*\s+подготовк/i, /personal\s+survival/i, /A-?VI\/1(?![\d-])/i]],
    ['pscrb', 8, [/survival\s+craft/i, /rescue\s+boats?/i, /спасательн[а-яёa-z]*\s+шлюп/i, /спасательн[а-яёa-z]*\s+средств/i, /A-?VI\/2/i]],
    ['aff', 8, [/advanced\s+fire/i, /fire\s*fighting/i, /борьб[а-яёa-z]*\s+с\s+пожар/i, /A-?VI\/3/i]],
    ['mfa', 8, [/medical\s+first\s+aid/i, /первой\s+медицинской\s+помощи/i, /A-?VI\/4-1/i]],
    ['mcare', 8, [/medical\s+care/i, /медицинск[а-яёa-z]*\s+уход/i, /A-?VI\/4-2/i]],
    ['security', 8, [/security\s+(?:awareness|officer|duties)/i, /designated\s+security/i, /охран[а-яёa-z]*\s+суд/i, /ship\s+security/i, /A-?VI\/6/i, /A-?VI\/5/i]],
    ['gmdss', 8, [/gmdss/i, /гмссб/i, /general\s+operator/i, /restricted\s+operator/i, /радиооператор/i]],
    ['ecdis', 9, [/ecdis/i, /экнис/i, /electronic\s+chart\s+display/i]],
    ['brm', 8, [/bridge\s+resource/i, /engine[\s-]*room\s+resource/i, /управлени[а-яёa-z]*\s+ресурсами/i, /\bBRM\b/, /\bERM\b/]],
    ['tanker', 8, [/tanker/i, /танкер/i, /oil\s+and\s+chemical/i, /liquefied\s+gas/i, /сжиженн/i, /нефтеналивн/i, /A-?V\/1/i]],
    ['hv', 9, [/high\s+voltage/i, /высоковольт/i, /высокого\s+напряжения/i]],
    ['medical', 8, [/medical\s+(?:certificate|fitness|examination)/i, /медицинск[а-яёa-z]*\s+(?:свидетельств|заключени|осмотр)/i, /fit\s+for\s+(?:duty|sea)/i, /годен\s+к\s+работе/i, /медкомисси/i]],
    ['yellow', 9, [/yellow\s+fever/i, /жёлт[а-яёa-z]*\s+лихорадк|желт[а-яёa-z]*\s+лихорадк/i, /vaccination/i, /вакцинаци|прививк/i]],
    ['visa', 7, [/\bvisa\b/i, /\bвиза\b/i, /schengen/i, /шенген/i]]
  ];
  function classify(t) {
    let best = 'other', bestScore = 0;
    TYPES.forEach(([k, w, res]) => {
      let s = 0; res.forEach((re) => { if (re.test(t)) s += w; });
      if (k === 'passport' && /моряка|seafarer|seaman/i.test(t)) s -= 6;
      if (k === 'mfa' && /medical\s+care|медицинск[а-яёa-z]*\s+уход/i.test(t)) s -= 4;
      if (k === 'coc' && /endorsement|подтверждени/i.test(t)) s -= 3;
      if (s > bestScore) { bestScore = s; best = k; }
    });
    return best;
  }
  const cleanLine = (s) => s.replace(/[|_~=*<>«»"“”]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.,:;\-–—]+|[\s.,:;\-–—]+$/g, '');
  // Строка с названием: содержит ключ типа; ищем отдельно русскую и английскую
  function titleLines(t, type) {
    const lines = t.split(/\n+/).map(cleanLine).filter((l) => l.length >= 4 && l.length <= 140);
    const def = TYPES.find((x) => x[0] === type);
    const res = def ? def[2] : [/certificate|свидетельств|сертификат|диплом/i];
    const score = (l) => (/certificate|свидетельств|сертификат|диплом|удостоверени|книжк|паспорт|passport|book|document/i.test(l) ? 3 : 0) + (res.filter((re) => re.test(l)).length * 2)
      - (/в\s+соответствии|in\s+accordance|настоящим|this\s+is\s+to|прош[её]л|has\s+completed|:\s*(?:да|yes|нет|no)\b/i.test(l) ? 6 : 0) - l.length / 50;
    const hit = lines.filter((l) => res.some((re) => re.test(l))).sort((a, b) => score(b) - score(a));
    const ru = hit.find((l) => /[а-яё]{3}/i.test(l) && !/[a-z]{4}/i.test(l)) || '';
    const en = hit.find((l) => /[a-z]{3}/i.test(l) && !/[а-яё]{3}/i.test(l)) || '';
    const both = hit.find((l) => /[а-яё]{3}/i.test(l) && /[a-z]{3}/i.test(l)) || '';
    const lat = (x) => (/[a-z]{3}/i.test(x) && !/[а-яё]{4}/i.test(x) ? x.replace(/[АВЕКМНОРСТУХаеорсух]/g, (c) => 'ABEKMHOPCTYXaeopcyx'['АВЕКМНОРСТУХаеорсух'.indexOf(c)]) : x);
    return { ru: (ru || both).slice(0, 120), en: lat(en || both).slice(0, 120) };
  }
  function findNumber(t) {
    const re = /(?:№|N[oº°]\.?|No:|Number|Номер|Cert(?:ificate)?\.?\s*No\.?|Серия\s+и\s+номер|Series\s+and\s+number)\s*[:.]?\s*([A-ZА-Я0-9][A-ZА-Я0-9\-\/ ]{2,24}[A-ZА-Я0-9])/gi;
    let m;
    while ((m = re.exec(t))) {
      let v = m[1].replace(/\s{2,}.*$/, '').split(/\s*\/\s+|\s+\/\s*/)[0].trim();
      const tok = v.split(' '); while (tok.length > 1 && !/\d/.test(tok[tok.length - 1])) tok.pop(); v = tok.join(' ');
      v = v.replace(/\s+(?:от|from|dated|issued|выдан|date)\b.*$/i, '').trim();
      if (/\d/.test(v) && !/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(v)) return v.slice(0, 24);
    }
    const mrz = /\b([A-Z0-9]{2}\s?\d{6,8})\b/.exec(t);
    return mrz ? mrz[1] : '';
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
  function seaService(t) {
    const dates = findDates(t);
    const vessRe = /(?:т\/х|м\/т|м\/с|т\/к|т\/с|с\/с|судн[оае]|vessel|m\/v|m\/t|\bmv\b|\bmt\b|name\s+of\s+(?:the\s+)?(?:ship|vessel)|наименование\s+судна|название\s+судна)\s*[:.]?\s*[«"“']?([A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9 .\-]{1,30}?)(?:[»"”']|\s{2,}|,|\n|\s+(?:IMO|флаг|flag|в\s+должности|\())/gi;
    const vessels = []; let m;
    while ((m = vessRe.exec(t))) { const v = cleanLine(m[1]).toUpperCase(); if (v.length >= 2 && !/^(ТИП|TYPE|NAME|FLAG|ФЛАГ)$/.test(v)) vessels.push({ i: m.index, v }); }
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
      const imo = /IMO\s*(?:No\.?|№)?\s*[:.]?\s*(\d{7})/i.exec(row);
      const gt = /(?:GT|GRT|валовая\s+вместимость|ВВ)\s*[:.]?\s*(\d[\d ]{2,7}\d)/i.exec(row);
      const kw = /(?<!\d)(\d{1,3} \d{3}|\d{3,5})(?!\d)\s*\n?\s*(?:kW|кВт)/i.exec(row);
      out.push({ vessel: vs ? vs.v : '', imo: imo ? imo[1] : '', gt: gt ? gt[1].replace(/\s/g, '') : '', kw: kw ? kw[1].replace(/\s/g, '') : '', flag: findIn(FLAGS, row),
        rank: findIn(RANK_RE, row), vtype: findIn(VT_RE, row), from: a.v, to: b.v });
      prevEnd = end; k++;
    }
    return out;
  }
  function parse(text) {
    const t = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
    const type = classify(t);
    const dates = findDates(t), used = new Set();
    const birth = near(t, L_BIRTH, dates, used); if (birth) used.add(birth);
    let until = near(t, L_EXP, dates, used); if (until) used.add(until);
    let issued = near(t, L_ISS, dates, used); if (issued) used.add(issued);
    const free = dates.filter((d) => !used.has(d)).map((d) => d.v).sort();
    if (!until && free.length >= 2) { const last = free[free.length - 1]; if (!issued || last > issued.v) until = { v: last }; }
    if (!issued && free.length) { const first = free.find((v) => !until || v < until.v); if (first) issued = { v: first }; }
    if (issued && until && issued.v > until.v) { const x = issued; issued = until; until = x; }
    const tl = titleLines(t, type);
    const res = { type, titleRu: tl.ru, titleEn: tl.en, number: findNumber(t), issued: issued ? issued.v : '', until: until ? until.v : '', unlimited: /бессрочн|unlimited|без\s+ограничения\s+срока|no\s+expiry/i.test(t), contracts: [] };
    if (type === 'seatime') res.contracts = seaService(t);
    if (res.unlimited && !until) res.until = '';
    return res;
  }

  window.CrewScan = { read, parse, findDates, warm: () => ocrWorker().then(() => true).catch(() => false) };
})();
