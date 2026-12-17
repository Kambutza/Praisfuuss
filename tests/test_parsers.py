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
