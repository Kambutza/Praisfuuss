import json

import pytest
from pathlib import Path

from scraper import run

FIX = Path(__file__).parent / "fixtures"
PAGES = {
    "https://www.aldi.lu/produits.html": "aldi_lait.html",
    "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/lait.html": "aldi_lait.html",
    "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/oeufs.html": "aldi_lait.html",
    "https://www.norma-online.de/de/angebote/": "norma_angebote.html",
    "https://www.norma-online.de/de/angebote/ab-montag,-14.12.26/": "norma_angebote.html",
    "https://www.norma-online.de/de/angebote/ab-mittwoch,-16.12.26/": "norma_angebote.html",
    "https://www.cactus.lu/fr/catalogues-et-promotions": "cactus_catalogues.html",
}


class FakeResp:
    def __init__(self, text): self.text = text


class FakeSession:
    def get(self, url):
        return FakeResp((FIX / PAGES[url]).read_text(encoding="utf-8"))


ONLY = {"aldi_lu", "norma_de"}


@pytest.fixture(autouse=True)
def few_shops(monkeypatch, tmp_path_factory):
    # echte selbst erfasste Preise im Repo dürfen die Tests nicht beeinflussen
    empty = tmp_path_factory.mktemp("leer")
    monkeypatch.setattr(run, "ROOT", empty)
    monkeypatch.setattr(run, "OWN_PRICES", empty / "config" / "eigene_preise.csv")
    monkeypatch.setattr(run, "SHOPS", {k: v for k, v in run.SHOPS.items() if k in ONLY})
    monkeypatch.setattr(run, "FLYERS", {"cactus_lu": run.FLYERS["cactus_lu"]})


def test_run_end_to_end(tmp_path, monkeypatch):
    monkeypatch.setattr(run, "DATA", tmp_path)
    monkeypatch.setattr(run, "PoliteSession", FakeSession)
    assert run.main([]) == 0
    products = json.loads((tmp_path / "products.json").read_text())
    assert {p["shop"] for p in products} == {"aldi_lu", "norma_de"}
    assert len(products) == 4  # doppelte URLs werden zusammengefasst
    meta = json.loads((tmp_path / "meta.json").read_text())
    assert meta["shops"]["aldi_lu"]["count"] == 2 and meta["shops"]["cactus_lu"]["ok"]
    hist = json.loads((tmp_path / "history.json").read_text())
    assert all(len(v) == 1 for v in hist.values())
    # zweiter Lauf mit gleichem Preis: Verlauf wächst nicht
    run.main([])
    hist = json.loads((tmp_path / "history.json").read_text())
    assert all(len(v) == 1 for v in hist.values())


def test_failed_shop_keeps_old_data(tmp_path, monkeypatch):
    monkeypatch.setattr(run, "DATA", tmp_path)
    monkeypatch.setattr(run, "PoliteSession", FakeSession)
    run.main([])

    def boom(session): raise RuntimeError("Seite geändert")
    monkeypatch.setitem(run.SHOPS, "norma_de", boom)
    run.main([])
    products = json.loads((tmp_path / "products.json").read_text())
    assert sum(p["shop"] == "norma_de" for p in products) == 2
    meta = json.loads((tmp_path / "meta.json").read_text())
    assert meta["shops"]["norma_de"]["ok"] is False


def test_only_own_prices_keeps_shop_data(tmp_path, monkeypatch):
    monkeypatch.setattr(run, "DATA", tmp_path)
    monkeypatch.setattr(run, "PoliteSession", FakeSession)
    run.main([])

    class NoNetwork:
        def get(self, url): raise AssertionError("darf nichts abrufen")
    monkeypatch.setattr(run, "PoliteSession", NoNetwork)
    assert run.main(["eigene"]) == 0
    products = json.loads((tmp_path / "products.json").read_text())
    assert len(products) == 4
    assert json.loads((tmp_path / "flyers.json").read_text())


