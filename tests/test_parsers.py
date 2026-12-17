from pathlib import Path

import pytest

import json

from scraper import aldi, auchan_lu, cactus_lu, delhaize, lidl, norma_de
from scraper.common import parse_price, parse_unit_price

FIX = Path(__file__).parent / "fixtures"


def read(name):
    return (FIX / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("text,expected", [
    ("1.29", 1.29), ("12,99*", 12.99), ("–,88*", 0.88), ("0,88 Euro", 0.88), ("statt 1,99", 1.99), ("", None),
])
def test_parse_price(text, expected):
    assert parse_price(text) == expected


@pytest.mark.parametrize("text,expected", [
    ("par l = 1.04", (1.04, "l")),
    ("par kg = 12.45", (12.45, "kg")),
    ("par 100 g = 0.89", (8.9, "kg")),
    ("1 kg = 9,78 ohne App", (9.78, "kg")),
    ("1 l (1,65 € je 1 l)", (1.65, "l")),
    ("250 g (0,45 € je 100 g)", (4.5, "kg")),
    ("je Pullover", (None, "")),
])
def test_parse_unit_price(text, expected):
    assert parse_unit_price(text) == expected


def test_aldi():
    html = read("aldi_lait.html")
    assert aldi.category_urls(html, "aldi_lu") == [
        "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/lait.html",
        "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/oeufs.html",
    ]
    a, b = aldi.parse_category(html, "lait", "aldi_lu")
    assert a.match == "aldi:7079" and a.country == "LU"
    assert (a.name, a.brand, a.price, a.unit_price, a.base_unit) == ("Lait chocolaté", "CHOCOMEL", 1.29, 1.29, "l")
    assert a.url == "https://www.aldi.lu/product/lait-chocolate-7079.html"
    assert (b.price, b.old_price, b.sales_unit, b.unit_price) == (6.25, 7.5, "6 x 1 l", 1.04)
    assert "5+1 gratuit" in b.promo and "11.12 - 18.12" in b.promo


def test_norma():
    html = read("norma_angebote.html")
    assert norma_de.day_urls(html) == [
        "https://www.norma-online.de/de/angebote/ab-mittwoch,-16.12.26/",
        "https://www.norma-online.de/de/angebote/ab-montag,-14.12.26/",
    ]
    a, b = norma_de.parse_offers(html, "ab montag 14.12.26")
    assert (a.name, a.brand, a.price, a.old_price, a.unit_price) == ("Tafelschokolade", "Milka", 0.88, 1.99, 9.78)
    assert "55% billiger" in a.promo
    assert (b.price, b.old_price, b.sales_unit, b.unit_price) == (11.99, None, "je Pullover", None)


def test_cactus():
    flyers = cactus_lu.parse_flyers(read("cactus_catalogues.html"))
    assert [f["title"] for f in flyers] == ["Le magazine Gourmet 2026", "Dépliant Cactus du 15.12.2026 - Schéi Feierdeeg"]
    assert flyers[0]["url"] == "https://www.cactus.lu/fr/catalogues-et-promotions/catalogue-gourmet-2026"


def test_aldi_be_same_article_number():
    html = read("aldi_lait.html").replace("www.aldi.lu/product/", "www.aldi.be/fr/product/")
    a, _ = aldi.parse_category(html, "lait", "aldi_be")
    assert (a.shop, a.country, a.match) == ("aldi_be", "BE", "aldi:7079")


def test_lidl():
    root = json.loads(read("lidl_root.json"))
    assert lidl.children(root) == ["/h/suesswaren-snacks/h10096205"]
    a, b = lidl.parse_items(json.loads(read("lidl_leaf.json")), "lidl_de")
    assert (a.name, a.brand, a.price, a.old_price, a.sales_unit, a.unit_price) == (
        "ALESTO Cashew-Erdnuss-Mix", "ALESTO", 1.69, 1.99, "200 g", 8.45)
    assert a.url == "https://www.lidl.de/p/alesto-cashew-erdnuss-mix/p11150220"
    assert "-15%" in a.promo and "nur in der Filiale" in a.promo
    assert (b.sales_unit, b.unit_price, b.base_unit, b.brand) == ("0.7 l", 21.41, "l", "")


def test_lidl_walk(monkeypatch):
    pages = {"/c/essen-trinken/s10068374": "lidl_root.json", "/h/suesswaren-snacks/h10096205": "lidl_leaf.json"}

    class S:
        def get_json(self, url, headers=None):
            path = url.split("/q/api/category")[1].split("?")[0]
            return json.loads(read(pages[path]))
    assert len(lidl.scrape_de(S())) == 2


def test_lidl_lu_flyers():
    f = lidl.parse_lu_flyers(read("lidl_lu_folders.html"))
    assert [x["title"] for x in f] == ["FOLDER 14/12 - 20/12", "FOLDER 21/12 - 27/12"]


def test_delhaize():
    assert delhaize.category_codes(read("delhaize_shop.html")) == ["v2FRU", "v2MEA"]
    (a, b), pages = delhaize.parse_products(json.loads(read("delhaize.json")))
    assert pages == 1
    assert (a.name, a.brand, a.price, a.unit_price, a.base_unit, a.sales_unit) == (
        "Lait Demi-écrémé Bouteilles plastiques", "Campina", 8.19, 1.37, "l", "6 x 1 l")
    assert a.image == "https://www.delhaize.be/medias/sys_master/products/h5f/h9c/13896678211614.jpg"
    assert (b.old_price, b.promo, b.unit_price) == (2.99, "2+1 gratuit", 9.96)
    assert "v2FRU" in delhaize.api_url("v2FRU", 0)


def test_auchan():
    key, url = auchan_lu.config(read("delhaize_shop.html"))
    assert key == "klevu-168718255592515755" and url == "https://eucs32v2.ksearchnet.com/cs/v2/search"
    (a, b), total = auchan_lu.parse_records(json.loads(read("auchan.json")))
    assert total == 3
    assert (a.price, a.old_price, a.unit_price, a.base_unit, a.brand) == (7.5, None, 1.25, "l", "Luxlait")
    assert (b.price, b.old_price, b.promo) == (6.25, 7.5, "Offre spéciale")
    assert auchan_lu.payload(key, 250)["recordQueries"][0]["settings"]["offset"] == "250"


def test_unit_from_quantity():
    from scraper.common import unit_from_quantity
    assert unit_from_quantity(1.29, "500 g") == (2.58, "kg")
    assert unit_from_quantity(6.0, "6 x 1 l") == (1.0, "l")
    assert unit_from_quantity(2.0, "75 cl") == (2.67, "l")
    assert unit_from_quantity(2.0, "") == (None, "")


def test_own_prices_from_website_files(tmp_path, monkeypatch):
    from scraper import run
    (tmp_path / "config" / "preise").mkdir(parents=True)
    (tmp_path / "config" / "preise" / "2026-12-17-10-00-00.csv").write_text(
        'shop,produkt,marke,preis,menge,grundpreis,datum,link,ean\n'
        '"cactus_lu","Lait demi-écrémé","Luxlait","1,25","1 l","","2026-12-17","","5410000000000"\n', encoding="utf-8")
    monkeypatch.setattr(run, "ROOT", tmp_path)
    monkeypatch.setattr(run, "OWN_PRICES", tmp_path / "config" / "eigene_preise.csv")
    (p,) = run.own_prices()
    assert (p.shop, p.country, p.price, p.unit_price, p.base_unit, p.ean) == ("cactus_lu", "LU", 1.25, 1.25, "l", "5410000000000")


def test_aldi_sued():
    from scraper import aldi_sued
    html = read("aldi_sued.html")
    assert aldi_sued.category_urls(html) == [
        "https://www.aldi-sued.de/produkte/getraenke/k/1588161425467190",
        "https://www.aldi-sued.de/produkte/milch-milchprodukte/k/1588161425467150",
        "https://www.aldi-sued.de/produkte/x/k/1",
    ]
    assert aldi_sued.last_page(html) == 5
    a, b = aldi_sued.parse_tiles(html, "milch")
    assert (a.name, a.brand, a.price, a.old_price, a.unit_price, a.base_unit, a.sales_unit) == (
        "Kaffeedrink Cappuccino 250 ml", "BARISSIMO", 0.75, None, 3.0, "l", "250 ml")
    assert a.url == "https://www.aldi-sued.de/produkt/barissimo-kaffeedrink-cappuccino-250-ml-000000000000531838"
    assert "Kühlung" in a.promo
    assert (b.price, b.old_price, b.unit_price, b.promo) == (1.39, 1.65, 5.56, "Spare 15 %")


def test_aldi_nord_areas():
    html = ('<a href="https://www.aldi-nord.de/sortiment/milchprodukte.html">M</a>'
            '<a href="/sortiment/milchprodukte/butter-sahne-sauerrahm.html">B</a>')
    assert aldi.area_urls(html, "aldi_nord_de") == ["https://www.aldi-nord.de/sortiment/milchprodukte.html"]
    assert aldi.category_urls(html, "aldi_nord_de") == ["https://www.aldi-nord.de/sortiment/milchprodukte/butter-sahne-sauerrahm.html"]
    from scraper.common import parse_unit_price
    assert parse_unit_price("Liter = 7.98") == (7.98, "l")
    assert parse_unit_price("kg = 3.40") == (3.4, "kg")


def test_delhaize_lu_folders_and_text():
    from scraper import delhaize_lu
    folders = delhaize_lu.parse_folders(read("delhaize_lu_folders.html"))
    assert folders == [{"shop": "delhaize_lu", "title": "Les Deals de Delhaize, on dit oui !",
                        "url": "https://delhaizefolder.lu/d2d512026/",
                        "image": "https://www.delhaize.lu/fr/file/25944.folders-item/c727/cover.png", "date": "14/12/2026"}]
    pages = delhaize_lu.parse_pages(read("delhaize_lu_search.js"))
    assert len(pages) == 3
    assert pages[1] == "Croquettes Au fromage ou aux crevettes ** Combinez & proﬁtez DELHAIZE 160 g"
    assert pages[2] == 'Les prix indiqués sont "valables" au Luxembourg.'
    assert delhaize_lu.valid_range(pages[0]) == "17.12. – 25.12.2026"


def test_grand_frais_offers():
    from scraper import grand_frais
    items = grand_frais.parse_offers(read("grandfrais_offres.html"), "grandfrais_lu", "contern")
    got = {p.name: p for p in items}
    assert len(items) == 4
    pomme = got["Pomme Pirouette"]
    assert (pomme.price, pomme.unit_price, pomme.base_unit, pomme.country) == (1.99, 1.99, "kg", "LU")
    assert pomme.promo == "Du 15/12 au 19/12" and pomme.image.startswith("https://dam-content.bynder.com/")
    jus = got["Jus de pomme de Noël aux épices"]
    assert (jus.price, jus.old_price, jus.unit_price, jus.base_unit) == (2.75, 2.99, 2.75, "l")
    assert "5€50 le lot de 2" in jus.promo
    yaourt = got["Yaourts aux fruits de saison hiver"]
    assert (yaourt.price, yaourt.unit_price, yaourt.base_unit, yaourt.sales_unit) == (2.49, 3.32, "kg", "Le lot de 6x125 g")
    assert yaourt.promo.endswith("Offre app")
    assert got["Formaggio grattugiato"].unit_price == 12.90
    assert grand_frais.euro("21€") == 21.0
