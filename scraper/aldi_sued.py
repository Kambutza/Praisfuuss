"""ALDI SÜD Deutschland: Sortiment unter https://www.aldi-sued.de/produkte.

Die Kategorieseiten werden mit ?page=N durchgeblättert (laut robots.txt erlaubt).
"""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_price, parse_unit_price

log = logging.getLogger(__name__)

BASE = "https://www.aldi-sued.de"
START = BASE + "/produkte"
# Hauptkategorien: /produkte/<name>/k/<id>
TOP = re.compile(r"^/produkte/[^/]+/k/\d+$")
SKIP = ("wochenangebote", "dauerhaft-guenstig", "produkte-unter")  # nur Dubletten
MAX_PAGES = 60


def category_urls(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    paths = {a["href"].split("?")[0] for a in soup.select("a[href]")}
    return sorted(BASE + p for p in paths if TOP.match(p) and not any(s in p for s in SKIP))


def last_page(html: str) -> int:
    pages = [int(m) for m in re.findall(r"[?&]page=(\d+)", html)]
    return max(pages, default=1)


def _text(el) -> str:
    return el.get_text(" ", strip=True).replace("\xa0", " ") if el else ""


def parse_tiles(html: str, category: str = "") -> list[Product]:
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for tile in soup.select('[data-test="product-tile"]'):
        link = tile.select_one("a[href]")
        name = _text(tile.select_one('[data-test="product-tile__name"]'))
        price_box = tile.select_one('[data-test="product-tile__price"]')
        if not link or not name or not price_box:
            continue
        ins = price_box.select_one("ins")
        price = parse_price(ins.get("aria-label") if ins else _text(price_box.select_one(".base-price__regular")))
        if price is None:
            continue
        was = price_box.select_one(".base-price__was-price del")
        unit_price, base_unit = parse_unit_price(_text(tile.select_one('[data-test="product-tile__comparison-price"]')))
        badges = [_text(b) for b in tile.select(".overlay-badges-text .base-label")]
        disc = price_box.select_one('[data-test="discount-tag"]')
        img = tile.select_one("img[src]")
        out.append(Product(
            shop="aldi_sued_de",
            country="DE",
            name=name,
            brand=_text(tile.select_one('[data-test="product-tile__brandname"]')),
            price=price,
            old_price=parse_price(was.get("aria-label")) if was else None,
            sales_unit=_text(tile.select_one('[data-test="product-tile__unit-of-measurement"]')),
            unit_price=unit_price,
            base_unit=base_unit,
            promo=" · ".join(filter(None, [disc.get("aria-label", "") if disc else "", *badges])),
            category=category,
            url=urljoin(BASE, link["href"]),
            image=img["src"] if img else "",
        ))
    return out


def scrape(session: PoliteSession) -> list[Product]:
    cats = category_urls(session.get(START).text)
    log.info("ALDI SÜD: %d Kategorien", len(cats))
    seen: dict[str, Product] = {}
    for url in cats:
        cat = url.split("/produkte/")[1].split("/")[0].replace("-", " ")
        try:
            html = session.get(url).text
            pages = min(last_page(html), MAX_PAGES)
            for p in parse_tiles(html, cat):
                seen.setdefault(p.url, p)
            for n in range(2, pages + 1):
                for p in parse_tiles(session.get(f"{url}?page={n}").text, cat):
                    seen.setdefault(p.url, p)
        except Exception as e:
            log.warning("ALDI SÜD %s: %s", url, e)
    return list(seen.values())
