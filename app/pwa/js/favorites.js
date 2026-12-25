/* Раздел «Избранное» в боковом меню (2.1).
 *
 * Список — тот же shiphelper-favorites, что у звёздочки в карточке расчёта и у поиска
 * (window.ShipHelperSearch). Здесь: карточки избранных расчётов (нажатие открывает расчёт),
 * порядок стрелками ↑ ↓ (тот же порядок на главной в «Мои инструменты»), удаление ✕.
 * На кнопке меню — число избранных. Пустой раздел объясняет, как добавить расчёт.
 */
(function () {
  const lang = () => document.documentElement.lang || "ru";
  const T = (k, p) => window.ShipHelperI18n.t(k, lang(), p);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (id) => document.getElementById(id);
  const S = () => window.ShipHelperSearch;

  const ICON_UP = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg>';
  const ICON_DOWN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
  const ICON_GO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  function renderBadge() {
    const b = $("fav-nav-count");
    if (!b || !S()) return;
    const n = S().favorites().length;
    b.textContent = n ? String(n) : "";
    b.hidden = !n;
  }

  function groupIcon(g) {
    const icon = document.querySelector(`.sidebar-nav button[data-group="${g}"] .nav-icon`);
    return icon ? icon.innerHTML : "";
  }

  function render() {
    renderBadge();
    const wrap = $("fav-list");
    if (!wrap || !S()) return;
    const favs = S().favorites();
    const empty = $("fav-empty");
    if (empty) empty.hidden = favs.length > 0;
    const count = $("fav-count");
    if (count) count.textContent = favs.length ? T("fav.count", { n: favs.length }) : "";
    wrap.innerHTML = favs.map((id, i) => {
      const g = S().calcGroup(id);
      return `<div class="fav-item" data-fav-id="${esc(id)}">
        <button type="button" class="fav-open" data-fav-open="${esc(id)}">
          <span class="fav-icon">${groupIcon(g)}</span>
          <span class="fav-text">
            <span class="fav-group">${esc(T(`app.groups.${g}`))}</span>
            <span class="fav-title">${esc(S().calcTitle(id))}</span>
          </span>
          <span class="fav-go">${ICON_GO}</span>
        </button>
        <div class="fav-actions">
          <button type="button" class="fav-act" data-fav-move="-1" title="${esc(T("fav.up"))}" aria-label="${esc(T("fav.up"))}"${i === 0 ? " disabled" : ""}>${ICON_UP}</button>
          <button type="button" class="fav-act" data-fav-move="1" title="${esc(T("fav.down"))}" aria-label="${esc(T("fav.down"))}"${i === favs.length - 1 ? " disabled" : ""}>${ICON_DOWN}</button>
          <button type="button" class="fav-act fav-remove" data-fav-remove title="${esc(T("search.fav_remove"))}" aria-label="${esc(T("search.fav_remove"))}">${ICON_X}</button>
        </div>
      </div>`;
    }).join("");
  }

  document.addEventListener("click", (e) => {
    const page = e.target.closest('.group-content[data-group="favorites"]');
    if (!page || !S()) return;
    const open = e.target.closest("[data-fav-open]");
    if (open) { const id = open.dataset.favOpen; const g = S().calcGroup(id); if (g && window.ShipHelperHome) window.ShipHelperHome.openCalc(g, id); return; }
    if (e.target.closest("[data-fav-search]")) { S().open(); return; }
    const item = e.target.closest(".fav-item");
    if (!item) return;
    const id = item.dataset.favId;
    if (e.target.closest("[data-fav-remove]")) { S().toggleFav(id); return; }
    const mv = e.target.closest("[data-fav-move]");
    if (mv) {
      const list = S().favorites();
      const i = list.indexOf(id), j = i + Number(mv.dataset.favMove);
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      S().setFavorites(list);
      const moved = document.querySelector(`.fav-item[data-fav-id="${CSS.escape(id)}"] [data-fav-move="${mv.dataset.favMove}"]`);
      if (moved && !moved.disabled) moved.focus(); else { const o = document.querySelector(`.fav-item[data-fav-id="${CSS.escape(id)}"] .fav-open`); if (o) o.focus(); }
    }
  });

  document.addEventListener("shiphelper:favchange", render);
  document.addEventListener("shiphelper:langchange", render);
  document.addEventListener("shiphelper:ready", render);
  window.ShipHelperI18n.preloadI18n().then(render);
})();
