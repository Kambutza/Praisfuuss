"""Delhaize Belgien: Online-Shop (delhaize.be/fr/shop).

Die Produktlisten kommen von /api/v1/ (GraphQL, laut robots.txt erlaubt).
Delhaize Luxemburg hat keinen Online-Shop, nur Prospekte.
"""
from __future__ import annotations

import json
import logging
import re
from urllib.parse import quote, urljoin

from .common import PoliteSession, Product, parse_price, parse_unit_price

log = logging.getLogger(__name__)

BASE = "https://www.delhaize.be"
SHOP_PAGE = BASE + "/fr/shop"
# Kennung der gespeicherten Abfrage, die die Webseite selbst benutzt. Ändert Delhaize
# die Seite, muss dieser Wert neu aus den Netzwerkanfragen der Kategorieseite kopiert werden.
QUERY_HASH = "d8bff3916275ffeb6f51604d36d7a3aa2f9cd92847487a7f2e3bdf6bb2115cdd"
PAGE_SIZE = 50
TOP_CATEGORY = re.compile(r"/fr/shop/[A-Za-z0-9-]+/c/(v2[A-Z]{3})\b")
SKIP = {"v2NEW", "v2BIO", "v2WEB", "v2BRA", "v2KAZ"}  # Sammel-Kategorien, nur Dubletten


# Hauptkategorien, falls die Shop-Seite sie nicht im HTML mitliefert
FALLBACK = ["v2ALC", "v2APE", "v2BAB", "v2BAK", "v2CAN", "v2CLE", "v2CON", "v2DAI", "v2DEL", "v2DRI",
            "v2EOY", "v2FRO", "v2FRU", "v2HYG", "v2MEA", "v2NON", "v2PET", "v2SAL", "v2SPE", "v2SPO", "v2SWE", "v2WIN"]


def category_codes(html: str) -> list[str]:
    return sorted({m for m in TOP_CATEGORY.findall(html)} - SKIP)


def api_url(category: str, page: int) -> str:
    variables = {"lang": "fr", "searchQuery": "", "category": category, "pageNumber": page,
                 "pageSize": PAGE_SIZE, "filterFlag": True, "fields": "PRODUCT_TILE",
                 "plainChildCategories": True}
    ext = {"persistedQuery": {"version": 1, "sha256Hash": QUERY_HASH}}
    return (f"{BASE}/api/v1/?operationName=GetCategoryProductSearch"
            f"&variables={quote(json.dumps(variables, separators=(',', ':')))}"
            f"&extensions={quote(json.dumps(ext, separators=(',', ':')))}")


def parse_products(data: dict) -> tuple[list[Product], int]:
    s = ((data.get("data") or {}).get("categoryProductSearch")) or {}
    if not s and data.get("errors"):
        raise RuntimeError(data["errors"][0].get("message", "API-Fehler")[:150])
    out = []
    for p in s.get("products") or []:
        price = p.get("price") or {}
        if price.get("value") is None:
            continue
        was = price.get("wasPrice")
        old = parse_price(str(was.get("value") if isinstance(was, dict) else was)) if was else None
        unit_price, base_unit = parse_unit_price(price.get("supplementaryPriceLabel1"))
        promos = [x.get("title") or x.get("description") or "" for x in p.get("potentialPromotions") or []]
        img = next((i["url"] for i in p.get("images") or [] if i.get("format") == "respListGrid"), "")
        out.append(Product(
            shop="delhaize_be",
            country="BE",
            name=(p.get("name") or "").replace(" | ", " "),
            brand=p.get("manufacturerName") or "",
            price=float(price["value"]),
            old_price=old if old and old > float(price["value"]) else None,
            sales_unit=price.get("supplementaryPriceLabel2") or "",
            unit_price=unit_price,
            base_unit=base_unit,
            promo=" · ".join(filter(None, promos))[:120],
            category=((p.get("firstLevelCategory") or {}).get("name") or ""),
            url=urljoin(BASE, p.get("url") or ""),
            image=urljoin(BASE, img) if img else "",
        ))
    return out, int((s.get("pagination") or {}).get("totalPages") or 0)


def scrape(session: PoliteSession) -> list[Product]:
    try:
        codes = category_codes(session.get(SHOP_PAGE).text)
    except Exception as e:
        log.warning("Delhaize Shop-Seite: %s", e)
        codes = []
    codes = codes or FALLBACK
    log.info("Delhaize: %d Kategorien", len(codes))
    headers = {"x-apollo-operation-name": "GetCategoryProductSearch"}
    seen: dict[str, Product] = {}
    for code in codes:
        page, pages = 0, 1
        while page < pages and page < 200:
            try:
                items, pages = parse_products(session.get_json(api_url(code, page), headers))
            except Exception as e:
                log.warning("Delhaize %s Seite %d: %s", code, page, e)
                break
            for p in items:
                seen.setdefault(p.url, p)
            page += 1
    return list(seen.values())
