"""Gemeinsame Hilfsfunktionen: höfliches Abrufen von Seiten und Preis-Parsing."""
from __future__ import annotations

import hashlib
import re
import time
import urllib.robotparser
from dataclasses import asdict, dataclass, field
from urllib.parse import urlparse

import requests

USER_AGENT = (
    "preisvergleich-bot/1.0 (privater Preisvergleich; "
    "+https://github.com/Kambutza/Praisfuuss)"
)
DELAY_SECONDS = 1.5  # Pause zwischen zwei Anfragen an denselben Shop


@dataclass
class Product:
    shop: str
    name: str
    price: float
    url: str
    brand: str = ""
    old_price: float | None = None
    sales_unit: str = ""  # z. B. "6 x 1 l"
    unit_price: float | None = None  # Preis je base_unit
    base_unit: str = ""  # "kg", "l" oder "Stück"
    promo: str = ""  # z. B. "5+1 gratuit" oder "11.12 - 18.12"
    category: str = ""
    image: str = ""
    country: str = ""
    ean: str = ""  # Barcode, falls bekannt
    match: str = ""  # gleicher Artikel in anderen Ländern, z. B. "aldi:7079"
    # nur bei selbst erfassten Preisen:
    regular_price: float | None = None  # Standardpreis
    offer_price: float | None = None  # Angebotspreis
    valid_until: str = ""  # Angebot gültig bis (JJJJ-MM-TT)
    entered: str = ""  # erfasst am (JJJJ-MM-TT)
    id: str = field(default="")

    def __post_init__(self) -> None:
        if not self.id:
            self.id = self.shop + "-" + hashlib.sha1(self.url.encode()).hexdigest()[:10]

    def to_dict(self) -> dict:
        return {k: v for k, v in asdict(self).items() if v not in ("", None)}


class PoliteSession:
    """requests-Session, die robots.txt beachtet und zwischen Anfragen wartet."""

    def __init__(self, delay: float = DELAY_SECONDS) -> None:
        self.s = requests.Session()
        self.s.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "de,fr;q=0.8"})
        self.delay = delay
        self._robots: dict[str, urllib.robotparser.RobotFileParser] = {}
        self._last: dict[str, float] = {}

    def allowed(self, url: str) -> bool:
        host = urlparse(url).scheme + "://" + urlparse(url).netloc
        if host not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                r = self.s.get(host + "/robots.txt", timeout=20)
                rp.parse(r.text.splitlines() if r.ok else [])
            except requests.RequestException:
                rp.parse([])
            self._robots[host] = rp
        return self._robots[host].can_fetch(USER_AGENT, url)

    def _wait(self, url: str) -> None:
        if not self.allowed(url):
            raise PermissionError(f"robots.txt verbietet: {url}")
        host = urlparse(url).netloc
        wait = self._last.get(host, 0) + self.delay - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        self._last[host] = time.monotonic()

    def post_json(self, url: str, payload: dict, headers: dict | None = None) -> dict:
        self._wait(url)
        r = self.s.post(url, json=payload, headers=headers or {}, timeout=30)
        r.raise_for_status()
        return r.json()

    def get_json(self, url: str, headers: dict | None = None) -> dict:
        self._wait(url)
        r = self.s.get(url, headers=headers or {}, timeout=30)
        r.raise_for_status()
        return r.json()

    def get(self, url: str) -> requests.Response:
        if not self.allowed(url):
            raise PermissionError(f"robots.txt verbietet: {url}")
        host = urlparse(url).netloc
        wait = self._last.get(host, 0) + self.delay - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        r = self.s.get(url, timeout=30)
        self._last[host] = time.monotonic()
        r.raise_for_status()
        return r


_NUM = re.compile(r"(\d+(?:[.,]\d+)?)")


def parse_price(text: str | None) -> float | None:
    """'1,29' / '1.29' / '–,88' / '12,99*' -> float."""
    if not text:
        return None
    t = text.replace("–", "0").replace("-,", "0,").replace("\u00a0", " ")
    m = _NUM.search(t)
    return float(m.group(1).replace(",", ".")) if m else None


_UNIT_FACTORS = {
    "kg": ("kg", 1), "g": ("kg", 1000), "l": ("l", 1), "liter": ("l", 1), "ml": ("l", 1000), "cl": ("l", 100),
    "stück": ("Stück", 1), "stk": ("Stück", 1), "pce": ("Stück", 1), "pc": ("Stück", 1), "ct": ("Stück", 1), "pièce": ("Stück", 1), "piece": ("Stück", 1),
}


def parse_unit_price(text: str | None) -> tuple[float | None, str]:
    """Grundpreis normalisieren auf je kg / je l / je Stück.

    Versteht u. a. 'par l = 1.04', 'par 100 g = 0.89', '1 kg = 9,78 ohne App',
    '1 l (1,65 € je 1 l)', '(0,45 € je 100 g)'.
    """
    if not text:
        return None, ""
    t = text.lower().replace("\u00a0", " ")
    patterns = [
        # "1,37 €/l" oder "8,19 €/kg"
        r"(?P<price>\d+[.,]\d+)\s*€\s*/\s*(?P<qty>\d+(?:[.,]\d+)?)?\s*(?P<unit>kg|g|ml|cl|liter|l|stück|stk|pce|pc|pièce)\b",
        # "... 1,65 € je 100 g"
        r"(?P<price>\d+[.,]\d+)\s*€?\s*je\s*(?P<qty>\d+(?:[.,]\d+)?)?\s*(?P<unit>kg|g|ml|cl|liter|l|stück|stk)\b",
        # "par 100 g = 0.89" / "1 kg = 9,78"
        r"(?:par\s*)?(?P<qty>\d+(?:[.,]\d+)?)?\s*(?P<unit>kg|g|ml|cl|liter|l|stück|stk|pièce|piece)\s*=\s*(?P<price>\d*[.,]\d+|\d+)",
    ]
    for p in patterns:
        m = re.search(p, t)
        if m:
            price = float(m.group("price").replace(",", "."))
            qty = float((m.group("qty") or "1").replace(",", "."))
            base, factor = _UNIT_FACTORS[m.group("unit")]
            return round(price / qty * factor, 2), base
    return None, ""


_QTY = re.compile(r"(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|l|cl|ml|stück|stk|st)\b", re.I)
_QTY_UNITS = {"kg": ("kg", 1), "g": ("kg", 1000), "l": ("l", 1), "cl": ("l", 100), "ml": ("l", 1000),
              "stück": ("Stück", 1), "stk": ("Stück", 1), "st": ("Stück", 1)}


def unit_from_quantity(price: float, qty: str | None) -> tuple[float | None, str]:
    """Grundpreis aus Preis und Menge: (1,29 €, '500 g') -> (2,58, 'kg')."""
    m = _QTY.search(qty or "")
    if not m:
        return None, ""
    base, factor = _QTY_UNITS[m.group(3).lower()]
    amount = int(m.group(1) or 1) * float(m.group(2).replace(",", ".")) / factor
    return (round(price / amount, 2), base) if amount else (None, "")
