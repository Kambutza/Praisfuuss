"""NORMA Deutschland: liest die Wochenangebote unter https://www.norma-online.de/de/angebote/."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_price, parse_unit_price

BASE = "https://www.norma-online.de"
START = BASE + "/de/angebote/"
# Tagesseiten wie /de/angebote/ab-montag,-14.12.26/
DAY = re.compile(r"^https://www\.norma-online\.de/de/angebote/ab-[^/]+/$")
log = logging.getLogger(__name__)


def day_urls(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    urls = {urljoin(BASE, a["href"]).split("?")[0].split("#")[0] for a in soup.select("a[href]")}
    return sorted(u for u in urls if DAY.match(u))


def _text(el) -> str:
    return el.get_text(" ", strip=True) if el else ""


def parse_offers(html: str, valid_from: str = "") -> list[Product]:
    soup = BeautifulSoup(html, "html.parser")
    out: list[Product] = []
    for box in soup.select("article.produktBoxContainer"):
        name = _text(box.select_one(".produktBox-txt-headline"))
        price_el = box.select_one(".produktBox-cont-wrapper-price span[aria-label]")
        price = parse_price(price_el["aria-label"] if price_el else _text(box.select_one(".produktBox-cont-wrapper-price")))
        link = box.select_one("a[href]")
        if not name or price is None or not link:
            continue
        unit_txt = _text(box.select_one(".produktBox-txt-price"))
        unit_price, base_unit = parse_unit_price(unit_txt)
        img = box.select_one(".produktBox-img img[src]")
        saving = _text(box.select_one(".produktBox-cont-wrapper-billiger"))
        out.append(Product(
            shop="norma_de",
            country="DE",
            name=name,
            brand=_text(box.select_one(".supplier")),
            price=price,
            old_price=parse_price(_text(box.select_one("li.produktBox-cont-wrapper-uvp"))),
            sales_unit=_text(box.select_one(".produktBox-txt-ref")),
            unit_price=unit_price,
            base_unit=base_unit,
            promo=" · ".join(filter(None, [valid_from, saving])),
            url=urljoin(BASE, link["href"]),
            image=urljoin(BASE, img["src"]) if img else "",
        ))
    return out


def scrape(session: PoliteSession) -> list[Product]:
    days = day_urls(session.get(START).text)
    log.info("NORMA: %d Angebotstage", len(days))
    seen: dict[str, Product] = {}
    for url in days:
        label = url.rstrip("/").rsplit("/", 1)[-1].replace(",-", " ").replace("-", " ")
        try:
            for p in parse_offers(session.get(url).text, label):
                seen.setdefault(p.url, p)
        except Exception as e:
            log.warning("NORMA %s: %s", url, e)
    return list(seen.values())
