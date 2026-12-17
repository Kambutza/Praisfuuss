"use strict";

const SHOPS = {
  aldi_lu: "ALDI", aldi_be: "ALDI", aldi_nord_de: "ALDI Nord", aldi_sued_de: "ALDI SÜD", auchan_lu: "Auchan", delhaize_be: "Delhaize", delhaize_lu: "Delhaize",
  lidl_de: "Lidl", lidl_fr: "Lidl", lidl_lu: "Lidl", norma_de: "NORMA", cactus_lu: "Cactus", dm_de: "dm",
  grandfrais_lu: "Grand Frais", grandfrais_be: "Grand Frais", grandfrais_fr: "Grand Frais",
};
const COUNTRIES = { LU: "🇱🇺 Luxemburg", DE: "🇩🇪 Deutschland", FR: "🇫🇷 Frankreich", BE: "🇧🇪 Belgien" };
const FLAG = { LU: "🇱🇺", DE: "🇩🇪", FR: "🇫🇷", BE: "🇧🇪" };
const PAGE = 60;
const STOP = new Set(("de du des la le les et au aux en a d l un une avec sans pour par sur und mit ohne fur für der die das von im in am zum zur ca env x " +
  "bio frais fraiche frische deutsche classic classique original extra fein premium nature natur doux mild pcs pc gr stuck piece " +
  "pet canette can dose flasche bouteille fles blik pack").split(" "));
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
    if (g == null) for (const { t: term, i } of PREFIX_TERMS) if (w.endsWith(term) || (w.startsWith(term) && w.length - term.length <= 2)) { g = i; break; } // Kräuterbutter = Butter, Buttermilch nicht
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
  for (const w of words) set.add(w);
  // Übersetzungen nur als ganzes Wort oder Wortende (Kräuterbutter), nicht Buttermilch/Butterkeks
  for (const w of words) synonymsOf(w).forEach((t) => set.has(t) || set.add("=" + t));
  return [...set];
}

const STRICT = new Map();
function strictHit(text, t) {
  let re = STRICT.get(t);
  if (!re) {
    const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    re = new RegExp(`${e}(?:s|n|e|en|x)?(?=[^a-z0-9]|$)`);
    STRICT.set(t, re);
  }
  return re.test(text);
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
  load("data/zuordnung.json", {}).then((m) => { serverMatches = m || {}; renderList(); });
  setTimeout(() => { syncOwn().catch(() => {}); syncMatches().catch(() => {}); }, 3000); // Liegengebliebenes nachholen
  products = [];
  migrateOwn();
  const own = loadOwn(), mine = new Set(own.map((x) => x.url));
  [...p.filter((x) => !mine.has(x.url)), ...own].forEach(addProduct); // auf diesem Handy Geändertes gilt
  markSuperseded();
  VOCAB = [...new Set(products.flatMap((x) => x._s.split(/[^a-z0-9]+/)).filter((w) => w.length >= 4 && !/\d/.test(w)))];
  VOCAB_SET = new Set(VOCAB);
  priceHistory = h;

  renderShopBar();
  renderFlyers(flyers);
  renderMeta(meta);

  const params = new URLSearchParams(location.search);
  if (params.get("q")) $("q").value = params.get("q");
  if (params.get("meine")) $("onlyMine").checked = true;
  $("mineBtn").addEventListener("click", () => { $("onlyMine").checked = !$("onlyMine").checked; shown = PAGE; update(); ($("onlyMine").checked ? $("status").scrollIntoView({ behavior: "smooth" }) : window.scrollTo({ top: 0, behavior: "smooth" })); });
  ["q", "sort", "onlyPromo", "onlyMine"].forEach((id) => $(id).addEventListener("input", () => { shown = PAGE; update(); }));
  $("shops").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.fold) {
      const f = foldedCountries(); f.has(b.dataset.fold) ? f.delete(b.dataset.fold) : f.add(b.dataset.fold);
      localStorage.setItem(FOLD_KEY, JSON.stringify([...f])); renderShopBar(); return;
    }
    const all = [...new Set([...products.map((x) => x.shop), ...Object.keys(SHOPS)])];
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
  importBasket(); renderShopBar();
  update();
  initList();
}

/** Trifft ein Suchwort? Kurze Wörter nur am Wortanfang (sonst findet „lait“ auch „Luxlait“). */
const hit = (p, v) => v[0] === "=" ? strictHit(p._s, v.slice(1)) : v.length >= 5 ? p._s.includes(v) : p._s.includes(" " + v);

const HIDDEN_KEY = "praisfuuss-ausgeblendet";

/** Leiste oben: alle Geschäfte nach Land, zum Ein- und Ausblenden (wird gespeichert). */
const FOLD_KEY = "praisfuuss-eingeklappt";
/** Eingeklappte Länder (zu Beginn alle eingeklappt, damit die Leiste auf dem Handy klein bleibt). */
const foldedCountries = () => { const v = localStorage.getItem(FOLD_KEY); return new Set(v ? JSON.parse(v) : Object.keys(COUNTRIES)); };

function renderShopBar() {
  const counts = {};
  products.forEach((x) => counts[x.shop] = (counts[x.shop] || 0) + 1);
  // alle bekannten Geschäfte zeigen, auch ohne Online-Preise (Cactus, Delhaize LU …)
  const all = [...new Set([...Object.keys(counts), ...Object.keys(SHOPS)])];
  if (!activeShops.size && !renderShopBar.done) {
    let hidden = [];
    try { hidden = JSON.parse(localStorage.getItem(HIDDEN_KEY)) || []; } catch {}
    all.filter((s) => !hidden.includes(s)).forEach((s) => activeShops.add(s));
    renderShopBar.done = true;
  }
  $("shops").innerHTML = Object.keys(COUNTRIES).map((c) => {
    const shops = all.filter((s) => countryOf({ shop: s }) === c).sort();
    if (!shops.length) return "";
    const on = shops.filter((s) => activeShops.has(s)).length, folded = foldedCountries().has(c);
    return `<div class="shop-row country-row${folded ? " folded" : ""}${on ? "" : " off"}">
      <span class="country-head"><button class="fold" data-fold="${c}" aria-expanded="${!folded}" title="Ein-/Ausklappen">${folded ? "▸" : "▾"} ${COUNTRIES[c]} <small>${shops.length} ${shops.length === 1 ? "Geschäft" : "Geschäfte"}</small></button>
      <button class="switch" data-country="${c}" aria-pressed="${on > 0}" title="Ganzes Land ein/aus"><span class="knob"></span>${on === shops.length ? "an" : on ? `${on}/${shops.length}` : "aus"}</button></span>
      <span class="country-shops">${shops.map((s) => `<button class="chip" aria-pressed="${activeShops.has(s)}" data-shop="${esc(s)}"><span class="dot" style="background:${shopColor(s)}"></span>${esc(SHOPS[s] || s)} <small>${counts[s] ? counts[s].toLocaleString("de-DE") : FLYER_SHOPS.has(s) ? "Prospekt" : "0"}</small></button>`).join("")}</span></div>`;
  }).join("") + `<div class="shop-row all-row"><button class="country" data-all="on">alle an</button> · <button class="country" data-all="off">alle aus</button></div>`;
}

const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const deDate = (iso) => iso ? iso.split("-").reverse().join(".") : "";
const isOwn = (p) => String(p.url || "").startsWith("eigen:");
/** Nur auf Geräten mit GitHub-Schlüssel (also bei dir) gibt es „Meine Produkte“, Ändern und Löschen. */
const isOwner = () => !!localStorage.getItem("praisfuuss-github-schluessel");

/** Selbst erfasste Preise: Angebotspreis gilt bis „gültig bis“, danach wieder der Standardpreis. */
function applyOffer(x) {
  if (!isOwn(x)) return x;
  const p = { ...x };
  p.entered ||= (String(p.promo || "").match(/(\d{2})\.(\d{2})\.(\d{4})/) || []).slice(1).reverse().join("-");
  if (p.regular_price == null && p.offer_price == null) p.regular_price = p.price; // alte Einträge
  p.promo = ""; p.old_price = undefined; p._offer = false; p._expired = false; p._note = "";
  const valid = p.offer_price != null && (!p.valid_until || p.valid_until >= todayISO());
  if (valid) {
    p.price = p.offer_price; p._offer = true;
    if (p.regular_price > p.offer_price) p.old_price = p.regular_price;
    p.promo = p.valid_until ? `Angebot bis ${deDate(p.valid_until)}` : "Angebot";
  } else if (p.regular_price != null) {
    p.price = p.regular_price;
    if (p.offer_price != null) p._note = `Angebot bis ${deDate(p.valid_until)} abgelaufen, wieder Standardpreis`;
  } else p._expired = true; // abgelaufenes Angebot ohne Standardpreis: ausblenden
  if (p.deleted) p._expired = true;
  const q = parseQty(p.sales_unit || "");
  if (q && q.amount && p.sales_unit) { p.unit_price = Math.round(p.price / q.amount * 100) / 100; p.base_unit = q.unit; }
  return p;
}

