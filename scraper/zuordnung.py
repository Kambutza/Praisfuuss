"""Gelernte Zuordnungen: welches Produkt in einem anderen Shop wirklich passt.

Die Webseite legt bei jeder Auswahl im Einkaufskorb eine kleine CSV-Datei in
config/zuordnung/ an (Spalten: von, shop, nach, datum). „nach“ ist die Produkt-ID
im anderen Shop oder „none“ (gibt es dort nicht). Neuere Einträge gewinnen.
Ergebnis: docs/data/zuordnung.json, z. B. {"delhaize_be-3b48a7afc8>aldi_be": "aldi_be-842158fac3"}.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def build(root: Path = ROOT) -> dict[str, str]:
    out: dict[str, str] = {}
    for path in sorted((root / "config" / "zuordnung").glob("*.csv")):
        with path.open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                von, shop, nach = (row.get(k, "").strip() for k in ("von", "shop", "nach"))
                if von and shop:
                    if nach:
                        out[f"{von}>{shop}"] = nach
                    else:  # leer = wieder automatisch
                        out.pop(f"{von}>{shop}", None)
    return out


def main() -> None:
    data = build()
    (ROOT / "docs" / "data" / "zuordnung.json").write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, indent=0), encoding="utf-8")
    print(f"{len(data)} Zuordnungen")


if __name__ == "__main__":
    main()
