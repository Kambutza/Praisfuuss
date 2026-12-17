# Praissfuuss – Preisvergleich Supermärkte

Ein kostenloser, privater Preisvergleich für Supermärkte in Luxemburg und an der Grenze.
Eine GitHub Action sammelt jeden Morgen die Preise, eine kleine Webseite (GitHub Pages)
zeigt sie zum Suchen und Vergleichen an. Keine API-Schlüssel, keine Kosten.

| Shop | Was gesammelt wird | Quelle |
|---|---|---|
| **ALDI Luxemburg** | ganzes Online-Sortiment mit Preis, Grundpreis und Aktionen | aldi.lu/produits |
| **NORMA (DE)** | Wochenangebote mit Preis, Grundpreis und Ersparnis | norma-online.de/de/angebote |
| **Cactus** | nur Links zu den aktuellen Prospekten (Cactus hat keine Online-Preise) | cactus.lu |
| **dm, Cactus & Co.** | Preise, die du selbst einträgst | `config/eigene_preise.csv` |

Die Webseite zeigt für jede Suche den **günstigsten Grundpreis (€/kg, €/l) pro Shop**,
markiert Angebote und Tiefstpreise und zeigt beim Antippen eines Produkts den Preisverlauf.

## Einrichten (einmalig, ca. 5 Minuten)

1. **GitHub Pages einschalten:** Repo → *Settings* → *Pages* → *Build and deployment*:
   Source „Deploy from a branch“, Branch `main`, Ordner `/docs` → *Save*.
   Die Seite ist danach unter `https://kambutza.github.io/Praissfuuss/` erreichbar.
   (Kostenlos nur bei öffentlichen Repos.)
2. **Action erlauben zu speichern:** *Settings* → *Actions* → *General* → *Workflow permissions*
   → „Read and write permissions“ → *Save*.
3. **Ersten Lauf starten:** Tab *Actions* → „Preise sammeln“ → *Run workflow*.
   Danach läuft es automatisch jeden Morgen um ca. 6:30 Uhr.

## Eigene Preise eintragen (dm, Cactus …)

dm lädt seine Preise nur über eine Schnittstelle, die Bots per `robots.txt` ausschließt, und
Cactus veröffentlicht Preise nur in Blätter-Prospekten. Diese Preise kannst du direkt auf GitHub
in [`config/eigene_preise.csv`](config/eigene_preise.csv) eintragen (Stift-Symbol → bearbeiten → *Commit*):

```csv
shop,produkt,marke,preis,menge,grundpreis,datum,link
dm_de,Milch haltbar 1,5%,Berchtesgadener Land,"1,65",1 l,"1,65 € je 1 l",2026-12-17,https://www.dm.de/p/d/1507718/
cactus_lu,Beurre doux,Luxlait,"2,49",250 g,"1 kg = 9,96",2026-12-17,
```

Nach dem Speichern startet die Action automatisch und die Preise erscheinen auf der Seite.

## Lokal ausprobieren

```bash
pip install -r requirements.txt pytest
python -m pytest            # Tests mit gespeicherten Beispielseiten
python -m scraper.run       # echte Preise holen (alle Shops)
python -m scraper.run aldi_lu   # nur einen Shop
cd docs && python -m http.server   # Webseite unter http://localhost:8000
```

## Fair bleiben

- Der Bot meldet sich ehrlich als `preisvergleich-bot`, beachtet die `robots.txt` jedes Shops
  und wartet 1,5 Sekunden zwischen zwei Seitenaufrufen.
- Abgerufen wird einmal am Tag, nur öffentlich sichtbare Preise.
- Die Seite ist für den privaten Gebrauch gedacht. Preise ohne Gewähr, es gelten die Preise im Geschäft.

## Wenn ein Shop nicht mehr geht

Shops ändern ab und zu ihre Webseiten. Dann steht unten auf der Seite „Fehler“ beim Shop,
und die letzten bekannten Preise bleiben stehen. Der Parser für jeden Shop liegt in
`scraper/<shop>.py`, die Beispielseiten für die Tests in `tests/fixtures/`.

## Neue Shops hinzufügen

Neue Datei `scraper/<shop>.py` mit einer Funktion `scrape(session) -> list[Product]` anlegen
und in `scraper/run.py` unter `SHOPS` eintragen. Gute Kandidaten: Lidl.lu (Wochenangebote),
Delhaize.lu und Auchan.lu (Online-Shops).