function makeProd(x, i) {
  x = applyOffer(x);
  const nameSet = concepts(x.name), nameC = [...nameSet];
  // Marke zählt mit, wenn sie nicht im Namen steht (Delhaize: „Zero Sugar PET“, Marke Coca-Cola)
  if (x.brand && !norm(x.name).includes(norm(x.brand))) concepts(x.brand).forEach((c) => nameSet.add(c));
  const country = countryOf(x);
  return { ...x, _i: i, _c: nameSet, _country: country, _own: isOwn(x), // Marke zählt separat (Bonus)
    _h: country === "DE" ? nameC[nameC.length - 1] : nameC[0], // Hauptwort: deutsch hinten, französisch vorne
    _s: " " + norm([x.name, x.brand, x.sales_unit].join(" ")).replace(/[^a-z0-9%,.' ]+/g, " ") };
}

function indexProd(prod) {
  if (prod._expired) return;
  for (const c of prod._c) { if (!index.has(c)) index.set(c, []); index.get(c).push(prod._i); }
  if (byId.m) byId.m.set(prod.id, prod);
}

function addProduct(x) {
  const prod = makeProd(x, products.length);
  products.push(prod);
  indexProd(prod);
  return prod;
}

const saving = (p) => p.old_price ? (p.old_price - p.price) / p.old_price : 0;

function update() {
  const words = $("q").value.trim().split(/[\s\-–/]+/).filter(Boolean).map(variants);
  const owner = isOwner();
  $("mineBtn").hidden = !owner; $("onlyMine").closest("label").hidden = !owner;
  if (!owner) $("onlyMine").checked = false;
  const promo = $("onlyPromo").checked, mine = $("onlyMine").checked;
  current = products.filter((p) =>
    !p._expired && (mine ? p._own : activeShops.has(p.shop)) && words.every((vs) => vs.some((v) => hit(p, v))) &&
    (!promo || p.old_price || p.promo));
  const nMine = products.filter((p) => p._own && !p._expired).length;
  $("mineCount").textContent = `(${nMine})`;
  $("mineBadge").textContent = nMine || "";
  $("mineBtn").setAttribute("aria-pressed", mine);
  const by = {
    unit: (a, b) => (a.unit_price ?? Infinity) - (b.unit_price ?? Infinity) || a.price - b.price,
    price: (a, b) => a.price - b.price,
    saving: (a, b) => saving(b) - saving(a),
    name: (a, b) => a.name.localeCompare(b.name, "de"),
  }[$("sort").value];
  current.sort(mine ? (a, b) => (b.entered || "").localeCompare(a.entered || "") || String(b.url).localeCompare(String(a.url), "de", { numeric: true }) : by);
  const u = new URL(location); words.length ? u.searchParams.set("q", $("q").value) : u.searchParams.delete("q");
  mine ? u.searchParams.set("meine", "1") : u.searchParams.delete("meine");
  window.history.replaceState(null, "", u);
  renderSummary(words);
  renderFlyerHits(words);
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
  const all = [...new Set(words.flat().map((v) => v.replace(/^=/, "")))];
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
        ${p.promo ? `<div class="promo${p._offer ? " offer" : ""}">${p._offer ? "🏷️ " : ""}${esc(p.promo)}</div>` : ""}
        ${p._note ? `<div class="expired">${esc(p._note)}</div>` : ""}
        ${p._own ? `<div class="own-tag">✍️ selbst erfasst${p.entered ? " am " + deDate(p.entered) : ""}${p.regular_price != null && p._offer && !p.old_price ? ` · Standardpreis ${eur(p.regular_price)}` : ""} ${isOwner() ? `<button class="edit" data-pid="${p._i}" title="Preis ändern">✏️ ändern</button> <button class="edit del" data-del-own="${p._i}" title="Eintrag löschen">🗑</button>` : ""}</div>` : ""}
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
  $("status").innerHTML = !products.length
    ? "Noch keine Daten. Die GitHub Action sammelt die Preise einmal täglich."
    : $("onlyMine").checked ? `✍️ ${current.length} selbst ${current.length === 1 ? "erfasstes Produkt" : "erfasste Produkte"}${q ? ` für „${esc(q)}“` : ""}, neueste zuerst · Link zum Merken: <a href="?meine=1">Meine Produkte</a> · <button type="button" class="linkbtn" id="mineOff">alle Produkte zeigen</button>` + (current.length ? "" : " · Noch nichts erfasst: unten rechts „📷 Preis erfassen“.")
    : `${current.length.toLocaleString("de-DE")} ${current.length === 1 ? "Produkt" : "Produkte"}${q ? ` für „${esc(q)}“` : ""} · Antippen zeigt dasselbe Produkt in den anderen Ländern` +
      (current.some((p) => p._own) ? ` · <span class="legend"><span class="own-dot"></span> lila = selbst erfasst, die anderen sammelt der Bot täglich</span>` : "");
  $("results").innerHTML = current.slice(0, shown).map((p, i) =>
    `<li class="item${p._own ? " own" : ""}" data-i="${i}" style="--c:${shopColor(p.shop)}">${itemHTML(p)}</li>`).join("");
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
    if (s >= 0.5) res.push({ q, s: s + packScore(p, q), base: s });
  }
  if (p.ean) for (const q of products) if (q !== p && q._country !== p._country && sameEAN(p, q) && !q._expired) {
    const o = res.find((r) => r.q === q); if (o) o.s = o.base = 3; else res.push({ q, s: 3, base: 3 });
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
      ${sim.length ? `<ul class="cmp">${sim.map(({ q, s, base }) => { const b0 = base ?? s;
        const diff = (val(q) - mine) / mine;
        const tag = Math.abs(diff) < 0.005 ? "gleicher Preis" : `${diff > 0 ? "+" : "−"}${Math.abs(diff * 100).toFixed(0)} % ${mine === p.unit_price ? "pro " + p.base_unit : ""}`;
        return `<li class="item small${q._own ? " own" : ""}" style="--c:${shopColor(q.shop)}">${itemHTML(q,
          `<div class="rel ${diff < 0 ? "cheaper" : ""}">${b0 >= 3 ? "gleicher Barcode · " : b0 >= 2 ? "gleiche Artikelnummer · " : b0 < 0.6 ? "ähnlich · " : ""}${sameSize(p, q) ? "" : "andere Größe · "}${tag} gegenüber ${esc(FLAG[p._country] || "")}</div>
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

let flyerData = [];
const FLYER_SHOPS = new Set(["cactus_lu", "lidl_lu", "delhaize_lu"]);

/** Suche im Text der Prospekte (Delhaize LU): zeigt, auf welcher Seite ein Produkt steht. */
function renderFlyerHits(words) {
  const el = $("flyerHits");
  const hits = [];
  if (words.length) for (const f of flyerData) (f.pages || []).forEach((t, i) => {
    f._n ||= f.pages.map((x) => " " + norm(x));
    const n = f._n[i];
    const pos = words.map((vs) => { for (let v of vs) { v = v.replace(/^=/, ""); const k = v.length >= 5 ? n.indexOf(v) : n.indexOf(" " + v); if (k >= 0) return k + (v.length >= 5 ? 0 : 1); } return -1; });
    if (pos.every((k) => k >= 0)) hits.push({ f, page: i + 1, k: pos[0] - 1, t });
  });
  if (!hits.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="sum-head">📰 Steht auch im Prospekt <small>(Preise nur im Prospekt, nicht automatisch verglichen)</small></div><ul>` +
    hits.slice(0, 6).map(({ f, page, k, t }) => {
      const src = t.length === f._n[page - 1].length - 1 ? t : f._n[page - 1].slice(1);
      const a = Math.max(0, k - 50), snip = src.slice(a, k + 90);
      return `<li><a href="${esc(f.url.replace(/#.*$/, ""))}#p=${page}" target="_blank" rel="noopener"><b>${esc(shopLabel(f.shop))}</b> · ${esc(f.title)}${f.valid ? ` (${esc(f.valid)})` : ""} · Seite ${page} ↗</a>
        <small>${a ? "… " : ""}${esc(snip)} …</small></li>`;
    }).join("") + `</ul>${hits.length > 6 ? `<p class="hint">und auf ${hits.length - 6} weiteren Seiten</p>` : ""}`;
}

function renderFlyers(flyers) {
  flyerData = flyers;
  const extra = flyers.some((f) => f.shop === "delhaize_lu") ? [] : [{ shop: "delhaize_lu", title: "Folders", url: "https://www.delhaize.lu/fr/folders" }];
  $("flyers").innerHTML = [...flyers, ...extra].map((f) =>
    `<a class="flyer" href="${esc(f.url)}" target="_blank" rel="noopener">
      ${f.image ? `<img loading="lazy" src="${esc(f.image)}" alt="">` : `<div class="flyer-ph">${esc(SHOPS[f.shop] || "")}</div>`}
      <div><b>${esc(shopLabel(f.shop))}</b> ${esc(f.title)}${f.valid ? `<small> · ${esc(f.valid)}</small>` : ""}</div></a>`).join("");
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
function equivalentIn(p, shop, it) {
  const pick = it?.pick?.[shop] ?? learnedPick(p, shop);
  if (pick === "none") return null; // „gibt es dort nicht“
  if (pick) { const q = byId().get(pick); if (q && !q._expired) return { q, s: 2.5, picked: true }; }
  if (p.shop === shop) return { q: p, s: 3 };
  let best = null;
  for (const r of candidatesIn(p, shop, 0.5)) {
    const better = !best || r.s > best.s + 0.05 ||
      (Math.abs(r.s - best.s) <= 0.05 && (r.q.unit_price ?? r.q.price) < (best.q.unit_price ?? best.q.price));
    if (better) best = r;
  }
  return best;
}

/** Packung: Anzahl × Einzelmenge, z. B. "6 x 50 cl" -> { n: 6, each: 0.5, unit: "l" }. */
function packOf(p) {
  if (p._pack !== undefined) return p._pack;
  const t = norm(p.sales_unit || "") + " " + norm(p.name);
  const m = t.replace(/(\d),(\d)/g, "$1.$2").match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)[\s-]*(kg|g|gr|l|cl|ml)\b/);
  if (!m) return (p._pack = null);
  const f = { kg: ["kg", 1], g: ["kg", 1000], gr: ["kg", 1000], l: ["l", 1], cl: ["l", 100], ml: ["l", 1000] }[m[3]];
  return (p._pack = { n: +m[1] || 1, each: +m[2] / f[1], unit: f[0] });
}

/** Sorte: Zero/Light/ohne Zucker usw. dürfen nicht mit der normalen Sorte gemischt werden. */
const VARIANTS = [["zero", /\b(zero|sans sucres?|zuckerfrei|ohne zucker|sugar free|0 ?% sucre)\b/], ["light", /\b(light|lite|diet|allege)\b/],
  ["cherry", /\b(cherry|cerise|kirsch)\b/], ["vanille", /\b(vanill[ae])\b/], ["decaf", /\b(decaf|deca|entkoffeiniert|cafeine)\b/],
  ["lactose", /\b(lactose|laktosefrei|sans lactose)\b/]];
const variantOf = (p) => p._var ??= VARIANTS.filter(([, re]) => re.test(norm(p.name))).map(([k]) => k).join("+");

/** Gleiche Marke? (Coca-Cola ist nicht RIVER Cola). Fehlt eine Marke, zählt der Name. */
function sameBrand(p, q) {
  const a = norm(p.brand).replace(/[^a-z0-9]/g, ""), b = norm(q.brand).replace(/[^a-z0-9]/g, "");
  if (!a || !b) { const br = a || b, other = a ? q : p; return !br || norm(other.name).replace(/[^a-z0-9]/g, "").includes(br) || !(a && b); }
  return a === b || a.includes(b) || b.includes(a);
}

/** Gleiche Größe, Sorte und Marke bevorzugen (33 cl, 0,5 l, 1,5 l haben ganz andere Literpreise). */
function packScore(p, q) {
  let s = variantOf(p) === variantOf(q) ? 0 : -0.4;
  if (p.brand && q.brand && !sameBrand(p, q)) s -= 0.35;
  const a = packOf(p), b = packOf(q);
  if (a && b && a.unit === b.unit) {
    if (Math.abs(a.each - b.each) < 1e-6) s += a.n === b.n ? 0.3 : 0.15;
    else s -= Math.min(0.3, 0.1 * Math.abs(Math.log2(a.each / b.each)));
  }
  return s;
}

const sizeLabel = (x) => { const k = packOf(x); if (!k) return ""; const e = k.unit === "l" ? (k.each < 1 ? `${Math.round(k.each * 100)} cl` : `${String(k.each).replace(".", ",")} l`) : (k.each < 1 ? `${Math.round(k.each * 1000)} g` : `${String(k.each).replace(".", ",")} kg`); return (k.n > 1 ? k.n + " × " : "") + e; };
const sameEach = (p, q) => { const a = packOf(p), b = packOf(q); return !a || !b || (a.unit === b.unit && Math.abs(a.each - b.each) < 1e-6); };
const sameSize = (p, q) => { const a = packOf(p), b = packOf(q); return !a || !b || (a.unit === b.unit && Math.abs(a.each - b.each) < 1e-6 && a.n === b.n); };

/** Alle Kandidaten in einem Shop mit Ähnlichkeit (für die automatische Wahl und zum Selbst-Auswählen). */
const sameEAN = (a, b) => a.ean && b.ean && a.ean.replace(/^0+/, "") === b.ean.replace(/^0+/, "");

function candidatesIn(p, shop, min = 0.3, strict = true) {
  const scores = new Map();
  for (const c of p._c) for (const i of index.get(c) || []) if (products[i].shop === shop) scores.set(i, 1);
  const out = [];
  for (const i of scores.keys()) {
    const q = products[i];
    if (q._expired) continue;
    if (strict && p.base_unit && q.base_unit && p.base_unit !== q.base_unit) continue;
    if (strict && !(p.match && p.match === q.match) && q._h && !p._c.has(q._h)) continue;
    let s = similarity(p._c, q._c);
    if (p.match && p.match === q.match) s = 2;
    if (p.brand && q.brand && norm(p.brand) === norm(q.brand)) s += 0.15;
    if (s >= min) out.push({ q, s: s + packScore(p, q), base: s });
  }
  // gleicher Barcode = genau dasselbe Produkt (bei selbst gescannten Preisen)
  if (p.ean) for (const q of products) if (q.shop === shop && q !== p && sameEAN(p, q) && !q._expired) {
    const o = out.find((r) => r.q === q); if (o) { o.s = o.base = 3; } else out.push({ q, s: 3, base: 3 });
  }
  return out.sort((a, b) => b.s - a.s || (a.q.unit_price ?? a.q.price) - (b.q.unit_price ?? b.q.price));
}

// ---- Im Korb selbst wählen, welches Produkt in einem Shop passt ------------------
// Jede Auswahl wird gemerkt (auf diesem Gerät und, mit Schlüssel, auf GitHub für alle Geräte),
// so wird der Abgleich mit der Zeit immer genauer.
const MATCH_KEY = "praisfuuss-zuordnung", MATCH_PENDING = "praisfuuss-zuordnung-offen";
let serverMatches = {};
const loadJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const learnedPick = (p, shop) => { const k = `${p.id}>${shop}`; const local = loadJSON(MATCH_KEY, {}); return k in local ? local[k] : serverMatches[k]; };

function learnPick(p, shop, v) {
  const local = loadJSON(MATCH_KEY, {}), pending = loadJSON(MATCH_PENDING, []);
  const today = todayISO();
  const set = (von, sh, nach) => { if (nach == null) delete local[`${von}>${sh}`]; else local[`${von}>${sh}`] = nach; pending.push({ von, shop: sh, nach: nach ?? "", datum: today }); };
  set(p.id, shop, v);
  const q = v && v !== "none" ? byId().get(v) : null;
  if (q && q.shop !== p.shop) set(q.id, p.shop, p.id); // gilt auch umgekehrt
  localStorage.setItem(MATCH_KEY, JSON.stringify(local));
  localStorage.setItem(MATCH_PENDING, JSON.stringify(pending));
  syncMatches().catch(() => {});
}

async function syncMatches() {
  const pending = loadJSON(MATCH_PENDING, []);
  if (!pending.length || !localStorage.getItem(GH_KEY)) return 0;
  const csvq = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const text = "von,shop,nach,datum\n" + pending.map((x) => [x.von, x.shop, x.nach, x.datum].map(csvq).join(",")).join("\n") + "\n";
  await pushFile(newFileName().replace("config/preise/", "config/zuordnung/"), text, `Zuordnung gelernt (${pending.length})`);
  localStorage.setItem(MATCH_PENDING, "[]");
  return pending.length;
}
function openPicker(i, shop) {
  const list = loadList(), it = list[i]; if (!it) return;
  const p = byId().get(it.id); if (!p) return;
  const d = $("picker");
  $("pickTitle").innerHTML = `${esc(p.name)} <small>${esc(p.sales_unit || "")}</small> bei ${esc(shopLabel(shop))}`;
  $("pickQ").value = "";
  const cur = equivalentIn(p, shop, it);
  const draw = () => {
    const words = $("pickQ").value.trim().split(/[\s\-–/]+/).filter(Boolean).map(variants);
    let cands;
    if (words.length) cands = products.filter((q) => q.shop === shop && !q._expired && words.every((vs) => vs.some((v) => hit(q, v)))).slice(0, 40).map((q) => ({ q, s: 0 }));
    else { cands = candidatesIn(p, shop, 0.25, false).slice(0, 12); }
    $("pickList").innerHTML = cands.length ? cands.map(({ q }) => `<li class="item small${cur?.q === q ? " chosen" : ""}" data-pick="${esc(q.id)}" style="--c:${shopColor(q.shop)}">
        ${q.image ? `<img loading="lazy" src="${esc(q.image)}" alt="">` : `<div class="noimg"></div>`}
        <div><div class="name">${esc(q.name)}</div><div class="brand">${esc([q.brand, q.sales_unit].filter(Boolean).join(" · "))}</div>
          ${q.url.startsWith("http") ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">ansehen ↗</a>` : ""}</div>
        <div class="price"><b>${eur(q.price)}</b>${q.unit_price != null ? `<span class="up">${eur(q.unit_price)} / ${esc(q.base_unit)}</span>` : ""}
          <small>für deine Menge: ${eur(costFor(p, q) * it.qty)}</small></div></li>`).join("")
      : `<p class="hint">Nichts gefunden. Suche oben nach einem anderen Wort (z. B. auf Französisch).</p>`;
  };
  $("pickQ").oninput = draw;
  const save = (v) => { const l = loadList(); (l[i].pick ||= {}); v == null ? delete l[i].pick[shop] : (l[i].pick[shop] = v); saveList(l); learnPick(p, shop, v); d.close(); renderList(); };
  $("pickList").onclick = (e) => { if (e.target.closest("a")) return; const li = e.target.closest("[data-pick]"); if (li) save(li.dataset.pick); };
  $("pickNone").onclick = () => save("none");
  $("pickAuto").onclick = () => save(null);
  $("pickClose").onclick = () => d.close();
  draw();
  d.showModal();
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
    return { it, p, cells: shops.map((s) => { if (!p) return null; const e = equivalentIn(p, s, it); return e && { ...e, cost: costFor(p, e.q) * it.qty }; }) };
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
          ${cells.map((c, j) => c ? `<td class="pickable ${c.cost === min ? "cheap" : ""}${(c.base ?? c.s) < 0.6 ? " approx" : ""}" data-cell="${i}" data-shop="${esc(shops[j])}" title="Antippen: anderes Produkt wählen"><b>${eur(c.cost)}</b><small>${c.q === p ? "Original" : esc(c.q.name)}${c.picked ? " ✓" : (c.base ?? c.s) < 0.6 ? " (ähnlich?)" : ""}</small>${c.q !== p && !sameSize(p, c.q) ? `<small class="size">${sameEach(p, c.q) ? "andere Packung" : "andere Größe"}: ${esc(sizeLabel(c.q) || c.q.sales_unit || "")}</small>` : ""}<small class="chg">ändern</small></td>`
            : `<td class="na pickable" data-cell="${i}" data-shop="${esc(shops[j])}" title="Antippen: Produkt wählen">${it.pick?.[shops[j]] === "none" ? "gibt's nicht" : "–"}<small class="chg">wählen</small></td>`).join("")}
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
    let cs = cells.map((c, j) => c && { ...c, shop: shops[j] }).filter(Boolean);
    if (!cs.length) { missing.push(p ? p.name : it.name); return; }
    if (cs.some((c) => (c.base ?? c.s) >= 0.6)) cs = cs.filter((c) => (c.base ?? c.s) >= 0.6); // unsichere Treffer nur, wenn es nichts Besseres gibt
    const exact = (c) => c.q === p || c.picked || (c.base ?? c.s) >= 3 || (p && sameEach(p, c.q) && variantOf(p) === variantOf(c.q) && (!p.brand || !c.q.brand || sameBrand(p, c.q)));
    if (cs.some(exact)) cs = cs.filter(exact); // gleiche Größe und Sorte vor billigerem Literpreis in anderer Größe
    const b = cs.reduce((x, y) => (y.cost < x.cost ? y : x));
    const orig = cs.find((c) => c.q === p);
    original += orig ? orig.cost : b.cost;
    total += b.cost;
    const c = countryOf({ shop: b.shop });
    ((plan[c] ||= {})[b.shop] ||= []).push({ q: b.q, qty: it.qty, cost: b.cost, approx: (b.base ?? b.s) < 0.6 });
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
  const bp = bestPlan(rows, shops), done = loadDone();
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
        <ul>${items.map((x) => `<li class="${done.has(x.q.id) ? "done" : ""}"><label><input type="checkbox" data-done="${esc(x.q.id)}"${done.has(x.q.id) ? " checked" : ""}> ${x.qty} × ${esc(x.q.name)}${x.q.sales_unit ? ` <small>${esc(x.q.sales_unit)}</small>` : ""}${x.approx ? ` <small>(ähnlich)</small>` : ""}</label><span>${eur(x.cost)}</span></li>`).join("")}</ul></div>`).join("")}
    </div>`).join("")}
    ${bp.missing.length ? `<p class="hint">Nirgends gefunden: ${esc(bp.missing.join(", "))}</p>` : ""}
    <p class="hint">Preise ohne Gewähr. Fahrtkosten sind nicht eingerechnet.</p>
  </section>`;
}

// ---- Korb vom Computer aufs Handy (QR-Code) -------------------------------
const DONE_KEY = "praisfuuss-abgehakt";
const loadDone = () => { try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY)) || []); } catch { return new Set(); } };
const b64u = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

