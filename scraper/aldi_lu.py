"""ALDI Luxemburg: liest das Sortiment unter https://www.aldi.lu/produits.html."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_price, parse_unit_price

BASE = "https://www.aldi.lu"
START = BASE + "/produits.html"
# Unterkategorien haben genau zwei Ebenen: /produits/<bereich>/<kategorie>.html
SUBCAT = re.compile(r"^https://www\.aldi\.lu/produits/[^/]+/[^/]+\.html$")
log = logging.getLogger(__name__)


def category_urls(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    urls = {urljoin(BASE, a["href"]).split("?")[0] for a in soup.select("a[href]")}
    return sorted(u for u in urls if SUBCAT.match(u))


def _text(el) -> str:
    return el.get_text(" ", strip=True) if el else ""


def parse_category(html: str, category: str = "") -> list[Product]:
    soup = BeautifulSoup(html, "html.parser")
    out: list[Product] = []
    for tile in soup.select("div.product-tile"):
        name = _text(tile.select_one('[data-testid="product-name"]'))
        price = parse_price(_text(tile.select_one('[data-testid="tag-current-price-amount"]')))
        link = tile.select_one("a.product-tile__action[href]") or tile.select_one("a[href]")
        if not name or price is None or not link:
            continue
        base_txt = _text(tile.select_one('[data-testid="tag-base-price"]'))
        unit_price, base_unit = parse_unit_price(base_txt)
        flags = [_text(f) for f in tile.select(".product-tile__flags .flag")]
        promo = " · ".join(filter(None, [_text(tile.select_one('[data-testid="tag-promo-label"]')), *flags]))
        img = tile.select_one("img[src]")
        out.append(Product(
            shop="aldi_lu",
            country="LU",
            name=name,
            brand=_text(tile.select_one('[data-testid="brand-name"]')).replace("®", ""),
            price=price,
            old_price=parse_price(_text(tile.select_one('[data-testid="tag-cross-price-label"]'))),
            sales_unit=_text(tile.select_one('[data-testid="tag-sales-unit"]')),
            unit_price=unit_price,
            base_unit=base_unit,
            promo=promo,
            category=category,
            url=urljoin(BASE, link["href"]),
            image=img["src"].split("?")[0] + "?wid=240&fmt=webp-alpha" if img else "",
        ))
    return out


def scrape(session: PoliteSession) -> list[Product]:
    cats = category_urls(session.get(START).text)
    log.info("ALDI: %d Kategorien", len(cats))
    seen: dict[str, Product] = {}
    for url in cats:
        cat = url.rsplit("/", 1)[-1].removesuffix(".html").replace("-", " ")
        try:
            for p in parse_category(session.get(url).text, cat):
                seen.setdefault(p.url, p)
        except Exception as e:  # eine kaputte Kategorie soll den Lauf nicht stoppen
            log.warning("ALDI %s: %s", url, e)
    return list(seen.values())
