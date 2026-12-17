"use strict";

const SHOPS = {
  aldi_lu: "ALDI", aldi_be: "ALDI", aldi_nord_de: "ALDI Nord", aldi_sued_de: "ALDI SÜD", auchan_lu: "Auchan", delhaize_be: "Delhaize", delhaize_lu: "Delhaize",
  lidl_de: "Lidl", lidl_fr: "Lidl", lidl_lu: "Lidl", norma_de: "NORMA", cactus_lu: "Cactus", dm_de: "dm",
};
const COUNTRIES = { LU: "🇱🇺 Luxemburg", DE: "🇩🇪 Deutschland", FR: "🇫🇷 Frankreich", BE: "🇧🇪 Belgien" };
const FLAG = { LU: "🇱🇺", DE: "🇩🇪", FR: "🇫🇷", BE: "🇧🇪" };
const PAGE = 60;
const STOP = new Set(("de du des la le les et au aux en a d l un une avec sans pour par sur und mit ohne fur für der die das von im in am zum zur ca env x " +
  "bio frais fraiche frische deutsche classic classique original extra fein premium nature natur doux mild pcs pc gr stuck piece").split(" "));
const $ = (id) => document.getElementById(id);
const eur = (n) => n == null ? "" : n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const norm = (s) => (s || "").toLowerCase().replace(/ß/g, "ss").replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const countryOf = (p) => p.country || p.shop.split("_").pop().toUpperCase();
const shopLabel = (s) => `${FLAG[s.split("_").pop().toUpperCase()] || ""} ${SHOPS[s] || s}`.trim();
const shopColor = (s) => `var(--${s.split("_")[0]}, var(--other))`;

