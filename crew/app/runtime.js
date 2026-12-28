/* Мини-движок для экрана приложения: шаблон с {{дырками}}, <sc-if>, <sc-for> и класс с
 * state/setState/renderVals() — тот же формат, что у прототипа. Без зависимостей и без сети.
 * Рендер: шаблон -> дерево описаний -> аккуратное обновление живого DOM (фокус и прокрутка сохраняются). */
(function () {
  'use strict';
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; this.__q = []; this.__pending = false; }
    setState(patch, cb) {
      const p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
      if (p) this.state = Object.assign({}, this.state, p);
      if (cb) this.__q.push(cb);
      if (!this.__pending) { this.__pending = true; Promise.resolve().then(() => this.__flush()); }
    }
    forceUpdate(cb) { this.setState(null, cb); }
    __flush() {
      this.__pending = false;
      if (this.__render) this.__render();
      const q = this.__q; this.__q = [];
      q.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    }
  }
  window.DCLogic = DCLogic;

  let UID = 0;
  const HOLE = /\{\{([^}]*)\}\}/g;
  function look(scope, expr) {
    expr = expr.trim();
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return +expr;
    const parts = expr.split('.');
    let v = scope[parts[0]];
    for (let i = 1; i < parts.length && v != null; i++) v = v[parts[i]];
    return v;
  }
  const str = (v) => (v == null || v === false ? '' : v === true ? 'true' : String(v));
  // Язык интерфейса (i18n.js): в английском режиме текст шаблона и подставленные значения переводятся по словарю
  const I = () => window.CrewI18n && window.CrewI18n.lang === 'en' ? window.CrewI18n : null;
  const trv = (v) => { const i = I(); return i && typeof v === 'string' ? i.tr(v) : v; };
  const trt = (t) => { const i = I(); return i ? i.tr(t) : t; };
  const TR_ATTR = { placeholder: 1, 'aria-label': 1, title: 1, alt: 1 };
  function interp(text, scope) {
    const m = /^\{\{([^}]*)\}\}$/.exec(text.trim());
    if (m && text.trim() === text) return look(scope, m[1]);
    return text.replace(HOLE, (_, e) => str(look(scope, e)));
  }
  const EV = { onclick: 'click', onchange: 'change', oninput: 'input', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave',
    ontouchstart: 'touchstart', ontouchmove: 'touchmove', ontouchend: 'touchend', onwheel: 'wheel', onkeydown: 'keydown', onsubmit: 'submit', onblur: 'blur', onfocus: 'focus' };

  // Шаблон -> массив описаний узлов
  function build(nodes, scope, out) {
    for (const n of nodes) {
      if (n.nodeType === 3) { const t = trt(n.nodeValue); out.push({ text: t.indexOf('{{') < 0 ? t : t.replace(HOLE, (_, e) => str(trv(look(scope, e)))) }); continue; }
      if (n.nodeType !== 1) continue;
      // <select> в шаблоне пишется как <sc-select>: старые WebView и Safari выкидывают <sc-for> из настоящего <select> при разборе
      const tag = /^sc-(select|table|thead|tbody|tr|th|td)$/.test(n.localName) ? n.localName.slice(3) : n.localName;
      if (tag === 'sc-if') { if (look(scope, (n.getAttribute('value') || '').replace(/[{}]/g, ''))) build(n.childNodes, scope, out); continue; }
      if (tag === 'sc-for') {
        const list = look(scope, (n.getAttribute('list') || '').replace(/[{}]/g, '')) || [];
        const as = n.getAttribute('as') || 'item';
        const uid = n.__uid || (n.__uid = 'f' + (++UID));
        for (let i = 0; i < list.length; i++) {
          const s = Object.create(scope); s[as] = list[i]; s[as + 'Index'] = i;
          const part = build(n.childNodes, s, []);
          // ключ по номеру элемента списка: узлы не «переезжают» к соседу, когда внутри появляется/исчезает sc-if
          part.forEach((v, j) => { if (v.text == null || v.text.trim()) { v.key = uid + ':' + i + ':' + j; out.push(v); } });
        }
        continue;
      }
      const v = { tag, ns: n.namespaceURI, attrs: {}, ev: {}, kids: [] };
      for (const a of n.attributes) {
        const name = a.name;
        if (name.startsWith('hint-')) continue;
        if (EV[name]) { const f = a.value.indexOf('{{') >= 0 ? interp(a.value, scope) : null; if (typeof f === 'function') v.ev[EV[name]] = f; continue; }
        let val = a.value.indexOf('{{') >= 0 ? interp(a.value, scope) : a.value;
        if (TR_ATTR[name] && typeof val === 'string') val = trt(val);
        if (val === false || val == null) continue;
        v.attrs[name] = val === true ? '' : String(val);
      }
      // onChange у текстовых полей, как в React, срабатывает на каждый ввод
      if (v.ev.change && (tag === 'textarea' || (tag === 'input' && !/^(file|checkbox|radio)$/.test(v.attrs.type || '')))) { v.ev.input = v.ev.change; delete v.ev.change; }
      if (tag !== 'textarea') build(n.childNodes, scope, v.kids);
      out.push(v);
    }
    return out;
  }

  function handlerFor(type) { return function (e) { const f = this.__ev && this.__ev[type]; if (f) f(e); }; }
  const HANDLERS = {};
  function create(v) {
    if (v.text != null) { const t = document.createTextNode(v.text); t.__key = v.key; return t; }
    const el = v.ns && v.ns !== 'http://www.w3.org/1999/xhtml' ? document.createElementNS(v.ns, v.tag) : document.createElement(v.tag);
    el.__key = v.key;
    patch(el, v);
    // Android WebView: значение, присвоенное select до вставки в документ, иногда теряется — повторить после вставки
    if (v.tag === 'select' && 'value' in v.attrs) Promise.resolve().then(() => { if (el.__attrs && el.value !== el.__attrs.value) el.value = el.__attrs.value; });
    return el;
  }
  function patch(el, v) {
    const old = el.__attrs || {};
    for (const k in v.attrs) if (old[k] !== v.attrs[k]) { if (k === 'value' && (v.tag === 'input' || v.tag === 'textarea')) continue; el.setAttribute(k, v.attrs[k]); }
    for (const k in old) if (!(k in v.attrs)) el.removeAttribute(k);
    el.__attrs = v.attrs;
    if ((v.tag === 'input' || v.tag === 'textarea') && el.type !== 'file' && el.type !== 'checkbox') { const want = 'value' in v.attrs ? v.attrs.value : ''; if (el.value !== want && ('value' in v.attrs || 'value' in old)) el.value = want; }
    if (!el.__ev) el.__ev = {};
    for (const t in v.ev) {
      if (!el.__on || !el.__on[t]) { el.__on = el.__on || {}; el.__on[t] = true; el.addEventListener(t, HANDLERS[t] || (HANDLERS[t] = handlerFor(t)), { passive: !/^(wheel|touchmove|submit)$/.test(t) ? true : false }); }
    }
    el.__ev = v.ev;
    if (v.tag !== 'textarea') morph(el, v.kids);
    if (v.tag === 'select' && 'value' in v.attrs && el.value !== v.attrs.value) el.value = v.attrs.value;
  }
  function same(node, v) {
    if (v.text != null) return node.nodeType === 3;
    return node.nodeType === 1 && node.localName === v.tag && (node.namespaceURI || '') === (v.ns || '') && (v.tag !== 'input' || (node.__attrs && node.__attrs.type) === v.attrs.type);
  }
  function update(cur, v) { if (v.text != null) { if (cur.nodeValue !== v.text) cur.nodeValue = v.text; } else patch(cur, v); }
  function morph(parent, vs) {
    let i = 0;
    for (; i < vs.length; i++) {
      const v = vs[i];
      let cur = parent.childNodes[i] || null;
      if (v.key) {
        if (!cur || cur.__key !== v.key) {
          let found = null;
          for (let k = i + 1; k < parent.childNodes.length; k++) if (parent.childNodes[k].__key === v.key) { found = parent.childNodes[k]; break; }
          if (!found) { parent.insertBefore(create(v), cur); continue; }
          parent.insertBefore(found, cur); cur = found;
        }
        if (same(cur, v)) update(cur, v); else parent.replaceChild(create(v), cur);
      } else if (cur && !cur.__key) {
        if (same(cur, v)) update(cur, v); else parent.replaceChild(create(v), cur);
      } else {
        parent.insertBefore(create(v), cur);
      }
    }
    while (parent.childNodes.length > i) parent.removeChild(parent.lastChild);
  }

  window.DCMount = function (Component, root, tpl, props) {
    const inst = new Component(props);
    const nodes = tpl.content.childNodes;
    inst.__render = () => {
      let vals;
      try { vals = inst.renderVals(); } catch (e) { console.error(e); return; }
      morph(root, build(nodes, vals, []));
    };
    inst.__render();
    if (inst.componentDidMount) { try { inst.componentDidMount(); } catch (e) { console.error(e); } }
    window.__app = inst;
    return inst;
  };
})();
