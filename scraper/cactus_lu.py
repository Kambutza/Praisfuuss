"""Cactus Luxemburg: hat keinen Online-Shop mit Preisen.

Die Angebote stehen nur in Blätter-Prospekten (Issuu). Wir sammeln deshalb
die aktuellen Prospekte mit Link, damit sie auf der Seite verlinkt sind.
"""
from __future__ import annotations

from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession

BASE = "https://www.cactus.lu"
START = BASE + "/fr/catalogues-et-promotions"


def parse_flyers(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out, seen = [], set()
    for a in soup.select(".node--type-flyer a.flyer-wrapper[href]"):
        url = urljoin(BASE, a["href"])
        if url in seen:
            continue
        seen.add(url)
        img = a.select_one("img[src]")
        title = a.select_one(".title")
        out.append({
            "shop": "cactus_lu",
            "title": title.get_text(strip=True) if title else url.rsplit("/", 1)[-1],
            "url": url,
            "image": urljoin(BASE, img["src"]) if img else "",
        })
    return out


def scrape(session: PoliteSession) -> list[dict]:
    return parse_flyers(session.get(START).text)
