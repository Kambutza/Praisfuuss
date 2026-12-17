"use strict";

const SHOP_NAMES = { aldi_lu: "ALDI LU", norma_de: "NORMA DE", dm_de: "dm DE", cactus_lu: "Cactus LU" };
const PAGE = 60;
const $ = (id) => document.getElementById(id);
const eur = (n) => n == null ? "" : n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shopName = (s) => SHOP_NAMES[s] || s;
const shopColor = (s) => `var(--${SHOP_NAMES[s] ? s : "other"})`;

let products = [], priceHistory = {}, activeShops = new Set(), shown = PAGE, current = [];

async function load(path, fallback) {
  try { const r = await fetch(path, { cache: "no-cache" }); return r.ok ? await r.json() : fallback; }
  catch { return fallback; }
}

async function init() {
  const [p, h, meta, flyers] = await Promise.all([
    load("data/products.json", []), load("data/history.json", {}),
    load("data/meta.json", {}), load("data/flyers.json", []),
  ]);
  products = p.map((x) => ({ ...x, _s: norm([x.name, x.brand, x.category, x.sales_unit].join(" ")) }));
  priceHistory = h;
  const shops = [...new Set(products.map((x) => x.shop))].sort();
  shops.forEach((s) => activeShops.add(s));
  $("shops").innerHTML = shops.map((s) =>
    `<button class="chip" aria-pressed="true" data-shop="${esc(s)}"><span class="dot" style="background:${shopColor(s)}"></span>${esc(shopName(s))}</button>`).join("");
  renderFlyers(flyers);
  renderMeta(meta);

  const params = new URLSearchParams(location.search);
  if (params.get("q")) $("q").value = params.get("q");
  ["q", "sort", "onlyPromo"].forEach((id) => $(id).addEventListener("input", () => { shown = PAGE; update(); }));
  $("shops").addEventListener("click", (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    const s = b.dataset.shop, on = b.getAttribute("aria-pressed") === "true";
    b.setAttribute("aria-pressed", String(!on));
    on ? activeShops.delete(s) : activeShops.add(s);
    shown = PAGE; update();
  });
  $("more").addEventListener("click", () => { shown += PAGE; render(); });
  $("results").addEventListener("click", toggleDetail);
  update();
}

function update() {
  const words = norm($("q").value).split(/\s+/).filter(Boolean);
  const promo = $("onlyPromo").checked;
  const sort = $("sort").value;
  current = products.filter((p) =>
    activeShops.has(p.shop) && words.every((w) => p._s.includes(w)) &&
    (!promo || p.old_price || p.promo));
  const by = {
    unit: (a, b) => (a.unit_price ?? Infinity) - (b.unit_price ?? Infinity) || a.price - b.price,
    price: (a, b) => a.price - b.price,
    saving: (a, b) => saving(b) - saving(a),
    name: (a, b) => a.name.localeCompare(b.name, "de"),
  }[sort];
  current.sort(by);
  const u = new URL(location); words.length ? u.searchParams.set("q", $("q").value) : u.searchParams.delete("q");
  window.history.replaceState(null, "", u);
  renderSummary(words.length > 0);
  render();
}

const saving = (p) => p.old_price ? (p.old_price - p.price) / p.old_price : 0;

function renderSummary(active) {
  const el = $("summary");
  if (!active || !current.length) { el.hidden = true; return; }
  // günstigster Grundpreis pro Shop, getrennt nach Einheit (kg / l / Stück)
  const best = {};
  for (const p of current) {
    if (p.unit_price == null) continue;
    const k = p.shop + "|" + p.base_unit;
    if (!best[k] || p.unit_price < best[k].unit_price) best[k] = p;
  }
  const list = Object.values(best).sort((a, b) => a.base_unit.localeCompare(b.base_unit) || a.unit_price - b.unit_price);
  if (!list.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = list.slice(0, 6).map((p) =>
    `<div class="best" style="--c:${shopColor(p.shop)}"><small>Günstigster bei ${esc(shopName(p.shop))}</small>
      <b>${eur(p.unit_price)} / ${esc(p.base_unit)}</b><small>${esc(p.name)} ${esc(p.sales_unit || "")}</small></div>`).join("");
}

function render() {
  const words = $("q").value.trim();
  $("status").textContent = !products.length
    ? "Noch keine Daten. Die GitHub Action sammelt die Preise einmal täglich."
    : `${current.length.toLocaleString("de-DE")} ${current.length === 1 ? "Produkt" : "Produkte"}${words ? ` für „${words}“` : ""}`;
  const minUnit = Math.min(...current.map((p) => p.unit_price ?? Infinity));
  $("results").innerHTML = current.slice(0, shown).map((p, i) => {
    const low = p.min_price != null && p.price <= p.min_price;
    const cheapest = words && p.unit_price != null && p.unit_price === minUnit;
    return `<li class="item${cheapest ? " cheapest" : ""}" data-i="${i}" style="--c:${shopColor(p.shop)}">
      ${p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="">` : `<div class="noimg"></div>`}
      <div>
        <div class="shop">${esc(shopName(p.shop))}</div>
        <div class="name">${esc(p.name)}</div>
        <div class="brand">${esc([p.brand, p.sales_unit].filter(Boolean).join(" · "))}</div>
        ${p.promo ? `<div class="promo">${esc(p.promo)}</div>` : ""}
        ${low ? `<div class="low">Tiefstpreis seit Beobachtung</div>` : ""}
      </div>
      <div class="price">
        ${p.old_price ? `<s>${eur(p.old_price)}</s>` : ""}
        <b>${eur(p.price)}</b>
        ${p.unit_price != null ? `<span class="up">${eur(p.unit_price)} / ${esc(p.base_unit)}</span>` : ""}
      </div>
    </li>`;
  }).join("");
  $("more").hidden = current.length <= shown;
}

function toggleDetail(e) {
  if (e.target.closest("a")) return;
  const li = e.target.closest(".item"); if (!li) return;
  const open = li.querySelector(".detail");
  if (open) { open.remove(); return; }
  const p = current[+li.dataset.i];
  const h = priceHistory[p.id] || [];
  const d = document.createElement("div");
  d.className = "detail";
  d.innerHTML = `${sparkline(h)}
    <div>${h.length > 1 ? `Preisverlauf: ${h.map(([t, v]) => `${t.slice(5).split("-").reverse().join(".")}. ${eur(v)}`).join(" → ")}` : "Noch kein Preisverlauf (erst seit heute beobachtet)."}</div>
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
  $("flyers").innerHTML = flyers.length ? flyers.map((f) =>
    `<a class="flyer" href="${esc(f.url)}" target="_blank" rel="noopener">
      ${f.image ? `<img loading="lazy" src="${esc(f.image)}" alt="">` : ""}<div>${esc(f.title)}</div></a>`).join("")
    : `<p class="hint">Noch keine Prospekte geladen.</p>`;
}

function renderMeta(meta) {
  if (!meta.updated) { $("meta").textContent = ""; return; }
  const when = new Date(meta.updated).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  const shops = Object.entries(meta.shops || {}).map(([s, m]) =>
    m.ok ? `${esc(shopName(s))}: ${m.count != null ? m.count + " Produkte" : esc(m.note || "ok")}`
         : `<span class="bad">${esc(shopName(s))}: Fehler (${esc(m.error || "")})</span>`).join(" · ");
  $("meta").innerHTML = `Stand: ${when} · ${shops}<br>Preise ohne Gewähr. Es gelten die Preise im Geschäft. NORMA- und dm-Preise sind deutsche Preise.`;
}

init();
