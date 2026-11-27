(() => {
  const form = document.getElementById("translate-form");
  if (!form) return;
  const word = document.getElementById("translate-word");
  const output = document.getElementById("translate-results");
  const direction = document.getElementById("translate-direction");
  const status = document.getElementById("translate-status");
  const lang = () => document.documentElement.lang || "ru";
  const T = (key, params) => window.ShipHelperI18n.t("translate." + key, lang(), params);
  const normalize = (value) => value.normalize("NFKC").toLowerCase().replaceAll("ё", "е")
    .replaceAll("\u0301", "").replace(/[’‘]/g, "'").trim().replace(/\s+/g, " ");
  const url = "./dictionary/";
  const cache = new Map();
  let request = 0, lastWord = "", lastPair = "", statusId = "", displayed = [];

  function file(path) {
    if (!cache.has(path)) {
      const pending = fetch(url + path).then((r) => {
        if (!r.ok) throw new Error("Dictionary file unavailable");
        return r.json();
      }).catch((err) => { cache.delete(path); throw err; });
      cache.set(path, pending);
      if (cache.size > 8) cache.delete(cache.keys().next().value);
    }
    return cache.get(path);
  }

  function setStatus(key) {
    statusId = key;
    status.textContent = key ? T(key) : "";
  }

  function append(tag, className, content, parent) {
    const el = document.createElement(tag);
    el.className = className;
    if (content) el.textContent = content;
    parent.append(el);
    return el;
  }

  async function copy(text, button) {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      else {
        const temporary = append("textarea", "translate-copy-buffer", "", form);
        temporary.value = text;
        temporary.select();
        const copied = document.execCommand("copy");
        temporary.remove();
        word.focus();
        if (!copied) throw new Error("Clipboard unavailable");
      }
      button.textContent = T("copied");
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents(button.closest("article").querySelector(".translate-value"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      setStatus("clipboard");
    }
  }

  function render() {
    output.replaceChildren();
    for (const entry of displayed) {
      const card = append("article", "translate-result", "", output);
      const header = append("div", "preview-row", "", card);
      const result = append("b", "translate-value", entry.value, header);
      result.lang = lastPair === "ru-en" ? "en" : "ru";
      const button = append("button", "btn-secondary translate-copy", T("copy"), header);
      button.type = "button";
      button.addEventListener("click", () => copy(entry.value, button));
      if (entry.kind) append("span", "translate-tag", T(entry.kind), card);
      if (entry.hint) append("p", "card-subtitle", entry.hint, card);
    }
    if (statusId) setStatus(statusId);
  }

  async function lookup() {
    const token = ++request;
    const value = normalize(word.value);
    const pair = direction.value;
    lastPair = pair;
    lastWord = value;
    displayed = [];
    output.replaceChildren();
    if (!value) { setStatus("empty"); return; }
    if (!(pair === "ru-en" ? /[а-я]/ : /[a-z]/).test(value[0])) {
      setStatus("wrong_language");
      return;
    }
    setStatus("loading");
    try {
      const [glossary, pack] = await Promise.all([
        file("maritime.json"), file(pair + "-" + (value.codePointAt(0) % 32) + ".json"),
      ]);
      if (token !== request) return;
      const forward = pair === "ru-en";
      const from = forward ? 0 : 1, to = forward ? 1 : 0;
      const curated = glossary.filter((row) => row[from].some((word) => normalize(word) === value));
      const fixed = curated.map((row) => ({ value: row[to].join(" / "), kind: row[2] }));
      const source = Object.hasOwn(pack, value) ? pack[value] : [];
      const known = new Set(curated.flatMap((row) => row[to].map(normalize)));
      const other = source.map(([translation, hint]) => ({
        value: translation.split(",").map((w) => w.trim()).filter((w) => w && !known.has(normalize(w))).join(", "), hint,
      })).filter((row) => row.value);
      displayed = fixed.concat(other).filter((row, i, items) =>
        items.findIndex((x) => normalize(x.value) === normalize(row.value)) === i).slice(0, 10);
      setStatus(displayed.length ? "" : "not_found");
      render();
    } catch (e) {
      if (token === request) setStatus("unavailable");
    }
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); lookup(); });
  function reset() {
    request++;
    lastWord = "";
    displayed = [];
    output.replaceChildren();
    setStatus("");
    word.lang = direction.value === "ru-en" ? "ru" : "en";
  }
  word.addEventListener("input", reset);
  direction.addEventListener("change", reset);
  document.getElementById("translate-swap").addEventListener("click", () => {
    direction.value = direction.value === "ru-en" ? "en-ru" : "ru-en";
    reset();
    word.focus();
    word.select();
  });
  document.addEventListener("shiphelper:langchange", () => {
    if (lastWord || statusId) render();
  });
})();
