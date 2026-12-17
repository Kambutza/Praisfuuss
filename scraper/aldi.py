"""ALDI Luxemburg und ALDI Belgien (gleiche Webseite, gleiche Artikelnummern)."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_price, parse_unit_price

log = logging.getLogger(__name__)

SHOPS = {
    "aldi_lu": {"base": "https://www.aldi.lu", "start": "/produits.html", "prefix": "/produits/", "country": "LU"},
    "aldi_be": {"base": "https://www.aldi.be", "start": "/fr/produits.html", "prefix": "/fr/produits/", "country": "BE"},
}
ARTNR = re.compile(r"-(\d{3,})\.html$")


def category_urls(html: str, shop: str = "aldi_lu") -> list[str]:
    cfg = SHOPS[shop]
    sub = re.compile("^" + re.escape(cfg["base"] + cfg["prefix"]) + r"[^/]+/[^/]+\.html$")
    soup = BeautifulSoup(html, "html.parser")
    urls = {urljoin(cfg["base"], a["href"]).split("?")[0] for a in soup.select("a[href]")}
    return sorted(u for u in urls if sub.match(u))


def _text(el) -> str:
    return el.get_text(" ", strip=True) if el else ""


def parse_category(html: str, category: str = "", shop: str = "aldi_lu") -> list[Product]:
    cfg = SHOPS[shop]
    soup = BeautifulSoup(html, "html.parser")
    out: list[Product] = []
    for tile in soup.select("div.product-tile"):
        name = _text(tile.select_one('[data-testid="product-name"]'))
        price = parse_price(_text(tile.select_one('[data-testid="tag-current-price-amount"]')))
        link = tile.select_one("a.product-tile__action[href]") or tile.select_one("a[href]")
        if not name or price is None or not link:
            continue
        url = urljoin(cfg["base"], link["href"])
        unit_price, base_unit = parse_unit_price(_text(tile.select_one('[data-testid="tag-base-price"]')))
        flags = [_text(f) for f in tile.select(".product-tile__flags .flag")]
        promo = " · ".join(filter(None, [_text(tile.select_one('[data-testid="tag-promo-label"]')), *flags]))
        img = tile.select_one("img[src]")
        m = ARTNR.search(url)
        out.append(Product(
            shop=shop,
            country=cfg["country"],
            name=name,
            brand=_text(tile.select_one('[data-testid="brand-name"]')).replace("®", ""),
            price=price,
            old_price=parse_price(_text(tile.select_one('[data-testid="tag-cross-price-label"]'))),
            sales_unit=_text(tile.select_one('[data-testid="tag-sales-unit"]')),
            unit_price=unit_price,
            base_unit=base_unit,
            promo=promo,
            category=category,
            url=url,
            image=img["src"].split("?")[0] + "?wid=240&fmt=webp-alpha" if img else "",
            match=f"aldi:{m.group(1)}" if m else "",
        ))
    return out


def scrape_shop(session: PoliteSession, shop: str) -> list[Product]:
    cfg = SHOPS[shop]
    cats = category_urls(session.get(cfg["base"] + cfg["start"]).text, shop)
    log.info("%s: %d Kategorien", shop, len(cats))
    seen: dict[str, Product] = {}
    for url in cats:
        cat = url.rsplit("/", 1)[-1].removesuffix(".html").replace("-", " ")
        try:
            for p in parse_category(session.get(url).text, cat, shop):
                seen.setdefault(p.url, p)
        except Exception as e:  # eine kaputte Kategorie soll den Lauf nicht stoppen
            log.warning("%s %s: %s", shop, url, e)
    return list(seen.values())


def scrape_lu(session: PoliteSession) -> list[Product]:
    return scrape_shop(session, "aldi_lu")


def scrape_be(session: PoliteSession) -> list[Product]:
    return scrape_shop(session, "aldi_be")
