from pathlib import Path

import pytest

from scraper import aldi_lu, cactus_lu, norma_de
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
    assert aldi_lu.category_urls(html) == [
        "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/lait.html",
        "https://www.aldi.lu/produits/produits-laitiers-oeufs-et-beurre/oeufs.html",
    ]
    a, b = aldi_lu.parse_category(html, "lait")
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
