"""Grand Frais: kein Online-Shop, aber die Angebote jedes Markts stehen mit Preis auf
/<markt>/offres. Wir nehmen die Märkte nahe Luxemburg: Contern (LU), Messancy (BE),
Terville bei Thionville (FR). Die Preise gelten für diesen Markt."""
from __future__ import annotations

import re

from bs4 import BeautifulSoup

from .common import PoliteSession, Product, parse_unit_price, unit_from_quantity

BASE = "https://www.grandfrais.com"
STORES = {"grandfrais_lu": "contern", "grandfrais_be": "messancy", "grandfrais_fr": "terville"}


def euro(text: str) -> float | None:
    """"3€32" -> 3.32, "21€" -> 21.0, "2,99 €" -> 2.99"""
    m = re.search(r"(\d+)\s*€\s*(\d{2})?", text or "") or re.search(r"(\d+)[,.](\d{2})\s*€", text or "")
    return float(f"{m[1]}.{m[2] or '00'}") if m else None


def parse_offers(html: str, shop: str, store: str) -> list[Product]:
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for v in soup.select("#liste-promo .show-vignette"):
        name_el, price_el = v.select_one(".nomProduitVignettePromo"), v.select_one(".blocPrixPromo .prixPromo")
        if not name_el or not price_el:
            continue
        i, d = price_el.select_one(".prixPromo-integer"), price_el.select_one(".prixPromo-decimal")
        if not i:
            continue
        price = float(f"{i.get_text(strip=True)}.{(d.get_text(strip=True) if d else '00') or '00'}")
        cond = " ".join(v.select_one(".conditionnement-promo").get_text(" ", strip=True).split()) if v.select_one(".conditionnement-promo") else ""
        first = cond.split(" - ")[0]
        unit_price, base_unit = None, ""
        m = re.search(r"soit\s+([\d€,.\s]+?)\s*(?:le|la|par)\s+(kg|litre|l)\b", cond, re.I)
        if m:
            unit_price, base_unit = euro(m[1]), "kg" if m[2].lower() == "kg" else "l"
        elif re.fullmatch(r"(le|la)\s+(kg|litre)", first, re.I):
            unit_price, base_unit = price, "kg" if "kg" in first.lower() else "l"
        else:
            q = re.search(r"(\d+(?:[,.]\d+)?\s*(?:x\s*\d+(?:[,.]\d+)?\s*)?(?:kg|g|cl|ml|l|litres?))\b", first, re.I)
            if q:
                unit_price, base_unit = unit_from_quantity(price, q[1].replace("litres", "l").replace("litre", "l"))
        old = re.search(r"vendue? seule?\s*:\s*([\d€,.]+)", cond, re.I)
        when = v.select_one(".vignette-promo > p")
        mech = v.select_one(".blocMecaniquePromo")
        promo = " · ".join(filter(None, [
            when.get_text(" ", strip=True) if when else "",
            re.sub(r"\s*€\s*(\d{2})?", r"€\1", " ".join(mech.get_text(" ", strip=True).split())) if mech else "",
            "Offre app" if v.select_one(".mecanique-promo__app") else "",
        ]))
        img = re.search(r"url\('([^']+)'\)", str(v.select_one(".header-vignette") or ""))
        name = " ".join(name_el.get_text(" ", strip=True).split())
        out.append(Product(
            shop=shop, country=shop.rsplit("_", 1)[-1].upper(), name=name, price=price,
            old_price=euro(old[1]) if old else None, sales_unit=first, unit_price=unit_price, base_unit=base_unit or "",
            promo=promo, image=img[1] if img else "", url=f"{BASE}/{store}/offres#{re.sub(r'[^a-z0-9]+', '-', name.lower())}",
        ))
    return out


def scrape_store(session: PoliteSession, shop: str) -> list[Product]:
    store = STORES[shop]
    return parse_offers(session.get(f"{BASE}/{store}/offres").text, shop, store)


def scrape_lu(session): return scrape_store(session, "grandfrais_lu")
def scrape_be(session): return scrape_store(session, "grandfrais_be")
def scrape_fr(session): return scrape_store(session, "grandfrais_fr")