/** Link, der den ganzen Korb enthält (Produkt-Nummern, Anzahl, abgehakt; eigene Preise komplett). */
function basketLink() {
  const list = loadList();
  const own = loadOwn().filter((o) => list.some((it) => it.id === o.id))
    .map(({ synced, ...o }) => o);
  const data = { k: list.map((it) => [it.id, it.qty, it.name, it.shop, ...(it.pick ? [it.pick] : [])]), d: [...loadDone()] };
  if (own.length) data.o = own;
  return `${location.origin}${location.pathname}#korb=${b64u(JSON.stringify(data))}`;
}

function showQR() {
  const box = $("qrBox");
  if (!box.hidden) { box.hidden = true; return; }
  if (!loadList().length) { box.hidden = false; box.innerHTML = `<p class="hint">Der Korb ist noch leer.</p>`; return; }
  const url = basketLink();
  let svg = "";
  try { const qr = qrcode(0, "L"); qr.addData(url); qr.make(); svg = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true }); }
  catch { svg = `<p class="hint">Der Korb ist zu groß für einen QR-Code. Nimm den Link unten.</p>`; }
  box.hidden = false;
  box.innerHTML = `<div class="qr">${svg}</div>
    <p>Mit der Handy-Kamera scannen: Der Korb und die günstigste Einkaufsliste öffnen sich dort, zum Abhaken im Laden.</p>
    <button type="button" id="copyLink" class="ghost">Link kopieren</button>`;
  $("copyLink").onclick = async () => { try { await navigator.clipboard.writeText(url); $("copyLink").textContent = "Kopiert ✓"; } catch { prompt("Link:", url); } };
}

