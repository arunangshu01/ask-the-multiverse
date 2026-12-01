import asyncio

import httpx
import pytest

from app.qa import retrieval


@pytest.mark.parametrize("payload,expected", [
    ({"query": {"pages": {"1": {"title": "Thor", "revisions": [{"revid": 42, "slots": {"main": {"*": "'''Recorded''' evidence " * 8}}}]}}}}, 1),
    ({"query": {"pages": {"1": {"title": "Thor", "extract": "No revision"}}}}, 0),
    ({"error": {"code": "unsupported"}}, 0),
])
def test_retrieval_requires_revision_and_fixed_source(monkeypatch, payload, expected):
    retrieval._cache.clear()
    retrieval._last_request = 0
    requested = []
    original = httpx.AsyncClient

    def respond(request):
        requested.append(request)
        return httpx.Response(200, json=payload)

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original(transport=httpx.MockTransport(respond), **kwargs))
    result = asyncio.run(retrieval.passages("MCU Thor", "Thor https://untrusted.example"))
    assert len(result) == expected
    assert str(requested[0].url).startswith("https://marvelcinematicuniverse.fandom.com/api.php?")
    if result:
        assert result[0]["url"] == "https://marvelcinematicuniverse.fandom.com/index.php?oldid=42"
        assert result[0]["text"] == ("Recorded evidence " * 8).strip()


def test_retrieval_fails_closed_on_source_outage(monkeypatch):
    retrieval._cache.clear()
    retrieval._last_request = 0
    original = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original(
        transport=httpx.MockTransport(lambda req: httpx.Response(503)), **kwargs))
    assert asyncio.run(retrieval.passages("Thor", "Thor")) == []