// ---- Deutsch/Französisch-Wörterbuch ---------------------------------------
const GROUPS = (window.SYNONYME || "").trim().split("\n").map((l) => l.split(",").map((w) => norm(w.trim())).filter(Boolean)).filter((g) => g.length);
const TERMS = GROUPS.flatMap((g, i) => g.map((t) => ({ t, i }))).sort((a, b) => b.t.length - a.t.length);
const WORD_TO_GROUP = new Map(TERMS.map(({ t, i }) => [t, i]));
const PREFIX_TERMS = TERMS.filter(({ t }) => !/[ ']/.test(t) && t.length >= 5);

/** Begriffe eines Produkts: Wörterbuch-Gruppen (sprachunabhängig) + übrige Wörter. */
function concepts(text) {
  let t = " " + norm(text).replace(/[^a-z0-9' ]+/g, " ") + " ";
  const out = new Set();
  for (const { t: term, i } of TERMS) {
    if (/[ ']/.test(term) && (t.includes(" " + term + " ") || t.includes(" " + term + "s "))) {
      out.add("#" + i); t = t.replaceAll(" " + term, " ");
    }
  }
  for (const w of t.split(/[\s']+/)) {
    if (!w || STOP.has(w) || /\d/.test(w)) continue;
    let g = WORD_TO_GROUP.get(w);
    if (g == null && w.length > 4) g = WORD_TO_GROUP.get(w.replace(/(en|n|s|e)$/, ""));
    if (g == null) for (const { t: term, i } of PREFIX_TERMS) if (w.startsWith(term) || w.endsWith(term)) { g = i; break; }
    if (g != null) out.add("#" + g);
    else if (w.length >= 3) out.add(w.length > 4 ? w.replace(/(e?s|x)$/, "") : w); // Mehrzahl ignorieren
  }
  return out;
}

/** Tippfehler-Abstand (Levenshtein), bricht früh ab. */
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

let VOCAB = [], VOCAB_SET = new Set();
/** Ähnlich geschriebene Wörter aus den Produktnamen (z. B. spagetti -> spaghetti). */
function typoFixes(w) {
  if (w.length < 4 || /\d/.test(w)) return [];
  const max = w.length <= 5 ? 1 : 2;
  const found = VOCAB.filter((v) => v !== w && v[0] === w[0]).map((v) => [v, editDistance(w, v, max)]).filter(([, d]) => d <= max);
  const best = Math.min(...found.map(([, d]) => d));
  return found.filter(([, d]) => d === best).map(([v]) => v); // nur die ähnlichsten Wörter
}

/** Suchwort -> alle Schreibweisen in beiden Sprachen, inkl. Tippfehler-Korrektur. */
function variants(word) {
  const base = norm(word);
  const known = VOCAB_SET.has(base) || synonymsOf(base).length > 1 || VOCAB.some((v) => v.startsWith(base));
  const words = known ? [base] : [base, ...typoFixes(base)];
  const set = new Set();
  for (const w of words) set.add(w), synonymsOf(w).forEach((t) => set.add(t));
  return [...set];
}

function synonymsOf(word) {
  const w = word, set = new Set([w]);
  for (const g of GROUPS) if (g.some((t) => t === w || (w.length >= 4 && !t.includes(" ") && (t.startsWith(w) || w.startsWith(t))))) g.forEach((t) => set.add(t));
  return [...set];
}

// ---- Daten -----------------------------------------------------------------
let products = [], priceHistory = {}, activeShops = new Set(), shown = PAGE, current = [];
const index = new Map();

async function load(path, fallback) {
  try { const r = await fetch(path, { cache: "no-cache" }); return r.ok ? await r.json() : fallback; }
  catch { return fallback; }
}

async function init() {
  const [p, h, meta, flyers] = await Promise.all([
    load("data/products.json", []), load("data/history.json", {}),
    load("data/meta.json", {}), load("data/flyers.json", []),
  ]);
  products = [];
  [...p, ...loadOwn()].forEach(addProduct);
  VOCAB = [...new Set(products.flatMap((x) => x._s.split(/[^a-z0-9]+/)).filter((w) => w.length >= 4 && !/\d/.test(w)))];
  VOCAB_SET = new Set(VOCAB);
  priceHistory = h;

  renderShopBar();
  renderFlyers(flyers);
  renderMeta(meta);

  const params = new URLSearchParams(location.search);
  if (params.get("q")) $("q").value = params.get("q");
  ["q", "sort", "onlyPromo"].forEach((id) => $(id).addEventListener("input", () => { shown = PAGE; update(); }));
  $("shops").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const all = [...new Set(products.map((x) => x.shop))];
    if (b.dataset.all) all.forEach((s) => b.dataset.all === "on" ? activeShops.add(s) : activeShops.delete(s));
    else if (b.dataset.country) {
      const inC = all.filter((s) => countryOf({ shop: s }) === b.dataset.country);
      const allOn = inC.every((s) => activeShops.has(s));
      inC.forEach((s) => allOn ? activeShops.delete(s) : activeShops.add(s));
    } else if (b.dataset.shop) activeShops.has(b.dataset.shop) ? activeShops.delete(b.dataset.shop) : activeShops.add(b.dataset.shop);
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(all.filter((s) => !activeShops.has(s))));
    renderShopBar(); shown = PAGE; update(); renderList();
  });
  $("more").addEventListener("click", () => { shown += PAGE; render(); });
  $("results").addEventListener("click", toggleDetail);
  update();
  initList();
}

/** Trifft ein Suchwort? Kurze Wörter nur am Wortanfang (sonst findet „lait“ auch „Luxlait“). */
const hit = (p, v) => v.length >= 5 ? p._s.includes(v) : p._s.includes(" " + v);

const HIDDEN_KEY = "praisfuuss-ausgeblendet";

/** Leiste oben: alle Geschäfte nach Land, zum Ein- und Ausblenden (wird gespeichert). */
function renderShopBar() {
  const counts = {};
  products.forEach((x) => counts[x.shop] = (counts[x.shop] || 0) + 1);
  const all = Object.keys(counts);
  if (!activeShops.size && !renderShopBar.done) {
    let hidden = [];
    try { hidden = JSON.parse(localStorage.getItem(HIDDEN_KEY)) || []; } catch {}
    all.filter((s) => !hidden.includes(s)).forEach((s) => activeShops.add(s));
    renderShopBar.done = true;
  }
  $("shops").innerHTML = Object.keys(COUNTRIES).map((c) => {
    const shops = all.filter((s) => countryOf({ shop: s }) === c).sort();
    if (!shops.length) return "";
    return `<div class="shop-row"><button class="country" data-country="${c}" title="Alle Geschäfte in diesem Land ein/aus">${COUNTRIES[c]}</button>
      ${shops.map((s) => `<button class="chip" aria-pressed="${activeShops.has(s)}" data-shop="${esc(s)}"><span class="dot" style="background:${shopColor(s)}"></span>${esc(SHOPS[s] || s)} <small>${counts[s].toLocaleString("de-DE")}</small></button>`).join("")}</div>`;
  }).join("") + `<div class="shop-row"><button class="country" data-all="on">alle an</button><button class="country" data-all="off">alle aus</button></div>`;
}

function addProduct(x) {
  const i = products.length;
  const nameSet = concepts(x.name), nameC = [...nameSet];
  const country = countryOf(x);
  const prod = { ...x, _i: i, _c: nameSet, _country: country, // Marke zählt separat (Bonus)
    _h: country === "DE" ? nameC[nameC.length - 1] : nameC[0], // Hauptwort: deutsch hinten, französisch vorne
    _s: " " + norm([x.name, x.brand, x.sales_unit].join(" ")).replace(/[^a-z0-9%,.' ]+/g, " ") };
  products.push(prod);
  for (const c of prod._c) { if (!index.has(c)) index.set(c, []); index.get(c).push(i); }
  if (byId.m) byId.m.set(prod.id, prod);
  return prod;
}

const saving = (p) => p.old_price ? (p.old_price - p.price) / p.old_price : 0;

function update() {
  const words = $("q").value.trim().split(/\s+/).filter(Boolean).map(variants);
  const promo = $("onlyPromo").checked;
  current = products.filter((p) =>
    activeShops.has(p.shop) && words.every((vs) => vs.some((v) => hit(p, v))) &&
    (!promo || p.old_price || p.promo));
  const by = {
    unit: (a, b) => (a.unit_price ?? Infinity) - (b.unit_price ?? Infinity) || a.price - b.price,
    price: (a, b) => a.price - b.price,
    saving: (a, b) => saving(b) - saving(a),
    name: (a, b) => a.name.localeCompare(b.name, "de"),
  }[$("sort").value];
  current.sort(by);
  const u = new URL(location); words.length ? u.searchParams.set("q", $("q").value) : u.searchParams.delete("q");
  window.history.replaceState(null, "", u);
  renderSummary(words);
  render();
}

function renderSummary(words) {
  const el = $("summary");
  if (!words.length || !current.length) { el.hidden = true; return; }
  // günstigster Grundpreis je Land (häufigste Einheit der Treffer)
  const units = {};
  current.forEach((p) => p.base_unit && (units[p.base_unit] = (units[p.base_unit] || 0) + 1));
  const unit = Object.entries(units).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!unit) { el.hidden = true; return; }
  const best = {};
  for (const p of current) {
    if (p.base_unit !== unit || p.unit_price == null) continue;
    if (!best[p._country] || p.unit_price < best[p._country].unit_price) best[p._country] = p;
  }
  const top = Object.values(best).sort((a, b) => a.unit_price - b.unit_price)[0];
  const all = [...new Set(words.flat())];
  el.hidden = false;
  el.innerHTML = `<div class="sum-head">Günstigster Preis je Land, pro ${esc(unit)}</div><div class="sum-grid">` +
    Object.keys(COUNTRIES).map((c) => {
      const p = best[c];
      return p ? `<div class="best${p === top ? " top" : ""}" style="--c:${shopColor(p.shop)}"><small>${COUNTRIES[c]} · ${esc(SHOPS[p.shop] || p.shop)}</small>
        <b>${eur(p.unit_price)} / ${esc(unit)}</b><small>${esc(p.name)} ${esc(p.sales_unit || "")} · ${eur(p.price)}</small></div>`
        : `<div class="best none"><small>${COUNTRIES[c]}</small><b>–</b><small>kein Treffer</small></div>`;
    }).join("") + `</div>` +
    (all.length > words.length ? `<p class="hint">Sucht auch nach: ${esc(all.join(", "))}</p>` : "");
}

function itemHTML(p, extra = "") {
  const low = p.min_price != null && p.price <= p.min_price;
  return `${p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="">` : `<div class="noimg"></div>`}
      <div>
        <div class="shop">${esc(shopLabel(p.shop))}</div>
        <div class="name">${esc(p.name)}</div>
        <div class="brand">${esc([p.brand, p.sales_unit].filter(Boolean).join(" · "))}</div>
        ${p.promo ? `<div class="promo">${esc(p.promo)}</div>` : ""}
        ${low ? `<div class="low">Tiefstpreis seit Beobachtung</div>` : ""}${extra}
      </div>
      <div class="price">
        <button class="basket" data-pid="${p._i}" title="In den Einkaufskorb" aria-label="In den Einkaufskorb">🧺</button>
        ${p.old_price ? `<s>${eur(p.old_price)}</s>` : ""}
        <b>${eur(p.price)}</b>
        ${p.unit_price != null ? `<span class="up">${eur(p.unit_price)} / ${esc(p.base_unit)}</span>` : ""}
      </div>`;
}

function render() {
  const q = $("q").value.trim();
  $("status").textContent = !products.length
    ? "Noch keine Daten. Die GitHub Action sammelt die Preise einmal täglich."
    : `${current.length.toLocaleString("de-DE")} ${current.length === 1 ? "Produkt" : "Produkte"}${q ? ` für „${q}“` : ""} · Antippen zeigt dasselbe Produkt in den anderen Ländern`;
  $("results").innerHTML = current.slice(0, shown).map((p, i) =>
    `<li class="item" data-i="${i}" style="--c:${shopColor(p.shop)}">${itemHTML(p)}</li>`).join("");
  $("more").hidden = current.length <= shown;
}

/** Ähnlichkeit zweier Produkte: Wörterbuch-Begriffe (Butter = Beurre) zählen am meisten. */
function similarity(a, b) {
  const jac = (x, y) => { if (!x.length && !y.length) return 0; const ys = new Set(y); const n = x.filter((t) => ys.has(t)).length; return n / (x.length + y.length - n); };
  const ga = [...a].filter((t) => t[0] === "#"), gb = [...b].filter((t) => t[0] === "#");
  const wa = [...a].filter((t) => t[0] !== "#"), wb = [...b].filter((t) => t[0] !== "#");
  if (!ga.length || !gb.length) return jac(wa, wb);
  return 0.8 * jac(ga, gb) + 0.2 * jac(wa, wb);
}

/** Gleiches oder ähnliches Produkt in den anderen Ländern finden. */
function similar(p) {
  const scores = new Map();
  for (const c of p._c) for (const i of index.get(c) || []) scores.set(i, (scores.get(i) || 0) + 1);
  const res = [];
  for (const [i, shared] of scores) {
    const q = products[i];
    if (q === p || q._country === p._country) continue;
    if (p.base_unit && q.base_unit && p.base_unit !== q.base_unit) continue;
    if (!(p.match && p.match === q.match) && q._h && !p._c.has(q._h)) continue; // z. B. keine „Sauce für Nudeln“ statt Nudeln
    let s = similarity(p._c, q._c);
    if (p.match && p.match === q.match) s = 2; // gleiche Artikelnummer (ALDI LU/BE)
    if (p.brand && q.brand && norm(p.brand) === norm(q.brand)) s += 0.15;
    if (s >= 0.5) res.push({ q, s });
  }
  // je Land das ähnlichste Produkt, bei fast gleicher Ähnlichkeit das günstigere
  const best = {};
  for (const r of res) {
    const c = r.q._country, b = best[c];
    if (!b || r.s > b.s + 0.05 || (Math.abs(r.s - b.s) <= 0.05 && (r.q.unit_price ?? r.q.price) < (b.q.unit_price ?? b.q.price))) best[c] = r;
  }
  return Object.values(best).sort((a, b) => (a.q.unit_price ?? a.q.price) - (b.q.unit_price ?? b.q.price));
}

function toggleDetail(e) {
  if (e.target.closest("a")) return;
  const li = e.target.closest(".results > .item"); if (!li) return;
  if (e.target.closest(".detail")) return;
  const open = li.querySelector(".detail");
  if (open) { open.remove(); return; }
  const p = current[+li.dataset.i];
  const h = priceHistory[p.id] || [];
  const sim = similar(p);
  const mine = p.unit_price != null && sim.every((r) => r.q.unit_price != null) ? p.unit_price : p.price;
  const val = (q) => mine === p.unit_price ? q.unit_price : q.price;
  const d = document.createElement("div");
  d.className = "detail";
  d.innerHTML = `
    <div class="countries"><b>Dasselbe in anderen Ländern</b>
      ${sim.length ? `<ul class="cmp">${sim.map(({ q, s }) => {
        const diff = (val(q) - mine) / mine;
        const tag = Math.abs(diff) < 0.005 ? "gleicher Preis" : `${diff > 0 ? "+" : "−"}${Math.abs(diff * 100).toFixed(0)} % ${mine === p.unit_price ? "pro " + p.base_unit : ""}`;
        return `<li class="item small" style="--c:${shopColor(q.shop)}">${itemHTML(q,
          `<div class="rel ${diff < 0 ? "cheaper" : ""}">${s >= 2 ? "gleiche Artikelnummer · " : s < 0.6 ? "ähnlich · " : ""}${tag} gegenüber ${esc(FLAG[p._country] || "")}</div>
           ${q.url.startsWith("http") ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">beim Händler ↗</a>` : ""}`)}</li>`;
      }).join("")}</ul>` : `<p>Kein passendes Produkt in den anderen Ländern gefunden.</p>`}
    </div>
    ${sparkline(h)}
    <div>${h.length > 1 ? `Preisverlauf: ${h.map(([t, v]) => `${t.slice(5).split("-").reverse().join(".")}. ${eur(v)}`).join(" → ")}` : "Noch kein Preisverlauf (erst seit Kurzem beobachtet)."}</div>
    ${p.url.startsWith("http") ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">Zum Produkt beim Händler ↗</a>` : ""}`;
  li.appendChild(d);
}

function sparkline(h) {
  if (h.length < 2) return "";
  const W = 600, H = 70, pad = 6;
  const t = h.map(([d]) => Date.parse(d)), v = h.map(([, x]) => x);
  const t0 = Math.min(...t), t1 = Math.max(Date.now(), ...t), v0 = Math.min(...v), v1 = Math.max(...v);
  const x = (k) => pad + (W - 2 * pad) * (k - t0) / (t1 - t0 || 1);
  const y = (k) => H - pad - (H - 2 * pad) * (k - v0) / (v1 - v0 || 1);
  let path = `M${x(t[0])},${y(v[0])}`;
  for (let i = 1; i < h.length; i++) path += ` H${x(t[i])} V${y(v[i])}`;
  path += ` H${x(t1)}`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

function renderFlyers(flyers) {
  const extra = [{ shop: "delhaize_lu", title: "Folders", url: "https://www.delhaize.lu/fr/folders" }];
  $("flyers").innerHTML = [...flyers, ...extra].map((f) =>
    `<a class="flyer" href="${esc(f.url)}" target="_blank" rel="noopener">
      ${f.image ? `<img loading="lazy" src="${esc(f.image)}" alt="">` : `<div class="flyer-ph">${esc(SHOPS[f.shop] || "")}</div>`}
      <div><b>${esc(shopLabel(f.shop))}</b> ${esc(f.title)}</div></a>`).join("");
}

function renderMeta(meta) {
  if (!meta.updated) { $("meta").textContent = ""; return; }
  const when = new Date(meta.updated).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  const shops = Object.entries(meta.shops || {}).map(([s, m]) =>
    m.ok ? `${esc(shopLabel(s))}: ${m.count != null ? m.count.toLocaleString("de-DE") + " Produkte" : esc(m.note || "ok")}`
         : `<span class="bad">${esc(shopLabel(s))}: Fehler (${esc(m.error || "")})</span>`).join(" · ");
  $("meta").innerHTML = `Stand: ${when} · ${shops}<br>Preise ohne Gewähr. Es gelten die Preise im Geschäft. „Dasselbe in anderen Ländern“ wird automatisch über Namen (Deutsch/Französisch) und Marke gefunden und kann danebenliegen.`;
}


// ---- Einkaufskorb (wird nur in diesem Browser gespeichert) ------------------
const LIST_KEY = "praisfuuss-korb";
const loadList = () => { try { return JSON.parse(localStorage.getItem(LIST_KEY)) || []; } catch { return []; } };
const saveList = (l) => localStorage.setItem(LIST_KEY, JSON.stringify(l));
const byId = () => { if (!byId.m) byId.m = new Map(products.map((p) => [p.id, p])); return byId.m; };

function addToBasket(p) {
  const list = loadList();
  const found = list.find((x) => x.id === p.id);
  found ? found.qty++ : list.push({ id: p.id, qty: 1, name: p.name, shop: p.shop });
  saveList(list); renderList();
  $("listCount").classList.remove("pulse"); void $("listCount").offsetWidth; $("listCount").classList.add("pulse");
}

/** Dasselbe Produkt in einem anderen Shop: gleicher Begriff (Butter = Beurre), gleiche Einheit. */
function equivalentIn(p, shop) {
  if (p.shop === shop) return { q: p, s: 3 };
  const scores = new Map();
  for (const c of p._c) for (const i of index.get(c) || []) if (products[i].shop === shop) scores.set(i, 1);
  let best = null;
  for (const i of scores.keys()) {
    const q = products[i];
    if (p.base_unit && q.base_unit && p.base_unit !== q.base_unit) continue;
    if (!(p.match && p.match === q.match) && q._h && !p._c.has(q._h)) continue;
    let s = similarity(p._c, q._c);
    if (p.match && p.match === q.match) s = 2;
    if (p.brand && q.brand && norm(p.brand) === norm(q.brand)) s += 0.15;
    if (s < 0.5) continue;
    const better = !best || s > best.s + 0.05 ||
      (Math.abs(s - best.s) <= 0.05 && (q.unit_price ?? q.price) < (best.q.unit_price ?? best.q.price));
    if (better) best = { q, s };
  }
  return best;
}

/** Preis für die gleiche Menge wie das Original (z. B. 500 g), sonst Packungspreis. */
function costFor(p, q) {
  if (q === p) return p.price;
  if (p.unit_price && q.unit_price && p.base_unit === q.base_unit) return q.unit_price * (p.price / p.unit_price);
  return q.price;
}

function renderList() {
  const list = loadList();
  const el = $("listTable");
  $("listCount").textContent = list.length ? `(${list.reduce((n, x) => n + x.qty, 0)})` : "";
  if (!list.length) { el.innerHTML = `<p class="hint">Noch leer. Tippe bei einem Suchergebnis auf 🧺, um genau dieses Produkt in den Korb zu legen.</p>`; return; }
  const shops = [...new Set(products.map((p) => p.shop))].filter((s) => activeShops.has(s))
    .sort((a, b) => countryOf({ shop: a }).localeCompare(countryOf({ shop: b })) || a.localeCompare(b));
  const rows = list.map((it) => {
    const p = byId().get(it.id);
    return { it, p, cells: shops.map((s) => { if (!p) return null; const e = equivalentIn(p, s); return e && { ...e, cost: costFor(p, e.q) * it.qty }; }) };
  });
  const totals = shops.map((_, j) => {
    let sum = 0, missing = 0;
    rows.forEach((r) => { const c = r.cells[j]; c ? sum += c.cost : missing++; });
    return { sum, missing };
  });
  const complete = totals.filter((t) => !t.missing).map((t) => t.sum);
  const bestTotal = complete.length ? Math.min(...complete) : null;
  let mix = 0, mixMissing = 0;
  rows.forEach((r) => { const cs = r.cells.filter(Boolean); cs.length ? mix += Math.min(...cs.map((c) => c.cost)) : mixMissing++; });
  const perCountry = {};
  for (const c of Object.keys(COUNTRIES)) {
    let sum = 0, missing = 0; const used = new Set();
    rows.forEach((r) => {
      const cs = r.cells.map((x, j) => x && countryOf({ shop: shops[j] }) === c ? { ...x, shop: shops[j] } : null).filter(Boolean);
      if (!cs.length) { missing++; return; }
      const b = cs.reduce((x, y) => (y.cost < x.cost ? y : x));
      sum += b.cost; used.add(SHOPS[b.shop]);
    });
    if (used.size) perCountry[c] = { sum, missing, shops: [...used] };
  }
  const full = Object.values(perCountry).filter((x) => !x.missing).map((x) => x.sum);
  const bestCountry = full.length ? Math.min(...full) : null;

  el.innerHTML = `
    <div class="sum-grid list-sum">${Object.keys(COUNTRIES).map((c) => { const b = perCountry[c];
      return b ? `<div class="best${!b.missing && b.sum === bestCountry ? " top" : ""}"><small>${COUNTRIES[c]}</small><b>${eur(b.sum)}</b><small>${esc(b.shops.join(" + "))}${b.missing ? ` · ${b.missing} fehlt` : ""}</small></div>`
               : `<div class="best none"><small>${COUNTRIES[c]}</small><b>–</b><small>nichts gefunden</small></div>`; }).join("")}
      <div class="best"><small>🧺 Günstigster Mix aus allen Shops</small><b>${eur(mix)}</b><small>${mixMissing ? `${mixMissing} Produkt(e) nirgends gefunden` : "jedes Produkt beim billigsten Shop"}</small></div>
    </div>
    <div class="table-wrap"><table class="ltable">
      <thead><tr><th>Produkt</th><th>Anzahl</th>${shops.map((s) => `<th style="--c:${shopColor(s)}">${esc(shopLabel(s))}</th>`).join("")}<th></th></tr></thead>
      <tbody>${rows.map(({ it, p, cells }, i) => {
        const min = Math.min(...cells.filter(Boolean).map((c) => c.cost));
        return `<tr><td><b>${esc(p ? p.name : it.name)}</b><small>${esc(shopLabel(it.shop))}${p?.sales_unit ? " · " + esc(p.sales_unit) : ""}${p ? "" : " · nicht mehr im Angebot"}</small></td>
          <td><input type="number" min="1" max="99" value="${it.qty}" data-qty="${i}" aria-label="Anzahl"></td>
          ${cells.map((c) => c ? `<td class="${c.cost === min ? "cheap" : ""}${c.s < 0.6 ? " approx" : ""}" title="${esc(c.q.name + " " + (c.q.sales_unit || ""))}"><a href="${esc(c.q.url)}" target="_blank" rel="noopener">${eur(c.cost)}</a><small>${c.q === p ? "Original" : esc(c.q.name)}${c.s < 0.6 ? " (ähnlich)" : ""}</small></td>` : `<td class="na">–</td>`).join("")}
          <td><button class="x" data-del="${i}" aria-label="Entfernen">✕</button></td></tr>`;
      }).join("")}</tbody>
      <tfoot><tr><th>Summe</th><th></th>${totals.map((t) => `<th class="${t.sum === bestTotal && !t.missing ? "cheap" : ""}">${eur(t.sum)}${t.missing ? `<small>${t.missing} fehlt</small>` : ""}</th>`).join("")}<th></th></tr></tfoot>
    </table></div>
    ${bestPlanHTML(rows, shops, perCountry, bestCountry)}
    <p class="hint">In jedem Shop wird dasselbe Produkt gesucht (auch auf Französisch/Deutsch) und für die <b>gleiche Menge</b> gerechnet, z. B. 500 g. „ähnlich“ heißt: kein genau gleiches Produkt gefunden.</p>`;
}

/** Günstigste Einkaufsliste: jedes Produkt dort, wo es am billigsten ist, nach Land und Geschäft sortiert. */
function bestPlan(rows, shops) {
  const plan = {}; let total = 0, original = 0; const missing = [];
  rows.forEach(({ it, p, cells }) => {
    const cs = cells.map((c, j) => c && { ...c, shop: shops[j] }).filter(Boolean);
    if (!cs.length) { missing.push(p ? p.name : it.name); return; }
    const b = cs.reduce((x, y) => (y.cost < x.cost ? y : x));
    const orig = cs.find((c) => c.q === p);
    original += orig ? orig.cost : b.cost;
    total += b.cost;
    const c = countryOf({ shop: b.shop });
    ((plan[c] ||= {})[b.shop] ||= []).push({ q: b.q, qty: it.qty, cost: b.cost, approx: b.s < 0.6 });
  });
  return { plan, total, original, missing };
}

function planText(bp) {
  const lines = ["🧺 Meine günstigste Einkaufsliste (Praisfuuss)", ""];
  for (const c of Object.keys(COUNTRIES)) {
    if (!bp.plan[c]) continue;
    lines.push(COUNTRIES[c]);
    for (const [shop, items] of Object.entries(bp.plan[c])) {
      lines.push(`  ${SHOPS[shop] || shop}:`);
      items.forEach((x) => lines.push(`   ☐ ${x.qty} × ${x.q.name}${x.q.sales_unit ? " (" + x.q.sales_unit + ")" : ""} – ${eur(x.cost)}`));
    }
    lines.push("");
  }
  lines.push(`Gesamt: ${eur(bp.total)}`);
  if (bp.missing.length) lines.push(`Nirgends gefunden: ${bp.missing.join(", ")}`);
  lines.push(location.origin + location.pathname);
  return lines.join("\n");
}

function bestPlanHTML(rows, shops, perCountry, bestCountry) {
  const bp = bestPlan(rows, shops);
  bestPlanHTML.last = bp;
  if (!Object.keys(bp.plan).length) return "";
  const stops = Object.values(bp.plan).reduce((n, x) => n + Object.keys(x).length, 0);
  const saveVsOrig = bp.original - bp.total;
  const saveVsCountry = bestCountry != null ? bestCountry - bp.total : null;
  return `<section class="plan" id="plan">
    <div class="plan-head"><h3>🧾 Meine günstigste Einkaufsliste</h3>
      <span><button type="button" id="sharePlan">Teilen</button> <button type="button" id="printPlan">Drucken</button></span></div>
    <p class="plan-sum"><b>${eur(bp.total)}</b> in ${stops} ${stops === 1 ? "Geschäft" : "Geschäften"}
      ${saveVsOrig > 0.005 ? ` · <span class="good">${eur(saveVsOrig)} gespart</span> gegenüber deiner Auswahl` : ""}
      ${saveVsCountry > 0.005 ? ` · ${eur(saveVsCountry)} günstiger als alles in einem Land` : ""}</p>
    ${Object.keys(COUNTRIES).filter((c) => bp.plan[c]).map((c) => `<div class="plan-country"><h4>${COUNTRIES[c]}</h4>
      ${Object.entries(bp.plan[c]).map(([shop, items]) => `<div class="plan-shop" style="--c:${shopColor(shop)}"><b>${esc(SHOPS[shop] || shop)}</b>
        <span class="plan-shop-sum">${eur(items.reduce((n, x) => n + x.cost, 0))}</span>
        <ul>${items.map((x) => `<li><label><input type="checkbox"> ${x.qty} × ${esc(x.q.name)}${x.q.sales_unit ? ` <small>${esc(x.q.sales_unit)}</small>` : ""}${x.approx ? ` <small>(ähnlich)</small>` : ""}</label><span>${eur(x.cost)}</span></li>`).join("")}</ul></div>`).join("")}
    </div>`).join("")}
    ${bp.missing.length ? `<p class="hint">Nirgends gefunden: ${esc(bp.missing.join(", "))}</p>` : ""}
    <p class="hint">Preise ohne Gewähr. Fahrtkosten sind nicht eingerechnet.</p>
  </section>`;
}

function initList() {
  $("listTable").addEventListener("click", async (e) => {
    if (e.target.id === "printPlan") { document.body.classList.add("print-plan"); window.print(); setTimeout(() => document.body.classList.remove("print-plan"), 500); }
    if (e.target.id === "sharePlan") {
      const text = planText(bestPlanHTML.last);
      if (navigator.share) { try { await navigator.share({ title: "Meine Einkaufsliste", text }); } catch {} }
      else { await navigator.clipboard.writeText(text); e.target.textContent = "Kopiert ✓"; }
    }
  });
  $("results").addEventListener("click", (e) => {
    const b = e.target.closest(".basket"); if (!b) return;
    e.stopPropagation();
    const p = products[+b.dataset.pid]; if (p) addToBasket(p);
    b.textContent = "✓"; setTimeout(() => (b.textContent = "🧺"), 900);
  }, true);
  $("listTable").addEventListener("change", (e) => {
    const i = e.target.dataset.qty; if (i == null) return;
    const list = loadList(); list[i].qty = Math.max(1, Math.min(99, +e.target.value || 1)); saveList(list); renderList();
  });
  $("listTable").addEventListener("click", (e) => {
    const i = e.target.dataset.del; if (i == null) return;
    const list = loadList(); list.splice(+i, 1); saveList(list); renderList();
  });
  $("clearList").addEventListener("click", () => { saveList([]); renderList(); });
  renderList();
}

// ---- Preise im Laden selbst erfassen ---------------------------------------
const OWN_KEY = "praisfuuss-eigene-preise";
const OWN_SHOPS = { cactus_lu: "Cactus", delhaize_lu: "Delhaize", lidl_lu: "Lidl", auchan_lu: "Auchan", aldi_lu: "ALDI",
  dm_de: "dm", aldi_nord_de: "ALDI Nord", aldi_sued_de: "ALDI SÜD", rewe_de: "REWE", edeka_de: "EDEKA", kaufland_de: "Kaufland", lidl_de: "Lidl", norma_de: "NORMA",
  auchan_fr: "Auchan", carrefour_fr: "Carrefour", leclerc_fr: "E.Leclerc", cora_fr: "Cora", lidl_fr: "Lidl",
  delhaize_be: "Delhaize", colruyt_be: "Colruyt", aldi_be: "ALDI", lidl_be: "Lidl" };
Object.entries(OWN_SHOPS).forEach(([k, v]) => SHOPS[k] = SHOPS[k] || v);
const loadOwn = () => { try { return JSON.parse(localStorage.getItem(OWN_KEY)) || []; } catch { return []; } };

/** "500 g", "6 x 1 l", "1,5kg", "75 cl", "10 Stück" -> Menge in kg / l / Stück. */
function parseQty(t) {
  const m = norm(t).replace(",", ".").match(/(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(kg|g|l|cl|ml|stuck|stk|st|pieces?|pce|x)?\b/);
  if (!m) return null;
  const n = (+m[1] || 1) * +m[2];
  const f = { kg: ["kg", 1], g: ["kg", 1000], l: ["l", 1], cl: ["l", 100], ml: ["l", 1000] }[m[3]] || ["Stück", 1];
  return { amount: n / f[1], unit: f[0] };
}

function openEntry(prefill = {}) {
  const d = $("entry");
  const f = d.querySelector("form");
  f.reset();
  const last = localStorage.getItem("praisfuuss-letzter-laden");
  if (last) f.shop.value = last;
  Object.entries(prefill).forEach(([k, v]) => f[k] && (f[k].value = v));
  $("entryMsg").textContent = "";
  d.showModal();
}

function saveEntry(e) {
  e.preventDefault();
  const f = e.target;
  const price = parseFloat(f.price.value.replace(",", "."));
  if (!f.name.value.trim() || !(price > 0)) { $("entryMsg").textContent = "Bitte Produkt und Preis eintragen."; return; }
  const q = parseQty(f.qty.value);
  const today = new Date().toISOString().slice(0, 10);
  const shop = f.shop.value;
  const x = {
    id: "own-" + Date.now(), shop, country: shop.split("_").pop().toUpperCase(),
    name: f.name.value.trim(), brand: f.brand.value.trim(), price, sales_unit: f.qty.value.trim(),
    unit_price: q && q.amount ? Math.round(price / q.amount * 100) / 100 : undefined, base_unit: q ? q.unit : undefined,
    ean: f.ean.value.trim(), promo: "selbst erfasst " + today.split("-").reverse().join("."), url: "eigen:" + Date.now(),
  };
  const own = loadOwn(); own.push(x); localStorage.setItem(OWN_KEY, JSON.stringify(own));
  localStorage.setItem("praisfuuss-letzter-laden", shop);
  addProduct(x);
  activeShops.add(shop); // neuer Laden soll sofort sichtbar sein
  VOCAB_SET.add(norm(x.name));
  $("q").value = x.name; // gleich anzeigen
  renderShopBar(); shown = PAGE; update(); renderList();
  if (localStorage.getItem(GH_KEY)) {
    $("entryMsg").textContent = "Gespeichert ✓ – wird auf GitHub gespeichert …";
    syncOwn().then((n) => { $("entryMsg").textContent = `Gespeichert ✓ und auf GitHub gesichert${n > 1 ? ` (${n} Preise)` : ""}. In ein paar Minuten steht er für alle Geräte auf der Seite.`; })
      .catch((err) => { $("entryMsg").textContent = `Auf diesem Handy gespeichert ✓. GitHub ging nicht (${err.message}), wird beim nächsten Mal erneut versucht.`; });
  } else {
    $("entryMsg").innerHTML = `Gespeichert ✓ (auf diesem Handy). <a href="${githubLink([x])}" target="_blank" rel="noopener">Auf GitHub speichern ↗</a> · Tipp: unten „Automatisch auf GitHub speichern“ einrichten.`;
  }
  f.name.value = ""; f.brand.value = ""; f.price.value = ""; f.qty.value = ""; f.ean.value = "";
}

/** Link auf GitHub, der eine CSV-Datei mit den Preisen vorbereitet: dort nur noch "Commit" drücken. */
const GH_KEY = "praisfuuss-github-schluessel";
const ghRepo = () => ({ owner: location.hostname.split(".")[0], repo: location.pathname.split("/").filter(Boolean)[0] || "Praisfuuss" });

function toCSV(rows) {
  const csvq = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "shop,produkt,marke,preis,menge,grundpreis,datum,link,ean\n" + rows.map((x) =>
    [x.shop, x.name, x.brand, String(x.price).replace(".", ","), x.sales_unit,
     x.unit_price ? `${String(x.unit_price).replace(".", ",")} € je 1 ${x.base_unit === "Stück" ? "Stück" : x.base_unit}` : "",
     (x.promo || "").replace(/\D+/g, "").replace(/(\d{2})(\d{2})(\d{4})/, "$3-$2-$1"), "", x.ean].map(csvq).join(",")).join("\n") + "\n";
}

const newFileName = () => `config/preise/${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}-${Math.random().toString(36).slice(2, 6)}.csv`;

function githubLink(rows) {
  const { owner, repo } = ghRepo();
  return `https://github.com/${owner}/${repo}/new/main?filename=${encodeURIComponent(newFileName())}&value=${encodeURIComponent(toCSV(rows))}`;
}

/** Speichert Preise direkt im GitHub-Repo (mit dem Schlüssel, der nur auf diesem Gerät liegt). */
async function pushToGitHub(rows) {
  const token = localStorage.getItem(GH_KEY);
  if (!token || !rows.length) return false;
  const { owner, repo } = ghRepo();
  const bytes = new TextEncoder().encode(toCSV(rows));
  const content = btoa(String.fromCharCode(...bytes));
  const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${newFileName()}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    body: JSON.stringify({ message: `Preise erfasst: ${rows.map((x) => x.name).join(", ").slice(0, 60)}`, content }),
  });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Schlüssel ungültig oder ohne Schreibrecht" : "GitHub-Fehler " + r.status);
  return true;
}

/** Alle noch nicht hochgeladenen eigenen Preise senden. */
async function syncOwn() {
  const own = loadOwn(), pending = own.filter((x) => !x.synced);
  if (!pending.length || !localStorage.getItem(GH_KEY)) return null;
  await pushToGitHub(pending);
  pending.forEach((x) => (x.synced = true));
  localStorage.setItem(OWN_KEY, JSON.stringify(own));
  return pending.length;
}

async function scanBarcode() {
  const out = $("entry").querySelector("[name=ean]");
  if (!("BarcodeDetector" in window)) { $("entryMsg").textContent = "Dieser Browser kann keine Barcodes lesen (z. B. Safari). Bitte die Nummer unter dem Strichcode abtippen."; out.focus(); return; }
  const video = $("scanVideo");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch { $("entryMsg").textContent = "Kamera nicht erlaubt."; return; }
  video.hidden = false; video.srcObject = stream; await video.play();
  const det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
  const stop = () => { stream.getTracks().forEach((t) => t.stop()); video.hidden = true; };
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && !video.hidden) {
    try {
      const codes = await det.detect(video);
      if (codes.length) {
        out.value = codes[0].rawValue; stop();
        const known = products.find((x) => x.ean && x.ean === out.value);
        if (known) { const f = $("entry").querySelector("form"); f.name.value ||= known.name; f.brand.value ||= known.brand || ""; f.qty.value ||= known.sales_unit || ""; }
        $("entryMsg").textContent = known ? "Erkannt: " + known.name : "Barcode gelesen.";
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  stop(); $("entryMsg").textContent = "Kein Barcode erkannt. Bitte abtippen.";
}

function initEntry() {
  const sel = $("entry").querySelector("[name=shop]");
  sel.innerHTML = Object.keys(COUNTRIES).map((c) => `<optgroup label="${COUNTRIES[c]}">${
    Object.entries(OWN_SHOPS).filter(([k]) => k.endsWith("_" + c.toLowerCase())).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</optgroup>`).join("");
  $("openEntry").addEventListener("click", () => openEntry());
  const f = $("entry").querySelector("form");
  const live = () => {
    const price = parseFloat(f.price.value.replace(",", ".")), q = parseQty(f.qty.value);
    $("unitLive").textContent = price > 0 && q && q.amount && f.qty.value.trim()
      ? `= ${eur(price / q.amount)} pro ${q.unit === "Stück" ? "Stück" : q.unit}${q.unit === "kg" ? ` · ${eur(price / q.amount / 10)} pro 100 g` : q.unit === "l" ? ` · ${eur(price / q.amount / 10)} pro 100 ml` : ""}` : "";
  };
  f.price.addEventListener("input", live); f.qty.addEventListener("input", live);
  $("entry").querySelector("form").addEventListener("submit", saveEntry);
  $("scanBtn").addEventListener("click", scanBarcode);
  $("closeEntry").addEventListener("click", () => { $("scanVideo").hidden = true; $("entry").close(); });
  const keyInput = $("ghKey");
  const showKeyState = () => { $("ghState").textContent = localStorage.getItem(GH_KEY) ? "✓ eingerichtet: Preise werden automatisch auf GitHub gespeichert." : "Noch nicht eingerichtet."; };
  showKeyState();
  $("saveKey").addEventListener("click", async () => {
    const v = keyInput.value.trim();
    if (!v) { localStorage.removeItem(GH_KEY); showKeyState(); return; }
    const { owner, repo } = ghRepo();
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: { Authorization: `Bearer ${v}` } }).catch(() => null);
    if (!r || !r.ok || !(await r.json()).permissions?.push) { $("ghState").textContent = "Dieser Schlüssel hat kein Schreibrecht auf das Repo. Bitte prüfen."; return; }
    localStorage.setItem(GH_KEY, v); keyInput.value = ""; showKeyState();
    syncOwn().then((n) => n && ($("ghState").textContent += ` ${n} gespeicherte Preise hochgeladen.`)).catch(() => {});
  });
  $("exportOwn").addEventListener("click", () => {
    const own = loadOwn();
    if (!own.length) { $("entryMsg").textContent = "Noch keine eigenen Preise auf diesem Handy."; return; }
    window.open(githubLink(own), "_blank", "noopener");
  });
}

initEntry();
init();
