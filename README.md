# Praisfuuss – Preisvergleich Supermärkte

Ein kostenloser, privater Preisvergleich für Supermärkte in Luxemburg und an der Grenze.
Eine GitHub Action sammelt jeden Morgen die Preise, eine kleine Webseite (GitHub Pages)
zeigt sie zum Suchen und Vergleichen an. Keine API-Schlüssel, keine Kosten.

| Shop | Land | Was gesammelt wird |
|---|---|---|
| **ALDI** | 🇱🇺 LU, 🇧🇪 BE | ganzes Online-Sortiment (gleiche Artikelnummern in beiden Ländern) |
| **Auchan** | 🇱🇺 LU | ganzer Online-Shop auchan.lu |
| **Delhaize** | 🇧🇪 BE | ganzer Online-Shop delhaize.be |
| **Lidl** | 🇩🇪 DE, 🇫🇷 FR | Online-Sortiment „Essen & Trinken“ |
| **NORMA** | 🇩🇪 DE | Wochenangebote |
| **Cactus, Lidl LU** | 🇱🇺 LU | nur Links zu den Prospekten (keine Online-Preise) |
| **Grand Frais** | 🇱🇺 Contern, 🇧🇪 Messancy, 🇫🇷 Terville | Angebote des Markts (kein Online-Shop) |
| **Delhaize LU** | 🇱🇺 LU | kein Online-Shop; der Text der Folders wird durchsucht (Suche zeigt die Prospektseite) |
| **dm, eigene Preise** | | was du in `config/eigene_preise.csv` einträgst |

**Nicht automatisch möglich:** dm sperrt Bots für seine Preis-Schnittstelle (robots.txt),
Auchan Frankreich zeigt Preise nur nach Wahl eines Marktes und blockt automatische Abrufe.

Die Webseite
- sucht auf **Deutsch und Französisch** gleichzeitig (butter findet auch beurre, siehe `docs/synonyme.js`),
- zeigt für jede Suche den **günstigsten Grundpreis (€/kg, €/l) je Land**,
- zeigt beim Antippen eines Produkts **dasselbe Produkt in den anderen Ländern** und den Preisverlauf,
- hat eine **Einkaufsliste** mit Gesamtpreis je Shop, je Land und als günstigster Mix (wird nur im Browser gespeichert).

## Einrichten (einmalig, ca. 5 Minuten)

1. **GitHub Pages einschalten:** Repo → *Settings* → *Pages* → *Build and deployment*:
   Source „Deploy from a branch“, Branch `main`, Ordner `/docs` → *Save*.
   Die Seite ist danach unter `https://kambutza.github.io/Praisfuuss/` erreichbar.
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

Optional gibt es die Spalten `standardpreis`, `angebotspreis` und `gueltig_bis` (z. B. `2026-12-24`):
bis zu diesem Tag gilt der Angebotspreis, danach wieder der Standardpreis. Ein abgelaufenes Angebot
ohne Standardpreis wird ausgeblendet. Einfacher geht es auf der Webseite mit „📷 Preis erfassen“:
dort schlägt sie beim Tippen vorhandene Produkte vor (mit Bild), und „+7 Tage“ setzt das Ende der Angebotswoche.
Selbst erfasste Preise erscheinen lila mit dem Erfassungsdatum.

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
Auchan.lu (Online-Shop, blockt aber GitHub-Server).
