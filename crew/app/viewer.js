// Просмотр фото документа: увеличение колесом, щипком и двойным нажатием, перетаскивание увеличенного снимка.
// Работает поверх разметки .viewer .vimg; состояние сбрасывается при смене картинки.
(function () {
  let img = null, s = 1, x = 0, y = 0, src = '';
  const pts = new Map(); let pinch = null, drag = null, lastTap = 0;
  const apply = () => { if (!img) return; img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')'; img.classList.toggle('zoomed', s > 1.01); };
  const reset = () => { s = 1; x = 0; y = 0; apply(); };
  // увеличение вокруг точки (cx, cy) в координатах экрана
  function zoomAt(ns, cx, cy) {
    ns = Math.max(1, Math.min(6, ns));
    const r = img.getBoundingClientRect(), bx = r.left - x, by = r.top - y; // положение без сдвига
    const px = (cx - bx - x) / s, py = (cy - by - y) / s;
    x = cx - bx - px * ns; y = cy - by - py * ns; s = ns;
    if (s === 1) { x = 0; y = 0; }
    apply();
  }
  function bind(el) {
    img = el; src = el.getAttribute('src'); reset();
    const stage = el.parentElement;
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY); }, { passive: false });
    stage.addEventListener('dblclick', (e) => { zoomAt(s > 1.01 ? 1 : 2.5, e.clientX, e.clientY); });
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s }; drag = null; }
      else if (pts.size === 1) {
        drag = { x0: e.clientX - x, y0: e.clientY - y };
        if (e.pointerType === 'touch') { const t = Date.now(); if (t - lastTap < 300) { zoomAt(s > 1.01 ? 1 : 2.5, e.clientX, e.clientY); drag = null; } lastTap = t; }
      }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; zoomAt(pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
      else if (drag && s > 1.01) { x = e.clientX - drag.x0; y = e.clientY - drag.y0; apply(); }
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  }
  new MutationObserver(() => {
    const el = document.querySelector('.viewer .vimg');
    if (!el) { img = null; return; }
    if (el !== img) bind(el); else if (el.getAttribute('src') !== src) { src = el.getAttribute('src'); reset(); }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  document.addEventListener('keydown', (e) => {
    if (!img) return;
    if (e.key === 'Escape') { const b = document.querySelector('.viewer .vbar .vbtn:last-child'); if (b) b.click(); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const bs = document.querySelectorAll('.viewer .vbar .vbtn'); if (bs.length === 3) bs[e.key === 'ArrowLeft' ? 0 : 1].click(); }
  });
})();