/** Beim Öffnen eines Korb-Links: Korb übernehmen (der alte lässt sich zurückholen). */
function importBasket() {
  const m = location.hash.match(/^#korb=([\w-]+)/); if (!m) return;
  let data; try { data = JSON.parse(unb64u(m[1])); } catch { return; }
  window.history.replaceState(null, "", location.pathname + location.search);
  const before = { list: localStorage.getItem(LIST_KEY), done: localStorage.getItem(DONE_KEY) };
  if (data.o?.length) {
    const own = loadOwn(), have = new Set(own.map((o) => o.url));
    data.o.filter((o) => !have.has(o.url)).forEach((o) => { own.push({ ...o, synced: true }); addProduct(o); activeShops.add(o.shop); });
    localStorage.setItem(OWN_KEY, JSON.stringify(own));
  }
  saveList((data.k || []).map(([id, qty, name, shop, pick]) => ({ id, qty, name, shop, ...(pick ? { pick } : {}) })));
  localStorage.setItem(DONE_KEY, JSON.stringify(data.d || []));
  const note = $("importNote");
  note.hidden = false;
  note.innerHTML = `✓ Einkaufsliste vom anderen Gerät übernommen (${data.k.length} Produkte). <button type="button" class="linkbtn" id="undoImport">Rückgängig</button>`;
  $("undoImport").onclick = () => {
    before.list ? localStorage.setItem(LIST_KEY, before.list) : localStorage.removeItem(LIST_KEY);
    before.done ? localStorage.setItem(DONE_KEY, before.done) : localStorage.removeItem(DONE_KEY);
    note.hidden = true; renderList();
  };
  $("liste").open = true;
  setTimeout(() => $("plan")?.scrollIntoView({ behavior: "smooth" }), 300);
}

function initList() {
  $("toPhone").addEventListener("click", showQR);
  $("listTable").addEventListener("change", (e) => {
    const k = e.target.dataset.done; if (k == null) return;
    const done = loadDone(); e.target.checked ? done.add(k) : done.delete(k);
    localStorage.setItem(DONE_KEY, JSON.stringify([...done]));
    e.target.closest("li").classList.toggle("done", e.target.checked);
  });
  $("listTable").addEventListener("click", async (e) => {
    if (e.target.id === "printPlan") { document.body.classList.add("print-plan"); window.print(); setTimeout(() => document.body.classList.remove("print-plan"), 500); }
    if (e.target.id === "sharePlan") {
      const text = planText(bestPlanHTML.last);
      if (navigator.share) { try { await navigator.share({ title: "Meine Einkaufsliste", text }); } catch {} }
      else { await navigator.clipboard.writeText(text); e.target.textContent = "Kopiert ✓"; }
    }
  });
  $("results").addEventListener("click", (e) => {
    if (e.target.id === "mineOff") { $("onlyMine").checked = false; shown = PAGE; update(); return; }
    const dl = e.target.closest("[data-del-own]");
    if (dl) { e.stopPropagation(); const p = products[+dl.dataset.delOwn]; if (p && confirm(`„${p.name}“ bei ${SHOPS[p.shop] || p.shop} löschen?`)) deleteOwn(p); return; }
    const ed = e.target.closest(".edit");
    if (ed) { e.stopPropagation(); const p = products[+ed.dataset.pid]; if (p) editOwn(p); return; }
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
    const td = e.target.closest("td[data-cell]");
    if (td) { openPicker(+td.dataset.cell, td.dataset.shop); return; }
  });
  $("listTable").addEventListener("click", (e) => {
    const i = e.target.dataset.del; if (i == null) return;
    const list = loadList(); list.splice(+i, 1); saveList(list); renderList();
  });
  $("clearList").addEventListener("click", () => { saveList([]); localStorage.removeItem(DONE_KEY); $("qrBox").hidden = true; renderList(); });
  renderList();
}

// ---- Preise im Laden selbst erfassen ---------------------------------------
const OWN_KEY = "praisfuuss-eigene-preise";
const OWN_SHOPS = { cactus_lu: "Cactus", delhaize_lu: "Delhaize", grandfrais_lu: "Grand Frais", grandfrais_fr: "Grand Frais", grandfrais_be: "Grand Frais", lidl_lu: "Lidl", auchan_lu: "Auchan", aldi_lu: "ALDI",
  dm_de: "dm", aldi_nord_de: "ALDI Nord", aldi_sued_de: "ALDI SÜD", rewe_de: "REWE", edeka_de: "EDEKA", kaufland_de: "Kaufland", lidl_de: "Lidl", norma_de: "NORMA",
  auchan_fr: "Auchan", carrefour_fr: "Carrefour", leclerc_fr: "E.Leclerc", cora_fr: "Cora", lidl_fr: "Lidl",
  delhaize_be: "Delhaize", colruyt_be: "Colruyt", aldi_be: "ALDI", lidl_be: "Lidl" };
Object.entries(OWN_SHOPS).forEach(([k, v]) => SHOPS[k] = SHOPS[k] || v);
const loadOwn = () => { try { return JSON.parse(localStorage.getItem(OWN_KEY)) || []; } catch { return []; } };

/** Einmalig: Cactus-Preise, die bis 17.12.2026 erfasst wurden, sind Angebote bis 24.12.2026 (Prospektwoche). */
function migrateOwn() {
  if (localStorage.getItem("praisfuuss-umstellung-1")) return;
  const own = loadOwn();
  own.forEach((x) => {
    const d = x.entered || (String(x.promo || "").match(/(\d{2})\.(\d{2})\.(\d{4})/) || []).slice(1).reverse().join("-");
    if (x.regular_price == null && x.offer_price == null) {
      x.entered = d;
      if (x.shop === "cactus_lu" && d && d <= "2026-12-17") { x.offer_price = x.price; x.valid_until = "2026-12-24"; }
      else x.regular_price = x.price;
      x.synced = false; // mit den neuen Angaben noch einmal auf GitHub sichern
    }
  });
  localStorage.setItem(OWN_KEY, JSON.stringify(own));
  localStorage.setItem("praisfuuss-umstellung-1", "1");
}

/** "500 g", "6 x 1 l", "1,5kg", "75 cl", "10 Stück" -> Menge in kg / l / Stück. */
function parseQty(t) {
  const m = norm(t).replace(",", ".").match(/(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(kg|g|l|cl|ml|stuck|stk|st|pieces?|pce|x)?\b/);
  if (!m) return null;
  const n = (+m[1] || 1) * +m[2];
  const f = { kg: ["kg", 1], g: ["kg", 1000], l: ["l", 1], cl: ["l", 100], ml: ["l", 1000] }[m[3]] || ["Stück", 1];
  return { amount: n / f[1], unit: f[0] };
}

const UNTIL_KEY = "praisfuuss-gueltig-bis"; // je Laden zuletzt eingetragenes „gültig bis“
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const num = (v) => { const n = parseFloat(String(v || "").replace(",", ".")); return n > 0 ? n : undefined; };
const fmtNum = (n) => n == null ? "" : String(n).replace(".", ",");

/** Zuletzt für diesen Laden eingetragenes „gültig bis“ vorschlagen (z. B. Cactus-Prospekt gilt eine Woche). */
function prefillUntil(f) {
  let m = {}; try { m = JSON.parse(localStorage.getItem(UNTIL_KEY)) || {}; } catch {}
  const d = m[f.shop.value];
  f.until.value = d && d >= todayISO() ? d : "";
}

function openEntry(prefill = {}) {
  const d = $("entry");
  const f = d.querySelector("form");
  f.reset();
  delete f.dataset.edit; delete f.dataset.image; delete f.dataset.match;
  const last = localStorage.getItem("praisfuuss-letzter-laden");
  if (last) f.shop.value = last;
  prefillUntil(f);
  Object.entries(prefill).forEach(([k, v]) => f[k] && (f[k].value = v ?? ""));
  $("entry").querySelector("h2").textContent = prefill.name ? "Preis ändern" : "Preis im Laden erfassen";
  $("entryMsg").textContent = "";
  $("suggest").hidden = true;
  f.dispatchEvent(new Event("input"));
  d.showModal();
}

/** Eigenen Preis löschen (auch auf GitHub, über eine Lösch-Zeile). */
function deleteOwn(p) {
  const own = loadOwn().filter((o) => o.url !== p.url);
  const { _i, _c, _h, _s, _country, _own, _old, _expired, _offer, _note, _pack, _var, ...rest } = p;
  own.push({ ...rest, deleted: true, synced: false });
  localStorage.setItem(OWN_KEY, JSON.stringify(own));
  p._expired = true; p.deleted = true;
  products.forEach((x) => { if (x._old) { x._old = false; x._expired = !!applyOffer(x)._expired; } });
  markSuperseded(); update(); renderList();
  syncOwn().catch(() => {});
}

/** Eigenen Preis zum Ändern öffnen (z. B. Angebot verlängern oder Standardpreis nachtragen). */
function editOwn(p) {
  openEntry({ shop: p.shop, ean: p.ean, name: p.name, brand: p.brand, qty: p.sales_unit,
    regular: fmtNum(p.regular_price), offer: fmtNum(p.offer_price), until: p.offer_price != null ? p.valid_until || "" : "" });
  const f = $("entry").querySelector("form");
  f.dataset.edit = p.url;
  if (p.image) f.dataset.image = p.image;
  if (p.match) f.dataset.match = p.match;
}

function saveEntry(e) {
  e.preventDefault();
  const f = e.target;
  const regular = num(f.regular.value), offer = num(f.offer.value);
  if (!f.name.value.trim() || !(regular || offer)) { $("entryMsg").textContent = "Bitte Produkt und einen Preis (Standard- oder Angebotspreis) eintragen."; return; }
  if (f.until.value && !offer) { $("entryMsg").textContent = "„Gültig bis“ gehört zum Angebotspreis: bitte den Angebotspreis eintragen."; return; }
  const today = todayISO();
  const shop = f.shop.value;
  const url = f.dataset.edit || "eigen:" + Date.now();
  const x = {
    id: "own-" + url.slice(6), shop, country: shop.split("_").pop().toUpperCase(),
    name: f.name.value.trim(), brand: f.brand.value.trim(), sales_unit: f.qty.value.trim(),
    price: offer || regular, regular_price: regular, offer_price: offer, valid_until: offer ? f.until.value || undefined : undefined,
    entered: today, ean: f.ean.value.trim(), image: f.dataset.image, match: f.dataset.match, url,
  };
  const own = loadOwn().filter((o) => o.url !== url); own.push(x); localStorage.setItem(OWN_KEY, JSON.stringify(own));
  localStorage.setItem("praisfuuss-letzter-laden", shop);
  if (offer && x.valid_until) {
    let m = {}; try { m = JSON.parse(localStorage.getItem(UNTIL_KEY)) || {}; } catch {}
    m[shop] = x.valid_until; localStorage.setItem(UNTIL_KEY, JSON.stringify(m));
  }
  const old = products.find((p) => p.url === url);
  if (old) { const prod = makeProd(x, old._i); products[old._i] = prod; indexProd(prod); } else addProduct(x);
  products.forEach((p) => { if (p._old) { p._old = false; p._expired = !!applyOffer(p)._expired; } });
  markSuperseded();
  activeShops.add(shop); // neuer Laden soll sofort sichtbar sein
  VOCAB_SET.add(norm(x.name));
  $("q").value = x.name; // gleich anzeigen
  renderShopBar(); shown = PAGE; update(); renderList();
  const done = f.dataset.edit ? "Geändert ✓" : "Gespeichert ✓";
  if (localStorage.getItem(GH_KEY)) {
    $("entryMsg").textContent = done + " – wird auf GitHub gespeichert …";
    syncOwn().then((n) => { $("entryMsg").textContent = `${done} und auf GitHub gesichert${n > 1 ? ` (${n} Preise)` : ""}. In ein paar Minuten steht er für alle Geräte auf der Seite.`; })
      .catch((err) => { $("entryMsg").textContent = `${done} auf diesem Handy. GitHub ging nicht (${err.message}), wird beim nächsten Mal erneut versucht.`; });
  } else {
    $("entryMsg").innerHTML = `${done} (auf diesem Handy). <a href="${githubLink([x])}" target="_blank" rel="noopener">Auf GitHub speichern ↗</a> · Tipp: unten „Automatisch auf GitHub speichern“ einrichten.`;
  }
  ["name", "brand", "regular", "offer", "qty", "ean"].forEach((k) => (f[k].value = ""));
  delete f.dataset.edit; delete f.dataset.image; delete f.dataset.match;
  $("entry").querySelector("h2").textContent = "Preis im Laden erfassen";
  f.dispatchEvent(new Event("input"));
}

/** Beim Tippen vorhandene Produkte vorschlagen; Auswahl übernimmt Name, Marke, Menge, Bild. */
function suggestProducts(f) {
  const box = $("suggest");
  const words = norm(f.name.value).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length || words.join("").length < 3) { box.hidden = true; return; }
  const shop = f.shop.value, seen = new Set(), list = [];
  const cands = products.filter((p) => !p._expired && words.every((w) => p._s.includes(" " + w) || (w.length >= 4 && p._s.includes(w))));
  const whole = (p) => words.filter((w) => new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`).test(p._s)).length;
  cands.sort((a, b) => (b.shop === shop) - (a.shop === shop) || whole(b) - whole(a) || !!b.image - !!a.image || a.name.length - b.name.length);
  for (const p of cands) {
    const k = norm(p.name + "|" + (p.sales_unit || "")); if (seen.has(k)) continue;
    seen.add(k); list.push(p); if (list.length >= 6) break;
  }
  suggestProducts.list = list;
  box.hidden = !list.length;
  box.innerHTML = list.map((p, i) => `<button type="button" data-s="${i}">${p.image ? `<img src="${esc(p.image)}" alt="">` : `<span class="noimg"></span>`}
    <span><b>${esc(p.name)}</b><small>${esc([p.brand, p.sales_unit].filter(Boolean).join(" · "))}</small><small>${esc(shopLabel(p.shop))} · ${eur(p.price)}</small></span></button>`).join("");
}

function pickSuggestion(f, p) {
  f.name.value = p.name; f.brand.value = p.brand || ""; f.qty.value = p.sales_unit || "";
  if (p.ean && !f.ean.value) f.ean.value = p.ean;
  if (p.image) f.dataset.image = p.image; else delete f.dataset.image;
  if (p.match) f.dataset.match = p.match; else delete f.dataset.match;
  $("suggest").hidden = true;
  f.dispatchEvent(new Event("input"));
  f.regular.focus();
}

/** Link auf GitHub, der eine CSV-Datei mit den Preisen vorbereitet: dort nur noch "Commit" drücken. */
const GH_KEY = "praisfuuss-github-schluessel";
const ghRepo = () => ({ owner: location.hostname.split(".")[0], repo: location.pathname.split("/").filter(Boolean)[0] || "Praisfuuss" });

function toCSV(rows) {
  const csvq = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "shop,produkt,marke,preis,menge,grundpreis,datum,link,ean,standardpreis,angebotspreis,gueltig_bis,bild,match,geloescht\n" + rows.map((x) =>
    [x.shop, x.name, x.brand, fmtNum(x.offer_price ?? x.regular_price ?? x.price), x.sales_unit, "",
     x.entered || "", x.url, x.ean, fmtNum(x.regular_price), fmtNum(x.offer_price), x.valid_until || "",
     x.image || "", x.match || "", x.deleted ? "ja" : ""].map(csvq).join(",")).join("\n") + "\n";
}

const newFileName = () => `config/preise/${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}-${Math.random().toString(36).slice(2, 6)}.csv`;

function githubLink(rows) {
  const { owner, repo } = ghRepo();
  return `https://github.com/${owner}/${repo}/new/main?filename=${encodeURIComponent(newFileName())}&value=${encodeURIComponent(toCSV(rows))}`;
}

/** Speichert Preise direkt im GitHub-Repo (mit dem Schlüssel, der nur auf diesem Gerät liegt). */
async function pushToGitHub(rows) {
  if (!rows.length) return false;
  return pushFile(newFileName(), toCSV(rows), `Preise erfasst: ${rows.map((x) => x.name).join(", ").slice(0, 60)}`);
}

async function pushFile(path, text, message) {
  const token = localStorage.getItem(GH_KEY);
  if (!token) return false;
  const { owner, repo } = ghRepo();
  const bytes = new TextEncoder().encode(text);
  let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
  const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    body: JSON.stringify({ message, content: btoa(bin) }),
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

// ---- Barcode-Scanner (iPhone und Android) -----------------------------------
// Nutzt die eingebaute Barcode-Erkennung, wo es sie gibt (Chrome auf Android),
// sonst die Bibliothek ZXing (läuft überall, auch in Safari auf dem iPhone).
let zxingLoad;
const loadZXing = () => zxingLoad ||= new Promise((ok, fail) => {
  const sc = document.createElement("script"); sc.src = "vendor/zxing.min.js";
  sc.onload = () => ok(window.ZXing); sc.onerror = () => { zxingLoad = null; fail(new Error("Scanner konnte nicht geladen werden")); };
  document.head.appendChild(sc);
});

async function nativeDetector() {
  if (!("BarcodeDetector" in window)) return null;
  try {
    const f = await BarcodeDetector.getSupportedFormats();
    if (!f.includes("ean_13")) return null;
    const det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
    return (video) => det.detect(video).then((c) => c[0]?.rawValue || null);
  } catch { return null; }
}

async function zxingDetector() {
  const Z = await loadZXing();
  const reader = new Z.MultiFormatReader();
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
    // mittlerer Streifen genügt (dort ist die rote Linie) und geht schneller
    const cw = Math.min(w, 960), ch = Math.round(cw * 0.5), sw = w, sh = Math.round(w * 0.5);
    canvas.width = cw; canvas.height = ch;
    ctx.drawImage(video, 0, Math.max(0, (h - sh) / 2), sw, Math.min(sh, h), 0, 0, cw, ch);
    try { return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)))).getText(); }
    catch { return null; } finally { reader.reset(); }
  };
}

