"""Auchan Luxemburg: Online-Shop auchan.lu.

Die Produktlisten kommen von der Suchmaschine Klevu, die auchan.lu selbst einbindet.
API-Schlüssel und Adresse stehen öffentlich im Quelltext jeder Seite.
"""
from __future__ import annotations

import logging
import re

from .common import PoliteSession, Product, parse_price

log = logging.getLogger(__name__)

HOME = "https://auchan.lu/"
PAGE = 250
KEY = re.compile(r"klevuApiKey\s*=\s*['\"](klevu-\d+)['\"]")
URL = re.compile(r"klevuApiv2CloudSearchUrl\s*=\s*['\"](https:[^'\"]+)['\"]")
UNIT = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*(kg|l|ct)\s*$", re.I)
BASE_UNITS = {"kg": "kg", "l": "l", "ct": "Stück"}


def config(html: str) -> tuple[str, str]:
    k, u = KEY.search(html), URL.search(html)
    if not k or not u:
        raise RuntimeError("Klevu-Einstellungen nicht gefunden – hat sich auchan.lu geändert?")
    return k.group(1), u.group(1).replace("\\/", "/")


def payload(key: str, offset: int) -> dict:
    return {"context": {"apiKeys": [key]}, "recordQueries": [{
        "id": "productList", "typeOfRequest": "SEARCH",
        "settings": {"query": {"term": "*"}, "limit": str(PAGE), "offset": str(offset),
                     "typeOfRecords": ["KLEVU_PRODUCT"]}}]}


def parse_records(data: dict) -> tuple[list[Product], int]:
    q = (data.get("queryResults") or [{}])[0]
    out = []
    for r in q.get("records") or []:
        sale = parse_price(r.get("salePrice"))
        if sale is None or r.get("inStock") == "no":
            continue
        regular = parse_price(r.get("price"))
        unit_price, base_unit = None, ""
        m = UNIT.match(r.get("unit_pricing_measure") or "")
        if m:
            unit_price, base_unit = float(m.group(1).replace(",", ".")), BASE_UNITS[m.group(2).lower()]
        promo = r.get("promo_type") or ("Promo" if r.get("is_promo") == "Oui" else "")
        out.append(Product(
            shop="auchan_lu",
            country="LU",
            name=r.get("name") or "",
            brand=r.get("manufacturer_name") or "",
            price=sale,
            old_price=regular if regular and regular > sale else None,
            unit_price=unit_price,
            base_unit=base_unit,
            promo=promo,
            category=r.get("category_lvl2") or "",
            url=r.get("url") or "",
            image=r.get("imageUrl") or r.get("image") or "",
        ))
    total = int((q.get("meta") or {}).get("totalResultsFound") or 0)
    return [p for p in out if p.name and p.url], total


def scrape(session: PoliteSession) -> list[Product]:
    key, url = config(session.get(HOME).text)
    seen: dict[str, Product] = {}
    offset, total = 0, 1
    while offset < total and offset < 40000:
        items, total = parse_records(session.post_json(url, payload(key, offset)))
        for p in items:
            seen.setdefault(p.url, p)
        offset += PAGE
    log.info("Auchan LU: %d von %d", len(seen), total)
    return list(seen.values())
