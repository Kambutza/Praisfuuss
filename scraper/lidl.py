"""Lidl Deutschland und Frankreich: Online-Sortiment „Essen & Trinken“.

Lidl lädt die Produktlisten über /q/api/category/… (laut robots.txt erlaubt,
solange keine offset-/sort-/pageId-Parameter benutzt werden). Eine Abfrage
liefert höchstens 60 Produkte, deshalb steigen wir in die Unterkategorien ab.

Lidl Luxemburg hat kein Online-Sortiment mit Preisen, nur Prospekte.
"""
from __future__ import annotations

import logging
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_unit_price

log = logging.getLogger(__name__)

SHOPS = {
    "lidl_de": {"base": "https://www.lidl.de", "assortment": "DE", "locale": "de_DE",
                "root": "/c/essen-trinken/s10068374", "country": "DE"},
    "lidl_fr": {"base": "https://www.lidl.fr", "assortment": "FR", "locale": "fr_FR",
                "root": "/c/manger-boire/s10068374", "country": "FR"},
}
MAX_DEPTH = 4


def api_url(shop: str, path: str) -> str:
    c = SHOPS[shop]
    return (f"{c['base']}/q/api/category{path}?assortment={c['assortment']}"
            f"&locale={c['locale']}&version=v2.0.0&fetchsize=1000")


def children(data: dict) -> list[str]:
    for facet in data.get("facets") or []:
        if facet.get("code") == "category":
            for root in facet.get("values") or []:
                return [ch["link"]["categoryPath"] for ch in root.get("children") or []
                        if ch.get("link", {}).get("categoryPath") and ch.get("count")]
    return []


def parse_items(data: dict, shop: str) -> list[Product]:
    c = SHOPS[shop]
    out = []
    for item in data.get("items") or []:
        d = (item.get("gridbox") or {}).get("data") or {}
        price = d.get("price") or {}
        if not d.get("havingPrice") or price.get("price") is None:
            continue
        unit_price, base_unit = parse_unit_price((price.get("basePrice") or {}).get("text"))
        disc = price.get("discount") or {}
        stock = d.get("stockAvailability") or {}
        badges = [b.get("text", "") for b in ((stock.get("badgeInfo") or {}).get("badges") or stock.get("badges") or [])]
        pack = price.get("packaging") or {}
        sales_unit = pack.get("text") or (f"{pack['amount']:g} {pack['unit']}" if pack.get("amount") and pack.get("unit") else "")
        for prefix in ("Je ", "je ", "Le ", "La ", "Les "):
            sales_unit = sales_unit.removeprefix(prefix)
        promo = " · ".join(filter(None, [
            f"-{disc['percentageDiscount']}%" if disc.get("showDiscount") and disc.get("percentageDiscount") else "",
            *badges,
        ]))
        out.append(Product(
            shop=shop,
            country=c["country"],
            name=d.get("fullTitle") or d.get("title") or "",
            brand=((d.get("brand") or {}).get("name") or "") if (d.get("brand") or {}).get("showBrand", True) else "",
            price=float(price["price"]),
            old_price=float(price["oldPrice"]) if price.get("oldPrice") else None,
            sales_unit=sales_unit,
            unit_price=unit_price,
            base_unit=base_unit,
            promo=promo,
            category=((d.get("keyfacts") or {}).get("wonCategoryPrimary") or "").rsplit("/", 1)[-1],
            url=urljoin(c["base"], d.get("canonicalUrl") or ""),
            image=d.get("image") or "",
        ))
    return [p for p in out if p.name and p.url != c["base"]]


def scrape_shop(session: PoliteSession, shop: str) -> list[Product]:
    seen: dict[str, Product] = {}

    def walk(path: str, depth: int) -> None:
        data = session.get_json(api_url(shop, path))
        items = data.get("items") or []
        kids = children(data)
        if (data.get("numFound") or 0) > len(items) and kids and depth < MAX_DEPTH:
            for k in kids:
                if k != path:
                    try:
                        walk(k, depth + 1)
                    except Exception as e:
                        log.warning("%s %s: %s", shop, k, e)
            return
        if (data.get("numFound") or 0) > len(items):
            log.warning("%s %s: nur %d von %s Produkten", shop, path, len(items), data.get("numFound"))
        for p in parse_items(data, shop):
            seen.setdefault(p.url, p)

    walk(SHOPS[shop]["root"], 0)
    log.info("%s: %d Produkte", shop, len(seen))
    return list(seen.values())


def scrape_de(session: PoliteSession) -> list[Product]:
    return scrape_shop(session, "lidl_de")


def scrape_fr(session: PoliteSession) -> list[Product]:
    return scrape_shop(session, "lidl_fr")


# --- Lidl Luxemburg: nur Prospekte -------------------------------------------
LU_FOLDERS = "https://www.lidl.lu/c/folders/s10019808"


def parse_lu_flyers(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out, seen = [], set()
    for a in soup.select('a[href*="/depliants-en-ligne/"]'):
        url = urljoin(LU_FOLDERS, a["href"])
        title = a.get_text(" ", strip=True)
        if url in seen or not title:
            continue
        seen.add(url)
        img = a.select_one("img[src]")
        out.append({"shop": "lidl_lu", "title": title, "url": url, "image": img["src"] if img else ""})
    return out


def scrape_lu_flyers(session: PoliteSession) -> list[dict]:
    return parse_lu_flyers(session.get(LU_FOLDERS).text)
