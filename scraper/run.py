"""Sammelt alle Preise und schreibt die JSON-Dateien für die Webseite.

Aufruf:  python -m scraper.run            (alle Shops)
         python -m scraper.run aldi_lu    (nur einzelne Shops)
"""
from __future__ import annotations

import csv
import re
import datetime as dt
import json
import logging
import sys
from pathlib import Path

from . import aldi, aldi_sued, auchan_lu, cactus_lu, delhaize, delhaize_lu, grand_frais, lidl, norma_de
from .common import PoliteSession, Product, parse_price, parse_unit_price, unit_from_quantity

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"
OWN_PRICES = ROOT / "config" / "eigene_preise.csv"
HISTORY_DAYS = 365

SHOPS = {
    "aldi_lu": aldi.scrape_lu,
    "aldi_be": aldi.scrape_be,
    "aldi_nord_de": aldi.scrape_nord_de,
    "aldi_sued_de": aldi_sued.scrape,
    "auchan_lu": auchan_lu.scrape,
    "delhaize_be": delhaize.scrape,
    "grandfrais_lu": grand_frais.scrape_lu,
    "grandfrais_be": grand_frais.scrape_be,
    "grandfrais_fr": grand_frais.scrape_fr,
    "lidl_de": lidl.scrape_de,
    "lidl_fr": lidl.scrape_fr,
    "norma_de": norma_de.scrape,
}
# Shops ohne Online-Preise: nur aktuelle Prospekte verlinken
FLYERS = {"cactus_lu": cactus_lu.scrape, "delhaize_lu": delhaize_lu.scrape, "lidl_lu": lidl.scrape_lu_flyers}
log = logging.getLogger("preisvergleich")


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def _iso_date(text: str) -> str:
    """"17.12.2026" oder "2026-12-17" -> "2026-12-17"."""
    text = (text or "").strip()
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4})$", text)
    return f"{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}" if m else text


def own_prices(today: str | None = None) -> list[Product]:
    """Selbst eingetragene Preise: config/eigene_preise.csv und config/preise/*.csv
    (die Dateien legt die Webseite an). Ein Angebotspreis gilt bis „gueltig_bis“,
    danach wieder der Standardpreis; ein abgelaufenes Angebot ohne Standardpreis fällt weg."""
    today = today or dt.date.today().isoformat()
    files = [OWN_PRICES] if OWN_PRICES.exists() else []
    files += sorted((ROOT / "config" / "preise").glob("*.csv"))
    out = []
    for path in files:
        with path.open(encoding="utf-8") as f:
            for row in csv.DictReader(r for r in f if not r.startswith("#")):
                row = {k: (v or "").strip() for k, v in row.items() if k}
                if row.get("geloescht") and row.get("link"):  # auf der Webseite gelöscht
                    out = [p for p in out if p.url != row["link"]]
                    continue
                regular = parse_price(row.get("standardpreis"))
                offer = parse_price(row.get("angebotspreis"))
                until = _iso_date(row.get("gueltig_bis", ""))
                if regular is None and offer is None:
                    regular = parse_price(row.get("preis"))  # alte Dateien: nur "preis"
                if not row.get("produkt") or not row.get("shop") or (regular is None and offer is None):
                    continue
                offer_valid = offer is not None and (not until or until >= today)
                price = offer if offer_valid else regular
                if price is None:
                    continue  # Angebot abgelaufen, kein Standardpreis bekannt
                unit_price, base_unit = unit_from_quantity(price, row.get("menge"))
                if unit_price is None and price == parse_price(row.get("preis")):
                    unit_price, base_unit = parse_unit_price(row.get("grundpreis"))
                shop = row["shop"]
                out.append(Product(
                    shop=shop,
                    country=shop.rsplit("_", 1)[-1].upper(),
                    name=row["produkt"],
                    brand=row.get("marke", ""),
                    price=price,
                    old_price=regular if offer_valid and regular and regular > price else None,
                    sales_unit=row.get("menge", ""),
                    unit_price=unit_price,
                    base_unit=base_unit or "",
                    url=row.get("link") or f"eigen:{shop}:{row['produkt']}",
                    promo=(f"Angebot bis {until[8:10]}.{until[5:7]}.{until[:4]}" if until else "Angebot") if offer_valid else "",
                    image=row.get("bild", ""),
                    ean=row.get("ean", ""),
                    match=row.get("match", ""),
                    regular_price=regular,
                    offer_price=offer,
                    valid_until=until if offer is not None else "",
                    entered=_iso_date(row.get("datum", "")),
                ))
    # bei mehreren Einträgen zum selben Produkt gilt der neueste (Dateien sind nach Datum sortiert)
    return list({p.url: p for p in out}.values())


def main(only: list[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    today = dt.date.today().isoformat()
    session = PoliteSession()

    old = load_json(DATA / "products.json", [])
    meta = load_json(DATA / "meta.json", {"shops": {}})
    products: list[dict] = []
    failed = 0

    for shop, scrape in SHOPS.items():
        if only and shop not in only:
            products += [p for p in old if p["shop"] == shop]
            continue
        try:
            found = [p.to_dict() for p in scrape(session)]
            if not found:
                raise RuntimeError("keine Produkte gefunden – hat sich die Seite geändert?")
            products += found
            meta["shops"][shop] = {"ok": True, "count": len(found), "updated": today}
            log.info("%s: %d Produkte", shop, len(found))
        except Exception as e:
            failed += 1
            log.error("%s fehlgeschlagen: %s", shop, e)
            kept = [p for p in old if p["shop"] == shop]  # alte Daten behalten
            products += kept
            meta["shops"].setdefault(shop, {}).update({"ok": False, "error": str(e)[:200]})

    flyers: list[dict] = []
    for shop, scrape in FLYERS.items():
        if only and shop not in only:
            flyers += [f for f in load_json(DATA / "flyers.json", []) if f.get("shop") == shop]
            continue
        try:
            found = scrape(session)
            flyers += found
            meta["shops"][shop] = {"ok": True, "updated": today, "note": "nur Prospekte", "count_flyers": len(found)}
        except Exception as e:
            log.error("%s fehlgeschlagen: %s", shop, e)
            flyers += [f for f in load_json(DATA / "flyers.json", []) if f.get("shop") == shop]
            meta["shops"].setdefault(shop, {}).update({"ok": False, "error": str(e)[:200]})
    write_json(DATA / "flyers.json", flyers)

    products += [p.to_dict() for p in own_prices()]

    # Preisverlauf: {id: [[datum, preis], ...]}, nur Änderungen speichern
    history = load_json(DATA / "history.json", {})
    cutoff = (dt.date.today() - dt.timedelta(days=HISTORY_DAYS)).isoformat()
    for p in products:
        h = history.setdefault(p["id"], [])
        if not h or h[-1][1] != p["price"]:
            h.append([today, p["price"]])
    history = {k: [e for e in v if e[0] >= cutoff] or v[-1:] for k, v in history.items()}

    for p in products:  # günstigster Preis im Verlauf, für "Tiefstpreis"-Hinweis
        prices = [e[1] for e in history.get(p["id"], [])]
        if len(prices) > 1:
            p["min_price"] = min(prices)

    meta["updated"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    meta["count"] = len(products)
    write_json(DATA / "products.json", products)
    write_json(DATA / "history.json", history)
    write_json(DATA / "meta.json", meta)
    log.info("Fertig: %d Produkte gespeichert", len(products))
    return 1 if failed == len(SHOPS) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