def test_own_prices_offer_and_regular(tmp_path, monkeypatch):
    (tmp_path / "config" / "preise").mkdir(parents=True)
    monkeypatch.setattr(run, "ROOT", tmp_path)
    monkeypatch.setattr(run, "OWN_PRICES", tmp_path / "config" / "eigene_preise.csv")
    head = "shop,produkt,marke,preis,menge,grundpreis,datum,link,ean,standardpreis,angebotspreis,gueltig_bis,bild,match\n"
    (tmp_path / "config" / "preise" / "a.csv").write_text(head +
        '"cactus_lu","Coca-Cola","Coca-Cola","1,49","1,5 l","","2026-12-17","eigen:1","","1,99","1,49","2026-12-24","https://x/cola.png",""\n'
        '"cactus_lu","Lait","","0,99","1 l","","2026-12-17","eigen:2","","","0,99","2026-12-24","",""\n'
        '"aldi_lu","Beurre","","2,49","250 g","","2026-12-17","eigen:3","","","","","",""\n', encoding="utf-8")
    # alte Datei ohne neue Spalten
    (tmp_path / "config" / "eigene_preise.csv").write_text(
        "shop,produkt,marke,preis,menge,grundpreis,datum,link,ean\ncactus_lu,Pain,,2,,,17.12.2026,,\n", encoding="utf-8")

    during = {p.name: p for p in run.own_prices("2026-12-20")}
    cola = during["Coca-Cola"]
    assert (cola.price, cola.old_price, cola.promo) == (1.49, 1.99, "Angebot bis 24.12.2026")
    assert (cola.unit_price, cola.base_unit, cola.image) == (0.99, "l", "https://x/cola.png")
    assert during["Beurre"].price == 2.49 and during["Beurre"].unit_price == 9.96
    assert during["Pain"].price == 2 and during["Pain"].entered == "2026-12-17"

    after = {p.name: p for p in run.own_prices("2026-12-25")}
    assert after["Coca-Cola"].price == 1.99 and after["Coca-Cola"].old_price is None and after["Coca-Cola"].promo == ""
    assert "Lait" not in after  # abgelaufenes Angebot ohne Standardpreis


def test_zuordnung(tmp_path):
    from scraper import zuordnung
    d = tmp_path / "config" / "zuordnung"; d.mkdir(parents=True)
    (d / "2026-12-17-a.csv").write_text("von,shop,nach,datum\nA,aldi_be,B,2026-12-17\nA,lidl_fr,none,2026-12-17\nC,aldi_lu,D,2026-12-17\n", encoding="utf-8")
    (d / "2026-12-18-b.csv").write_text("von,shop,nach,datum\nA,aldi_be,E,2026-12-18\nC,aldi_lu,,2026-12-18\n", encoding="utf-8")
    assert zuordnung.build(tmp_path) == {"A>aldi_be": "E", "A>lidl_fr": "none"}


def test_own_prices_deleted(tmp_path, monkeypatch):
    (tmp_path / "config" / "preise").mkdir(parents=True)
    monkeypatch.setattr(run, "ROOT", tmp_path)
    monkeypatch.setattr(run, "OWN_PRICES", tmp_path / "config" / "eigene_preise.csv")
    head = "shop,produkt,marke,preis,menge,grundpreis,datum,link,ean,standardpreis,angebotspreis,gueltig_bis,bild,match,geloescht\n"
    (tmp_path / "config" / "preise" / "1.csv").write_text(head + '"cactus_lu","Cola","","1","","","2026-12-17","eigen:1","","1","","","","",""\n"cactus_lu","Lait","","1","","","2026-12-17","eigen:2","","1","","","","",""\n', encoding="utf-8")
    (tmp_path / "config" / "preise" / "2.csv").write_text(head + '"cactus_lu","Cola","","1","","","2026-12-17","eigen:1","","1","","","","","ja"\n', encoding="utf-8")
    assert [p.name for p in run.own_prices("2026-12-18")] == ["Lait"]
