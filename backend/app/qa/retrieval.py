from __future__ import annotations

import asyncio
import html
import re
import time
from collections import OrderedDict
from urllib.parse import urlencode

import httpx

from ingest.wikitext import plain

SOURCES = {
    "comics": "https://marvel.fandom.com/api.php",
    "mcu": "https://marvelcinematicuniverse.fandom.com/api.php",
}
_cache: OrderedDict[str, tuple[float, list[dict]]] = OrderedDict()
_lock = asyncio.Lock()
_last_request = 0.0


async def passages(question: str, subject: str, titles: list[str] | None = None) -> list[dict]:
    source = "mcu" if re.search(r"\bmcu\b|cinematic|199999", question, re.I) else "comics"
    terms = re.findall(r"[\w'-]+", subject)[:12]
    if not terms:
        return []
    query = " ".join(terms)
    targets = [t[:300] for t in (titles or [])[:3]] if source == "comics" else []
    key = f"{source}:{query}:{targets}"
    if key in _cache and time.monotonic() - _cache[key][0] < 3600:
        return _cache[key][1]
    global _last_request
    async with _lock:
        await asyncio.sleep(max(0, 1 - (time.monotonic() - _last_request)))
        _last_request = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
                response = await client.get(SOURCES[source], params={
                    "action": "query", "format": "json", "prop": "revisions",
                    **({"titles": "|".join(targets)} if targets else
                       {"generator": "search", "gsrsearch": query, "gsrnamespace": 0, "gsrlimit": 3}),
                    "rvprop": "ids|content", "rvslots": "main", "rvsection": 0,
                }, headers={"User-Agent": "AskTheMultiverse/1.0 (cited public wiki retrieval)"})
                response.raise_for_status()
                pages = response.json().get("query", {}).get("pages", {})
        except (httpx.HTTPError, ValueError, AttributeError):
            return []
    result = []
    if not isinstance(pages, dict):
        return []
    for page in pages.values():
        revisions = page.get("revisions") or []
        revision = revisions[0].get("revid") if revisions else None
        content = revisions[0].get("slots", {}).get("main", {}).get("*", "") if revisions else ""
        text = html.unescape(plain(str(content)[:30000]))[:1800].strip()
        if len(text) < 80 or not isinstance(revision, int):
            continue
        result.append({"title": str(page.get("title", "")), "text": text,
                       "url": SOURCES[source].replace("api.php", "index.php") + "?" + urlencode({"oldid": revision}),
                       "continuity": "MCU Wiki" if source == "mcu" else "Marvel Database (check page continuity)"})
    _cache[key] = (time.monotonic(), result)
    while len(_cache) > 128:
        _cache.popitem(last=False)
    return result


def evidence_answer(items: list[dict]) -> str:
    return "Source excerpts, not a verified complete answer to your question:\n\n" + "\n\n".join(
        f"[{i + 1}] {p['title']} - {p['continuity']}\n{p['text']}" for i, p in enumerate(items))