/** Öffnet die Kamera und liefert den ersten Barcode (oder null bei Abbruch). */
async function scanCode() {
  const d = $("scanner"), video = $("scanVideo"), msg = $("scanMsg");
  if (!navigator.mediaDevices?.getUserMedia) { alertScan("Dieser Browser erlaubt keine Kamera. Öffne die Seite in Safari oder Chrome (nicht in einer App wie Instagram/Facebook)."); return null; }
  msg.textContent = "Kamera wird gestartet …";
  d.showModal();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    msg.textContent = e.name === "NotAllowedError" ? "Kamera nicht erlaubt. Bitte in den Einstellungen des Browsers die Kamera für diese Seite erlauben." : "Kamera nicht verfügbar (" + e.name + ").";
    return null;
  }
  let done = false;
  const stop = () => { done = true; stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
  try {
    video.srcObject = stream; video.setAttribute("playsinline", ""); video.muted = true;
    await video.play();
    msg.textContent = "Barcode in die rote Linie halten …";
    const detect = (await nativeDetector()) || (await zxingDetector());
    return await new Promise((resolve) => {
      $("scanCancel").onclick = () => { stop(); d.close(); resolve(null); };
      d.oncancel = () => { stop(); resolve(null); };
      const tick = async () => {
        if (done) return;
        const code = await detect(video).catch(() => null);
        if (code && /^\d{8,14}$/.test(code)) { navigator.vibrate?.(80); stop(); d.close(); resolve(code); return; }
        setTimeout(tick, 120);
      };
      tick();
    });
  } catch (e) { stop(); msg.textContent = e.message; return null; }
}
function alertScan(text) { $("scanMsg").textContent = text; $("scanner").showModal(); $("scanCancel").onclick = () => $("scanner").close(); }

