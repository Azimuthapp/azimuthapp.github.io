/* Связь страницы с Android-оболочкой (window.AzimuthNative): копия сохранения в файле приложения,
 * сохранение файлов в «Загрузки», печать в PDF, ANDROID_ID для кода устройства, напоминания.
 * В браузере (iPhone, компьютер) ничего не делает. */
(function () {
  'use strict';
  const N = window.AzimuthNative;
  const KEY = 'crew-save-v1';
  if (N && N.storeLoad) {
    try {
      const snap = N.storeLoad();
      if (snap) {
        const o = JSON.parse(snap), cur = localStorage.getItem(KEY);
        const ts = (s) => { try { return JSON.parse(s).__ts || 0; } catch (e) { return 0; } };
        if (o[KEY] && (!cur || ts(o[KEY]) > ts(cur))) localStorage.setItem(KEY, o[KEY]);
      }
    } catch (e) {}
    const setItem = Storage.prototype.setItem;
    let t = 0;
    const flush = () => { t = 0; try { const o = {}; o[KEY] = localStorage.getItem(KEY); N.storeSave(JSON.stringify(o)); } catch (e) {} };
    Storage.prototype.setItem = function (k, v) {
      if (k === KEY) { try { const o = JSON.parse(v); o.__ts = Date.now(); v = JSON.stringify(o); } catch (e) {} }
      setItem.call(this, k, v);
      if (k === KEY && !t) t = setTimeout(flush, 600);
    };
    window.AzimuthStoreFlush = () => { if (t) clearTimeout(t); flush(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) window.AzimuthStoreFlush(); });
  }
  if (N && N.saveFile) {
    // <a download href="blob:…">.click() WebView не скачивает — отдаём файл оболочке
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download && /^blob:|^data:/.test(this.href)) {
        const name = this.download;
        fetch(this.href).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res([b.type, String(fr.result).split(',')[1]]); fr.readAsDataURL(b); }))
          .then(([type, b64]) => N.saveFile(name, type || 'application/octet-stream', b64));
        return;
      }
      return click.call(this);
    };
  }
  window.AzimuthDeviceId = () => { try { return N && N.deviceId ? N.deviceId() : ''; } catch (e) { return ''; } };
})();

// Кнопка «Назад» Android: закрыть окно, вернуться на главную; false — выйти из приложения
window.AppBack = function () {
  const a = window.__app; if (!a) return false;
  const st = a.state;
  if (st.viewer) { a.setState({ viewer: '' }); return true; }
  if (st.lock) { a.setState({ lock: '' }); return true; }
  if (st.edDoc) { a.setState({ edDoc: null, del: '', note: '' }); return true; }
  if (st.edCon) { a.setState({ edCon: null, del: '', note: '' }); return true; }
  if (st.tab && st.tab !== 'home') { a.setState({ tab: 'home', note: '' }); return true; }
  return false;
};

// Напоминания (только в Android-приложении): сроки документов и конец контракта.
// Список пересчитывается при изменении данных и целиком передаётся оболочке (AlarmManager).
(function () {
  const DAY = 86400000;
  const at = (ymd, h) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(ymd || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], h, 0, 0).getTime() : NaN; };
  const ru = (ms) => { const d = new Date(ms); return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear(); };
  const days = (n) => { const a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дня' : 'дней'); };
  function compute(st, nowMs) {
    const out = [], now = nowMs || Date.now(), r = st.remind || [];
    const add = (id, t, title, text) => { if (t > now + 60000) out.push({ id, at: t, title, text }); };
    if (r[0] !== false) {
      (st.docs || []).forEach((d, i) => {
        const end = at(d.until, 10); if (isNaN(end)) return;
        const name = d.title || d.label || 'документ';
        [[90, 'через 3 месяца'], [30, 'через 30 дней'], [7, 'через неделю'], [0, 'сегодня']].forEach(([n, w], j) => {
          add(1000 + i * 4 + j, end - n * DAY, 'Срок документа: ' + name,
            n ? 'Истекает ' + w + ', ' + ru(end) + '. Начни продление заранее, чтобы не сорвать контракт.' : 'Срок истекает сегодня. Проверь продление.');
        });
      });
    }
    if (r[1] !== false) {
      const today = new Date(now); today.setHours(0, 0, 0, 0);
      (st.contracts || []).forEach((c, i) => {
        const s = at(c.from, 9), e = at(c.to, 9);
        if (isNaN(s) || isNaN(e) || e < today.getTime()) return;
        const v = c.vessel || 'судно';
        [30, 7, 1].forEach((n, j) => add(500 + i * 4 + j, e - n * DAY, 'До конца контракта ' + days(n), (n === 1 ? 'Завтра списание с ' + v + '. ' : '') + 'Проверь документы и обнови резюме для следующего контракта.'));
        add(503 + i * 4, e, 'Сегодня списание', 'Не забудь внести контракт в стаж и сохранить справку о плавании.');
      });
    }
    return out;
  }
  window.CrewRemindersPreview = (nowMs) => compute((window.__app && window.__app.state) || {}, nowMs);
  const N = window.AzimuthNative;
  if (!N || !N.setReminders) return;
  let last = '';
  setInterval(() => {
    const a = window.__app; if (!a || !a.state) return;
    const st = a.state, sig = JSON.stringify([st.remind, (st.docs || []).map((d) => [d.title, d.until]), (st.contracts || []).map((c) => [c.vessel, c.from, c.to]), new Date().toDateString()]);
    if (sig === last) return;
    last = sig;
    try { N.setReminders(JSON.stringify(compute(st))); } catch (e) {}
  }, 4000);
})();
