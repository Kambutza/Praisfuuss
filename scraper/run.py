"""Sammelt alle Preise und schreibt die JSON-Dateien für die Webseite.

Aufruf:  python -m scraper.run            (alle Shops)
         python -m scraper.run aldi_lu    (nur einzelne Shops)
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import logging
import sys
from pathlib import Path

from . import aldi_lu, cactus_lu, norma_de
from .common import PoliteSession, Product, parse_price, parse_unit_price

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"
OWN_PRICES = ROOT / "config" / "eigene_preise.csv"
HISTORY_DAYS = 365

SHOPS = {"aldi_lu": aldi_lu.scrape, "norma_de": norma_de.scrape}
log = logging.getLogger("preisvergleich")


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def own_prices() -> list[Product]:
    """Selbst eingetragene Preise (z. B. dm oder Cactus) aus config/eigene_preise.csv."""
    if not OWN_PRICES.exists():
        return []
    out = []
    with OWN_PRICES.open(encoding="utf-8") as f:
        for row in csv.DictReader(r for r in f if not r.startswith("#")):
            price = parse_price(row.get("preis"))
            if not row.get("produkt") or price is None:
                continue
            unit_price, base_unit = parse_unit_price(row.get("grundpreis"))
            out.append(Product(
                shop=row["shop"].strip(),
                name=row["produkt"].strip(),
                brand=(row.get("marke") or "").strip(),
                price=price,
                sales_unit=(row.get("menge") or "").strip(),
                unit_price=unit_price,
                base_unit=base_unit,
                url=(row.get("link") or "").strip() or f"manuell:{row['shop']}:{row['produkt']}",
                promo="selbst eingetragen " + (row.get("datum") or "").strip(),
            ))
    return out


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

    if not only or "cactus_lu" in only:
        try:
            write_json(DATA / "flyers.json", cactus_lu.scrape(session))
            meta["shops"]["cactus_lu"] = {"ok": True, "updated": today, "note": "nur Prospekte"}
        except Exception as e:
            log.error("cactus_lu fehlgeschlagen: %s", e)
            meta["shops"].setdefault("cactus_lu", {}).update({"ok": False, "error": str(e)[:200]})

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