/** Produktdaten zu einem Barcode: zuerst in unseren Daten, sonst bei Open Food Facts (freie Datenbank). */
async function lookupEAN(ean) {
  const known = products.find((x) => x.ean && x.ean.replace(/^0+/, "") === ean.replace(/^0+/, "") && !x._expired);
  if (known) return { name: known.name, brand: known.brand, qty: known.sales_unit, image: known.image, match: known.match, source: "" };
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${ean}.json?fields=product_name,product_name_fr,product_name_de,generic_name,brands,quantity,image_front_small_url`);
    const j = await r.json();
    if (j.status !== 1 || !j.product) return null;
    const p = j.product;
    const name = p.product_name_fr || p.product_name || p.product_name_de || p.generic_name;
    if (!name) return null;
    return { name, brand: (p.brands || "").split(",")[0].trim(), qty: p.quantity || "", image: p.image_front_small_url || "", source: "Open Food Facts" };
  } catch { return null; }
}

async function scanBarcode() {
  const f = $("entry").querySelector("form");
  const code = await scanCode(); if (!code) return;
  f.ean.value = code;
  $("entryMsg").textContent = `Barcode ${code} gelesen, suche Produkt …`;
  const info = await lookupEAN(code);
  if (info) {
    f.name.value ||= info.name; f.brand.value ||= info.brand || ""; f.qty.value ||= info.qty || "";
    if (info.image) f.dataset.image = info.image;
    if (info.match) f.dataset.match = info.match;
    f.dispatchEvent(new Event("input"));
  }
  $("entryMsg").textContent = info ? `Erkannt: ${info.name}${info.source ? ` (aus ${info.source})` : ""}. Jetzt nur noch den Preis eintragen.` : `Barcode ${code} gelesen. Das Produkt kenne ich noch nicht, bitte den Namen eintippen.`;
  const seen = products.filter((p) => p._own && sameEAN({ ean: code }, p)).sort((a, b) => (b.entered || "").localeCompare(a.entered || ""));
  if (seen.length) {
    const best = seen.filter((p) => !p._old).reduce((a, b) => (b.price < a.price ? b : a), seen[0]);
    $("entryMsg").textContent += ` 📡 Zuletzt ${eur(seen[0].price)} bei ${shopLabel(seen[0].shop)} am ${deDate(seen[0].entered)}; am günstigsten ${eur(best.price)} bei ${shopLabel(best.shop)}.`;
  }
  (info ? f.regular : f.name).focus();
}

/** Ältere eigene Preise desselben Produkts im selben Laden nur noch als Verlauf (nicht doppelt in der Suche). */
function markSuperseded() {
  const groups = new Map();
  for (const p of products) {
    if (!p._own || p.deleted) continue;
    const k = p.shop + "|" + (p.ean ? p.ean.replace(/^0+/, "") : norm(p.name) + "|" + norm(p.sales_unit || ""));
    (groups.get(k) || groups.set(k, []).get(k)).push(p);
  }
  for (const g of groups.values()) {
    g.sort((a, b) => (a.entered || "").localeCompare(b.entered || "") || String(a.url).localeCompare(String(b.url), "de", { numeric: true }));
    g.forEach((p, i) => { if (i < g.length - 1) { p._old = true; p._expired = true; } });
  }
}

/** Preisradar zu einem Barcode: alle selbst erfassten Preise (Verlauf je Laden) und passende Online-Preise. */
function radarHTML(ean, info) {
  const own = products.filter((p) => p._own && sameEAN({ ean }, p));
  const ref = [...own].sort((a, b) => (b.entered || "").localeCompare(a.entered || ""))[0];
  const rows = [];
  const byShop = {};
  own.forEach((p) => (byShop[p.shop] ||= []).push(p));
  for (const [shop, list] of Object.entries(byShop)) {
    list.sort((a, b) => (a.entered || "").localeCompare(b.entered || ""));
    const last = list[list.length - 1];
    rows.push({ shop, q: last, price: last.price, cost: ref ? costFor(ref, last) : last.price, date: last.entered,
      hist: list.map((x) => `${deDate(x.entered).slice(0, 6)} ${eur(x.offer_price ?? x.regular_price ?? x.price)}${x.offer_price != null ? "🏷️" : ""}`), own: true });
  }
  if (ref) {
    const shops = [...new Set(products.filter((x) => !x._own).map((x) => x.shop))];
    for (const shop of shops) {
      const e = equivalentIn(ref, shop); if (!e || e.q._own) continue;
      if ((e.base ?? e.s) < 0.6 || !sameEach(ref, e.q) || variantOf(ref) !== variantOf(e.q) || !sameBrand(ref, e.q)) continue;
      const h = priceHistory[e.q.id] || [];
      rows.push({ shop, q: e.q, price: e.q.price, cost: costFor(ref, e.q), date: "", hist: h.slice(-3).map(([t, v]) => `${t.slice(5).split("-").reverse().join(".")}. ${eur(v)}`), own: false });
    }
  }
  if (!rows.length) return "";
  rows.sort((a, b) => a.cost - b.cost);
  const lastScan = own.length ? own.reduce((a, b) => ((b.entered || "") > (a.entered || "") ? b : a)) : null;
  const best = rows[0];
  return `<div class="radar-head">📡 Preisradar: ${esc((ref || info).name)} <small>${esc(ref?.sales_unit || info?.qty || "")} · Barcode ${esc(ean)}</small></div>
    ${lastScan ? `<p>Zuletzt erfasst: <b>${eur(lastScan.price)}</b> bei ${esc(shopLabel(lastScan.shop))} am ${deDate(lastScan.entered)}</p>` : ""}
    <p>Am günstigsten: <b>${eur(best.cost)}</b> bei ${esc(shopLabel(best.shop))}${best.own ? ` (selbst erfasst am ${deDate(best.date)})` : " (online)"}</p>
    <table class="radar"><tbody>${rows.map((r) => `<tr class="${r === best ? "cheap" : ""}${r.own ? " own" : ""}"><td>${esc(shopLabel(r.shop))}<small>${r.own ? "selbst erfasst" : esc(r.q.name + " " + (r.q.sales_unit || ""))}</small></td>
      <td><b>${eur(r.cost)}</b>${Math.abs(r.cost - r.price) > 0.005 ? `<small>Packung ${eur(r.price)}</small>` : ""}</td><td><small>${esc(r.hist.join(" → "))}</small></td></tr>`).join("")}</tbody></table>
    ${!own.length ? `<p class="hint">Noch kein eigener Preis mit diesem Barcode. Wenn du ihn im Laden erfasst, wächst der Radar mit jedem Scan.</p>` : ""}`;
}

function showRadar(ean, info) {
  const el = $("radar"), html = radarHTML(ean, info);
  el.hidden = !html; el.innerHTML = html + `<button type="button" class="linkbtn" id="closeRadar">schließen</button>`;
  if (html) { $("closeRadar").onclick = () => (el.hidden = true); el.scrollIntoView({ behavior: "smooth", block: "start" }); }
}

/** Scan-Knopf in der Suche: Produkt per Barcode finden. */
async function scanSearch() {
  const code = await scanCode(); if (!code) return;
  $("status").textContent = `Barcode ${code} gelesen, suche …`;
  const info = await lookupEAN(code);
  if (!info) {
    $("status").innerHTML = `Barcode ${esc(code)}: Produkt unbekannt. <button type="button" class="linkbtn" id="scanToEntry">Preis dafür erfassen</button>`;
    $("scanToEntry").onclick = () => openEntry({ ean: code });
    return;
  }
  // erst den ganzen Namen versuchen, dann ohne Marke, dann das erste Wort
  const brandWords = new Set(norm(info.brand).split(/\W+/).filter(Boolean));
  const noBrand = info.name.split(/\s+/).filter((w) => !brandWords.has(norm(w))).join(" ");
  const tries = [info.name, noBrand, noBrand.split(/\s+/).slice(0, 2).join(" "), noBrand.split(/\s+/)[0]].filter(Boolean);
  for (const t of tries) { $("q").value = t; shown = PAGE; update(); if (current.length) break; }
  $("status").innerHTML += ` · 📷 ${esc(info.name)}${info.brand ? ` (${esc(info.brand)})` : ""} <button type="button" class="linkbtn" id="scanToEntry">Preis dafür erfassen</button>`;
  $("scanToEntry").onclick = () => { openEntry({ ean: code, name: info.name, brand: info.brand, qty: info.qty }); const f = $("entry").querySelector("form"); if (info.image) f.dataset.image = info.image; };
  showRadar(code, info);
}

function initEntry() {
  const sel = $("entry").querySelector("[name=shop]");
  sel.innerHTML = Object.keys(COUNTRIES).map((c) => `<optgroup label="${COUNTRIES[c]}">${
    Object.entries(OWN_SHOPS).filter(([k]) => k.endsWith("_" + c.toLowerCase())).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</optgroup>`).join("");
  $("openEntry").addEventListener("click", () => openEntry());
  const f = $("entry").querySelector("form");
  const live = () => {
    const q = parseQty(f.qty.value), ok = q && q.amount && f.qty.value.trim();
    const per = (price) => `${eur(price / q.amount)} / ${q.unit}${q.unit === "kg" ? ` (${eur(price / q.amount / 10)} / 100 g)` : q.unit === "l" ? ` (${eur(price / q.amount / 10)} / 100 ml)` : ""}`;
    const r = num(f.regular.value), o = num(f.offer.value);
    $("unitLive").innerHTML = ok ? [r && `Standard: ${per(r)}`, o && `<span class="offer">Angebot: ${per(o)}</span>`].filter(Boolean).join("<br>") : "";
    $("untilInfo").textContent = o ? (f.until.value ? `Nach dem ${deDate(f.until.value)} gilt ${r ? "wieder der Standardpreis " + eur(r) : "das Angebot nicht mehr (Standardpreis eintragen, sonst wird es ausgeblendet)"}.` : "Ohne Datum gilt das Angebot, bis du es änderst.") : "";
  };
  f.addEventListener("input", live);
  f.name.addEventListener("input", () => { delete f.dataset.image; delete f.dataset.match; $("entryMsg").textContent = ""; suggestProducts(f); });
  f.name.addEventListener("focus", () => suggestProducts(f));
  $("suggest").addEventListener("click", (e) => {
    const b = e.target.closest("[data-s]"); if (b) pickSuggestion(f, suggestProducts.list[+b.dataset.s]);
  });
  f.shop.addEventListener("change", () => { prefillUntil(f); suggestProducts(f); });
  $("plus7").addEventListener("click", () => { f.until.value = addDays(todayISO(), 7); live(); });
  $("entry").querySelector("form").addEventListener("submit", saveEntry);
  $("scanBtn").addEventListener("click", scanBarcode);
  $("closeEntry").addEventListener("click", () => $("entry").close());
  $("scanSearch").addEventListener("click", scanSearch);
  const keyInput = $("ghKey");
  const showKeyState = () => { $("ghState").textContent = localStorage.getItem(GH_KEY) ? "✓ eingerichtet: Preise werden automatisch auf GitHub gespeichert." : "Noch nicht eingerichtet."; };
  showKeyState();
  $("saveKey").addEventListener("click", async () => {
    const v = keyInput.value.trim();
    if (!v) { localStorage.removeItem(GH_KEY); showKeyState(); update(); return; }
    const { owner, repo } = ghRepo();
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: { Authorization: `Bearer ${v}` } }).catch(() => null);
    if (!r || !r.ok || !(await r.json()).permissions?.push) { $("ghState").textContent = "Dieser Schlüssel hat kein Schreibrecht auf das Repo. Bitte prüfen."; return; }
    localStorage.setItem(GH_KEY, v); keyInput.value = ""; showKeyState(); update();
    syncOwn().then((n) => n && ($("ghState").textContent += ` ${n} gespeicherte Preise hochgeladen.`)).catch(() => {});
    syncMatches().catch(() => {});
  });
  $("exportOwn").addEventListener("click", () => {
    const own = loadOwn();
    if (!own.length) { $("entryMsg").textContent = "Noch keine eigenen Preise auf diesem Handy."; return; }
    window.open(githubLink(own), "_blank", "noopener");
  });
}

// ---- Web-App: auf den Home-Bildschirm, funktioniert auch ohne Netz --------
function initApp() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const hint = $("installHint");
  if (standalone || localStorage.getItem("praisfuuss-app-hinweis")) return;
  const close = `<button type="button" class="linkbtn" id="hideInstall">ausblenden</button>`;
  const later = () => $("hideInstall").onclick = () => { hint.hidden = true; localStorage.setItem("praisfuuss-app-hinweis", "1"); };
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
    hint.hidden = false;
    hint.innerHTML = `📲 Als App: in Safari unten auf <b>Teilen</b> ⬆️ tippen, dann <b>„Zum Home-Bildschirm“</b>. ${close}`; later();
  }
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    hint.hidden = false;
    hint.innerHTML = `<button type="button" class="linkbtn" id="doInstall">📲 Als App installieren</button> · ${close}`; later();
    $("doInstall").onclick = async () => { e.prompt(); await e.userChoice.catch(() => {}); hint.hidden = true; };
  });
}

initApp();
initEntry();
init();
