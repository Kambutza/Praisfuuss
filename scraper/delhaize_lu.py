"""Delhaize Luxemburg: kein Online-Shop mit Preisen (www.delhaize.lu hat nur Folders).

Die Folders (Blätter-Prospekte auf delhaizefolder.lu) bringen aber den Text jeder
Seite mit (für die Suche im Prospekt). Den Text sammeln wir, damit die Suche auf
Praisfuuss zeigen kann, auf welcher Prospektseite ein Produkt steht. Preise lesen
wir daraus nicht ab: der Text ist durcheinander und Preise wären nicht sicher
dem richtigen Produkt zuzuordnen.
"""
from __future__ import annotations

import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .common import PoliteSession

BASE = "https://www.delhaize.lu"
START = BASE + "/fr/folders"


def parse_folders(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out, seen = [], set()
    for art in soup.select("article.folders-item"):
        link = art.select_one('a[href*="delhaizefolder"]') or art.select_one("a.attachment[href]")
        if not link:
            continue
        url = urljoin(BASE, link["href"])
        if url in seen:
            continue
        seen.add(url)
        h2, img, date = art.select_one("h2"), art.select_one("img[src]"), art.select_one(".actus-item-date span")
        out.append({
            "shop": "delhaize_lu",
            "title": h2.get_text(" ", strip=True) if h2 else "Folder",
            "url": url,
            "image": urljoin(BASE, img["src"]) if img else "",
            "date": date.get_text(strip=True) if date else "",
        })
    return out


def parse_pages(js: str) -> list[str]:
    """search_config.js: var textForPages = ["Seite 1", "Seite 2", …];"""
    start = js.find("[")
    if start < 0:
        return []
    pages = re.findall(r'"((?:[^"\\]|\\.)*)"', js[start:])
    return [re.sub(r"\s+", " ", p.replace('\\"', '"').replace("\\", "")).strip() for p in pages]


def valid_range(text: str) -> str:
    """"Jeudi 17/12 -> vendredi 25/12/2026" -> "17.12. – 25.12.2026"."""
    m = re.search(r"(\d{1,2})/(\d{1,2})(?:/\d{4})?\s*(?:->|–|-|au)\s*\w*\s*(\d{1,2})/(\d{1,2})/(\d{4})", text)
    return f"{int(m[1]):02d}.{int(m[2]):02d}. – {int(m[3]):02d}.{int(m[4]):02d}.{m[5]}" if m else ""


def scrape(session: PoliteSession) -> list[dict]:
    folders = parse_folders(session.get(START).text)
    for f in folders:
        if "delhaizefolder" not in f["url"]:
            continue
        try:
            pages = parse_pages(session.get(f["url"].rstrip("/") + "/mobile/javascript/search_config.js").text)
        except Exception:  # Prospekt ohne Text: Link bleibt trotzdem
            continue
        if pages:
            f["pages"] = pages
            f["valid"] = valid_range(pages[0])
    return folders
