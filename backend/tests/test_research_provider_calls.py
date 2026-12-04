"""Research's cost in provider calls.

The production Polygon key allows about five calls a minute, so these pin how
many calls a stock page spends, and that a rate limit never overwrites a good
cached summary with an empty one.
"""
import time
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app.database import PriceClose, PriceCoverage, SessionLocal, StockSummary
from app.main import ROLE_ADMIN, SESSION_COOKIE_NAME, app, create_app_session_token
from app.services import portfolio, polygon_client as polygon_module, stock_data_client as client_module
from app.services.polygon_client import polygon_client
from app.services.stock_data_client import stock_data_client

SECRET = "secret"
TICKER = "ZZRC"


class _Response:
    def __init__(self, url, status=200):
        self.url = url
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise polygon_module.requests.HTTPError(f"{self.status_code} for {self.url}")

    def json(self):
        if "/v3/reference/tickers/" in self.url:
            return {"status": "OK", "results": {"name": "Zed Corp", "ticker": TICKER}}
        if "/v3/reference/tickers" in self.url:
            return {"results": [{"ticker": TICKER, "name": "Zed Corp"}]}
        if "/aggs/" in self.url and "/prev" not in self.url:
            stamp = int((time.time() - 2 * 86400) * 1000)
            return {"results": [{"t": stamp, "o": 10, "h": 12, "l": 9, "c": 11.0, "v": 100}]}
        if "/prev" in self.url:
            return {"results": [{"c": 11.0}]}
        return {"results": []}


@pytest.fixture()
def provider(monkeypatch):
    """A fake Polygon that records every call; `limited` paths answer 429."""
    state = {"calls": [], "limited": set()}

    def fake_get(url, params=None, timeout=None, **_kwargs):
        path = url.replace(polygon_module.PolygonClient.BASE_URL, "")
        state["calls"].append(path)
        status = 429 if any(part in path for part in state["limited"]) else 200
        return _Response(url, status)

    monkeypatch.setenv("APP_AUTH_PASSWORD", SECRET)
    monkeypatch.setattr(polygon_module.requests, "get", fake_get)
    monkeypatch.setattr(polygon_client, "api_key", "test-key")
    monkeypatch.setattr(stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(stock_data_client.finnhub, "is_configured", lambda: False)
    monkeypatch.setattr(portfolio, "_rate_limited_until", None)
    getattr(stock_data_client, "_search_cache", {}).clear()
    db = SessionLocal()
    try:
        for model, column in ((StockSummary, StockSummary.ticker), (PriceClose, PriceClose.ticker), (PriceCoverage, PriceCoverage.symbol)):
            db.query(model).filter(column == TICKER).delete()
        db.commit()
    finally:
        db.close()
    return state


def _client():
    client = TestClient(app)
    client.cookies.set(SESSION_COOKIE_NAME, create_app_session_token("palmer", SECRET, role=ROLE_ADMIN))
    return client


def test_a_stock_page_costs_four_calls_and_a_second_look_costs_none(provider):
    client = _client()
    assert client.get(f"/api/stocks/{TICKER}").status_code == 200
    prices = client.get(f"/api/stocks/{TICKER}/prices", params={"days": 365})
    assert prices.status_code == 200 and prices.json()["prices"][-1]["close"] == 11.0
    # Details, a year of bars and financials for the summary, then the chart's
    # bars once into the shared stored closes. No previous-close call: the
    # bars already hold the latest close.
    assert len(provider["calls"]) == 4
    assert not any(call.endswith("/prev") for call in provider["calls"])

    provider["calls"].clear()
    client.get(f"/api/stocks/{TICKER}")
    client.get(f"/api/stocks/{TICKER}/prices", params={"days": 365})
    assert provider["calls"] == []


def test_the_summary_is_served_from_cache_for_hours_not_a_minute(provider):
    client = _client()
    client.get(f"/api/stocks/{TICKER}")
    db = SessionLocal()
    try:
        row = db.query(StockSummary).filter(StockSummary.ticker == TICKER).one()
        row.fetched_at -= timedelta(minutes=30)
        db.commit()
    finally:
        db.close()
    provider["calls"].clear()
    client.get(f"/api/stocks/{TICKER}")
    assert provider["calls"] == []


def test_a_rate_limited_refresh_keeps_the_good_summary(provider):
    client = _client()
    client.get(f"/api/stocks/{TICKER}")
    db = SessionLocal()
    try:
        row = db.query(StockSummary).filter(StockSummary.ticker == TICKER).one()
        row.fetched_at -= timedelta(hours=5)
        db.commit()
    finally:
        db.close()
    # The bars call is the one refused: it used to come back empty, and the
    # summary was saved over the cached one with no price.
    provider["limited"].add("/range/")
    body = client.get(f"/api/stocks/{TICKER}").json()
    assert body["summary"]["current_price"] == 11.0
    db = SessionLocal()
    try:
        row = db.query(StockSummary).filter(StockSummary.ticker == TICKER).one()
        # The year's range comes from those bars: it used to be saved as
        # nothing over the cached 9-12.
        assert (row.price_52w_low, row.price_52w_high) == (9, 12)
    finally:
        db.close()


def test_search_suggestions_are_remembered_by_query(provider):
    client = _client()
    for query in ("ZZ", "ZZR", "zz"):
        assert client.get("/api/stocks/search", params={"q": query}).status_code == 200
    assert len(provider["calls"]) == 2
