"""Personal portfolio: the privacy boundary, the CSV importer, and the math.

The invariant: a portfolio is only ever served to its owner. Anonymous
callers get a JSON 403 on every route, and another account's transaction is
a 404 — including to the admin.
"""
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import accounts
from app.database import SessionLocal
from app.main import ROLE_ADMIN, ROLE_MEMBER, SESSION_COOKIE_NAME, app, create_app_session_token
from app.services import portfolio

ADMIN = "palmer"
SECRET = "secret"
PRICES = {"AAPL": 200.0, "MSFT": 400.0, "NVDA": 100.0}
# The autouse fixture swaps quotes for fixed prices; one test needs the real one.
REAL_QUOTES = portfolio.quotes


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("APP_AUTH_USERNAME", ADMIN)
    monkeypatch.setenv("APP_AUTH_PASSWORD", SECRET)
    monkeypatch.delenv("LOCAL_SITE_ROOT", raising=False)
    monkeypatch.delenv("LOCAL_AUTH_USER", raising=False)
    # No live bitcoin price unless a test gives one.
    monkeypatch.setattr(portfolio, "_coingecko_hourly", lambda: [])
    monkeypatch.setattr(portfolio, "_coinbase_hourly", lambda: [])
    # No provider calls: a fixed price per ticker.
    monkeypatch.setattr(portfolio, "quotes", lambda db, positions: {
        t: {
            "price": PRICES.get(t), "name": t, "sector": "Technology", "asOf": None,
            "status": "live" if t in PRICES else "unavailable", "day": None, "dayStart": None,
        }
        for t in positions
    })


def _member_client() -> TestClient:
    name = f"pf{uuid.uuid4().hex[:10]}"
    db = SessionLocal()
    try:
        accounts.create_user(db, name, "correct-horse-battery")
    finally:
        db.close()
    client = TestClient(app)
    client.cookies.set(SESSION_COOKIE_NAME, create_app_session_token(name, SECRET, role=ROLE_MEMBER))
    return client


def _admin_client() -> TestClient:
    client = TestClient(app)
    client.cookies.set(SESSION_COOKIE_NAME, create_app_session_token(ADMIN, SECRET, role=ROLE_ADMIN))
    return client


def _buy(client, ticker="AAPL", shares=10, price=150.0, day="2026-01-05", side="buy"):
    response = client.post("/api/stocks/portfolio/transactions", json={
        "ticker": ticker, "side": side, "shares": shares, "price": price, "trade_date": day,
    })
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.parametrize("method,path", [
    ("get", "/api/stocks/portfolio"),
    ("get", "/api/stocks/portfolio/history"),
    ("get", "/api/stocks/portfolio/transactions"),
    ("post", "/api/stocks/portfolio/import"),
    ("post", "/api/stocks/portfolio/transactions"),
    ("delete", "/api/stocks/portfolio/transactions/1"),
    ("delete", "/api/stocks/portfolio/holdings"),
    ("delete", "/api/stocks/portfolio"),
    ("get", "/api/stocks/portfolio/positions"),
    ("get", "/api/stocks/portfolio/upcoming"),
    ("get", "/api/stocks/portfolio/watchlist"),
    ("post", "/api/stocks/portfolio/watchlist"),
    ("delete", "/api/stocks/portfolio/watchlist/AAPL"),
    ("put", "/api/stocks/portfolio/accounts"),
    ("get", "/api/stocks/portfolio/export?kind=positions"),
])
def test_anonymous_callers_get_a_json_403(method, path):
    response = getattr(TestClient(app), method)(path)
    assert response.status_code == 403
    assert response.json()["detail"] == "Sign in to see your portfolio."


def test_portfolio_route_is_not_swallowed_by_the_ticker_route():
    body = _member_client().get("/api/stocks/portfolio").json()
    assert body["positions"] == [] and "totals" in body


def test_a_portfolio_is_never_served_to_another_account():
    owner, other, admin = _member_client(), _member_client(), _admin_client()
    _buy(owner)
    tx_id = owner.get("/api/stocks/portfolio/transactions").json()["rows"][0]["id"]

    for stranger in (other, admin):
        assert stranger.get("/api/stocks/portfolio").json()["positions"] == []
        assert stranger.get("/api/stocks/portfolio/transactions").json()["total"] == 0
        assert stranger.delete(f"/api/stocks/portfolio/transactions/{tx_id}").status_code == 404
        stranger.delete("/api/stocks/portfolio")

    assert [p["ticker"] for p in owner.get("/api/stocks/portfolio").json()["positions"]] == ["AAPL"]


def test_average_cost_and_realized_gain():
    client = _member_client()
    _buy(client, shares=10, price=100.0, day="2026-01-05")
    _buy(client, shares=10, price=200.0, day="2026-02-05")
    body = _buy(client, shares=5, price=300.0, day="2026-03-05", side="sell")

    (aapl,) = body["positions"]
    assert aapl["shares"] == 15
    assert aapl["avgCost"] == pytest.approx(150.0)
    assert aapl["marketValue"] == pytest.approx(3000.0)
    assert aapl["gain"] == pytest.approx(3000.0 - 2250.0)
    assert aapl["realizedGain"] == pytest.approx(5 * (300 - 150))
    assert body["totals"]["realizedGain"] == pytest.approx(750.0)


def test_transactions_on_or_before_the_snapshot_are_not_counted_twice():
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nAAPL,10,1500\n", "kind": "holdings", "as_of": "2026-06-30",
    })
    _buy(client, shares=10, price=150.0, day="2026-06-01")  # already in the snapshot
    body = _buy(client, shares=5, price=180.0, day="2026-07-15")

    (aapl,) = body["positions"]
    assert aapl["shares"] == 15
    assert aapl["costBasis"] == pytest.approx(1500 + 900)
    assert body["transactionsIgnored"] == 1
    rows = client.get("/api/stocks/portfolio/transactions").json()["rows"]
    assert [t["counted"] for t in rows] == [True, False]


def test_weights_and_sectors_add_up():
    client = _member_client()
    _buy(client, "AAPL", shares=10)
    body = _buy(client, "MSFT", shares=5)
    assert body["totals"]["marketValue"] == pytest.approx(10 * 200 + 5 * 400)
    assert sum(p["weight"] for p in body["positions"]) == pytest.approx(1.0)
    assert body["sectors"][0]["weight"] == pytest.approx(1.0)


def test_unpriced_position_never_reads_as_a_loss():
    client = _member_client()
    _buy(client, "AAPL", shares=1, price=100.0)
    body = _buy(client, "ZZZZ", shares=1, price=100.0)
    zzzz = next(p for p in body["positions"] if p["ticker"] == "ZZZZ")
    assert zzzz["marketValue"] is None and zzzz["gain"] is None
    assert body["totals"]["gain"] == pytest.approx(100.0)


# ── the importer ────────────────────────────────────────────────────────────

FIDELITY_POSITIONS = """﻿Account Number,Account Name,Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total,Average Cost Basis,Type
Z123,Individual,SPAXX**,HELD IN MONEY MARKET,,,"$1,204.11",,,Cash
Z123,Individual,AAPL,APPLE INC,10,$200.00,"$2,000.00","$1,500.00",$150.00,Cash
Z456,Roth IRA,AAPL,APPLE INC,5,$200.00,"$1,000.00",$900.00,$180.00,Margin
Z456,Roth IRA,NVDA,NVIDIA CORP,20,$100.00,"$2,000.00",--,--,Cash
,,Pending Activity,,,,$12.00,,,

"Date downloaded Oct-26-2026"
"""

SCHWAB_HISTORY = """"Transactions  for account Individual ...123 as of 10/26/2026"
"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"
"10/01/2026 as of 09/30/2026","Buy","MSFT","MICROSOFT CORP","3","$410.00","$1.00","-$1,231.00"
"09/15/2026","Sell","AAPL","APPLE INC","2","$220.00","","$440.00"
"09/10/2026","Qualified Dividend","AAPL","APPLE INC","","","","$5.00"
"09/01/2026","Reinvest Shares","VTI","VANGUARD TOTAL","0.5","","","-$140.00"
"""


def test_brokerage_positions_export_auto_detects_as_holdings():
    parsed = portfolio.parse_csv(FIDELITY_POSITIONS)
    assert parsed["kind"] == "holdings"
    assert [r["ticker"] for r in parsed["rows"]] == ["AAPL", "AAPL", "NVDA"]
    assert parsed["rows"][0]["cost_basis"] == 1500.0
    assert parsed["rows"][2]["cost_basis"] is None
    reasons = [s["reason"] for s in parsed["skipped"]]
    assert "cash or money market" in reasons


def test_holdings_upload_merges_accounts_and_replaces_the_snapshot():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": FIDELITY_POSITIONS}).json()
    assert body["imported"]["kind"] == "holdings" and body["imported"]["count"] == 2
    aapl = next(p for p in body["portfolio"]["positions"] if p["ticker"] == "AAPL")
    assert aapl["shares"] == 15 and aapl["costBasis"] == pytest.approx(2400.0)

    body = client.post("/api/stocks/portfolio/import", json={"csv": "Ticker,Shares\nMSFT,1\n"}).json()
    assert [p["ticker"] for p in body["portfolio"]["positions"]] == ["MSFT"]


def test_brokerage_history_export_auto_detects_as_transactions():
    parsed = portfolio.parse_csv(SCHWAB_HISTORY)
    assert parsed["kind"] == "transactions"
    rows = {r["ticker"]: r for r in parsed["rows"]}
    msft = rows["MSFT"]
    assert {k: msft[k] for k in ("ticker", "asset", "side", "shares", "price", "fees", "trade_date", "amount", "notes")} == {
        "ticker": "MSFT", "asset": "stock", "side": "buy", "shares": 3.0, "price": 410.0, "fees": 1.0,
        "trade_date": date(2026, 10, 1), "amount": 1231.0, "notes": "MICROSOFT CORP",
    }
    aapl = [r for r in parsed["rows"] if r["ticker"] == "AAPL"]
    # The export is newest first; rows come out in the order they happened.
    assert [r["side"] for r in aapl] == ["dividend", "sell"]
    assert aapl[0]["amount"] == pytest.approx(5.0) and aapl[0]["shares"] == 0.0
    # Price from the amount when the export leaves it blank.
    assert rows["VTI"]["price"] == pytest.approx(280.0)
    assert parsed["skipped"] == []


def test_a_file_without_the_needed_columns_is_a_clear_422():
    client = _member_client()
    response = client.post("/api/stocks/portfolio/import", json={"csv": "Name,Amount\nFoo,1\n"})
    assert response.status_code == 422
    assert "Symbol" in response.json()["detail"]


# ── value over time ─────────────────────────────────────────────────────────


def _flat_history(monkeypatch, closes, calls=None):
    """Every ticker closes at closes[ticker] on every weekday of the window."""
    from datetime import timedelta

    def fake(ticker, start, end):
        if ticker not in closes:
            return []  # the benchmark, unless a test prices it
        if calls is not None:
            calls.append(ticker)
        days = (end - start).days + 1
        return [
            (start + timedelta(days=i), closes[ticker])
            for i in range(days) if (start + timedelta(days=i)).weekday() < 5
        ]

    _reset_prices(monkeypatch)
    monkeypatch.setattr(portfolio, "_fetch_closes", fake)


def _reset_prices(monkeypatch):
    from app.database import PriceClose

    db = SessionLocal()
    try:
        db.query(PriceClose).delete()
        db.commit()
    finally:
        db.close()
    from app.database import PriceCoverage, PriceMark

    db = SessionLocal()
    try:
        db.query(PriceCoverage).delete()
        db.query(PriceMark).delete()
        db.commit()
    finally:
        db.close()
    portfolio._meta.clear()
    portfolio._settled.clear()
    portfolio._price_retry.clear()
    monkeypatch.setattr(portfolio, "_rate_limited_until", None)
    monkeypatch.setattr(portfolio, "_bitcoin_next", None)
    monkeypatch.setattr(portfolio, "_fetch_meta", lambda t: {"name": t, "sector": "Technology"})


def test_history_is_member_only():
    assert TestClient(app).get("/api/stocks/portfolio/history").status_code == 403


def test_history_follows_trades_from_the_first_one(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 10.0})
    client = _member_client()
    today = portfolio.utc_today()
    first = today - timedelta(days=30)
    while first.weekday() >= 5:
        first -= timedelta(days=1)
    _buy(client, shares=2, price=10.0, day=first.isoformat())
    _buy(client, shares=3, price=10.0, day=(today - timedelta(days=7)).isoformat())

    body = client.get("/api/stocks/portfolio/history").json()
    assert body["complete"] is True
    assert body["points"][0] == {
        "date": first.isoformat(), "value": 20.0, "invested": 20.0, "estimated": False, "flow": 20.0,
        "benchmark": None,
    }
    assert body["points"][-1]["value"] == 50.0


def test_history_rolls_a_snapshot_back_through_earlier_trades(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 10.0})
    client = _member_client()
    today = portfolio.utc_today()
    client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity\nAAPL,10\n", "kind": "holdings", "as_of": today.isoformat(),
    })
    # Bought 4 of the 10 twenty days ago: before that, only 6 were held.
    _buy(client, shares=4, price=10.0, day=(today - timedelta(days=20)).isoformat())

    points = client.get("/api/stocks/portfolio/history").json()["points"]
    assert points[0]["value"] == 60.0
    assert points[-1]["value"] == 100.0


def test_history_waits_until_every_ticker_has_prices(monkeypatch):
    tickers = "ABCDEFGHIJ"
    _flat_history(monkeypatch, {t: 1.0 for t in tickers})
    client = _member_client()
    rows = "\n".join(f"{t},1" for t in tickers)
    client.post("/api/stocks/portfolio/import", json={"csv": f"Symbol,Quantity\n{rows}\n", "kind": "holdings"})

    # Each request spends a few provider calls, never all ten at once.
    first = client.get("/api/stocks/portfolio/history").json()
    # Drawn as it fills in: unpriced tickers are estimated from trade prices.
    assert first["complete"] is False and first["retryAfter"] and first["pending"]
    for _ in range(5):
        body = client.get("/api/stocks/portfolio/history").json()
        if body["complete"]:
            break
    assert body["complete"] is True and body["points"][-1]["value"] == 10.0


def test_stored_closes_are_not_fetched_again(monkeypatch):
    calls = []
    _flat_history(monkeypatch, {"AAPL": 10.0}, calls)
    client = _member_client()
    _buy(client, shares=1, price=10.0)
    client.get("/api/stocks/portfolio/history")
    client.get("/api/stocks/portfolio/history")
    assert calls == ["AAPL"]


def test_a_rate_limit_pauses_fetching_and_leaves_tickers_pending(monkeypatch):
    from app.services.polygon_client import PolygonRateLimited

    calls = []

    def limited(ticker, start, end):
        calls.append(ticker)
        raise PolygonRateLimited(ticker)

    _reset_prices(monkeypatch)
    monkeypatch.setattr(portfolio, "_fetch_closes", limited)
    client = _member_client()
    _buy(client, "AAPL", shares=1)

    body = client.get("/api/stocks/portfolio/history").json()
    assert body["complete"] is False and body["pending"] == ["AAPL"]
    assert body["retryAfter"] > 2
    client.get("/api/stocks/portfolio/history")
    assert calls == ["AAPL"]  # no second call inside the cooldown


def test_the_breakdown_prices_positions_from_stored_closes(monkeypatch):
    _flat_history(monkeypatch, {"AAPL": 12.0})
    monkeypatch.setattr(portfolio, "quotes", REAL_QUOTES)
    client = _member_client()
    body = _buy(client, "AAPL", shares=2, price=10.0)
    (aapl,) = body["positions"]
    assert aapl["price"] == 12.0 and aapl["marketValue"] == 24.0 and aapl["sector"] == "Technology"


# ── a full multi-broker history, like the one the importer was fixed for ────

MULTI_BROKER = """date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes
2017-02-06,Uploaded CSV,Robinhood,buy,NVDA,10,25.00,250.00,0,,10 shares of NVDA purchased
2018-05-01,Uploaded CSV,Robinhood,sell,NVDA,4,60.00,240.00,0,135.00,4 shares of NVDA sold
2020-01-02,M1 Finance,M1 Finance My Portfolio,buy,VOO,0.12345,300.00,37.04,0,,0.12345 shares of VOO purchased
2021-03-01,BTC transactions CSV,Crypto Account,buy,BTC,0.01,50000.00,500.00,1.50,,Bought BTC
2025-01-06,Robinhood,Robinhood individual,buy,IBIT call $100,2,4.10,8.20,0,,IBIT $100 Call 3/21/2025
2025-12-10,Robinhood,Robinhood Roth IRA,buy,Twenty One Capital,40,11.50,460.00,0,,Twenty One Capital Class A purchased
"""


def test_a_multi_broker_history_imports_every_row_with_its_details():
    parsed = portfolio.parse_csv(MULTI_BROKER)
    assert parsed["kind"] == "transactions" and parsed["skipped"] == []
    by_ticker = {r["ticker"]: r for r in parsed["rows"]}
    assert set(by_ticker) == {"NVDA", "VOO", "BTC", "IBIT call $100", "Twenty One Capital"}
    assert by_ticker["BTC"]["asset"] == "crypto" and by_ticker["BTC"]["fees"] == 1.5
    assert by_ticker["Twenty One Capital"]["asset"] == "other"
    assert by_ticker["VOO"]["shares"] == pytest.approx(0.12345)
    sell = next(r for r in parsed["rows"] if r["side"] == "sell")
    assert (sell["account"], sell["source"], sell["realized_reported"]) == ("Robinhood", "Uploaded CSV", 135.0)


def test_uploading_the_same_history_twice_adds_nothing_the_second_time():
    client = _member_client()
    first = client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER}).json()["imported"]
    second = client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER}).json()["imported"]
    assert (first["added"], second["added"], second["duplicates"]) == (6, 0, 6)


def test_a_real_upload_replaces_the_sample_trades():
    client = _member_client()
    sample = "Date,Action,Symbol,Quantity,Price,Source\n2026-01-05,Buy,AAPL,20,228,Sample\n"
    client.post("/api/stocks/portfolio/import", json={"csv": sample})
    imported = client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER}).json()["imported"]
    assert imported["removedSample"] == 1
    assert client.get("/api/stocks/portfolio/transactions").json()["total"] == 6


def test_the_breakdown_reports_accounts_years_closed_and_reported_gains():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER}).json()["portfolio"]
    assert {a["name"] for a in body["accounts"]} >= {"Robinhood", "Crypto Account", "Robinhood Roth IRA"}
    assert [y["year"] for y in body["years"]][:2] == [2025, 2021]
    nvda_sell_realized = 4 * 60.0 - 4 * 25.0
    assert body["reportedRealized"] == {"count": 1, "reported": 135.0, "computed": pytest.approx(nvda_sell_realized)}
    assert body["totals"]["realizedGain"] == pytest.approx(nvda_sell_realized)
    # The option was bought and never sold here, so it is still open.
    assert "IBIT call $100" in {p["ticker"] for p in body["positions"]}


def test_the_trade_list_pages_and_filters():
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER})
    page = client.get("/api/stocks/portfolio/transactions", params={"limit": 2}).json()
    assert page["total"] == 6 and len(page["rows"]) == 2
    assert page["rows"][0]["ticker"] == "Twenty One Capital"  # newest first
    sells = client.get("/api/stocks/portfolio/transactions", params={"side": "sell"}).json()
    assert sells["total"] == 1 and sells["rows"][0]["realized"] == pytest.approx(140.0)
    crypto = client.get("/api/stocks/portfolio/transactions", params={"asset": "crypto"}).json()
    assert [r["ticker"] for r in crypto["rows"]] == ["BTC"]
    by_year = client.get("/api/stocks/portfolio/transactions", params={"year": 2017}).json()
    assert by_year["total"] == 1
    found = client.get("/api/stocks/portfolio/transactions", params={"q": "class a"}).json()
    assert found["total"] == 1


def test_history_reaches_back_to_the_first_trade_and_estimates_without_closes(monkeypatch):
    _reset_prices(monkeypatch)
    # The provider has nothing: every point is valued at trade prices.
    monkeypatch.setattr(portfolio, "_fetch_closes", lambda symbol, start, end: [])
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={"csv": MULTI_BROKER})
    body = client.get("/api/stocks/portfolio/history").json()
    assert body["points"][0]["date"] == "2017-02-06"
    assert body["points"][0]["value"] == 250.0 and body["points"][0]["estimated"] is True
    assert body["points"][0]["invested"] == 250.0


def test_a_sell_with_nothing_on_record_does_not_erase_later_gains():
    client = _member_client()
    _buy(client, "AAPL", shares=5, price=100.0, day="2020-01-02", side="sell")  # no buy before it
    _buy(client, "AAPL", shares=10, price=100.0, day="2020-02-03")
    body = _buy(client, "AAPL", shares=4, price=150.0, day="2020-03-02", side="sell")
    assert body["oversold"] == ["AAPL"]
    assert body["totals"]["realizedGain"] == pytest.approx(4 * 50.0)
    assert body["realizedByTicker"][0]["realizedGain"] == pytest.approx(200.0)


# ── stock splits ────────────────────────────────────────────────────────────


@pytest.fixture
def _splits(monkeypatch):
    """The provider answers with NVDA's two splits; nothing for anyone else."""
    from app.database import PriceClose, SplitCheck, StockSplit

    db = SessionLocal()
    try:
        for model in (SplitCheck, StockSplit, PriceClose):
            db.query(model).delete()
        db.commit()
    finally:
        db.close()
    nvda = [(date(2021, 7, 20), 1.0, 4.0), (date(2024, 6, 10), 1.0, 10.0)]
    monkeypatch.setattr(portfolio, "_fetch_splits", lambda ticker: nvda if ticker == "NVDA" else [])


def test_trades_before_a_split_are_counted_in_todays_shares(_splits):
    client = _member_client()
    _buy(client, "NVDA", shares=10, price=200.0, day="2020-01-02")    # before both: x40
    _buy(client, "NVDA", shares=5, price=400.0, day="2023-01-03")     # before the second: x10
    body = _buy(client, "NVDA", shares=10, price=120.0, day="2024-06-10")  # on the split day: as is
    (nvda,) = body["positions"]
    assert nvda["shares"] == pytest.approx(10 * 40 + 5 * 10 + 10)
    # Splits move shares, not money: the cost basis is what was paid.
    assert nvda["costBasis"] == pytest.approx(2000 + 2000 + 1200)
    assert body["splits"]["tradesAdjusted"] == 2
    assert [a["ratio"] for a in body["splits"]["applied"]] == [10.0, 4.0]

    rows = client.get("/api/stocks/portfolio/transactions").json()["rows"]
    oldest = rows[-1]
    assert (oldest["shares"], oldest["adjustedShares"], oldest["splitFactor"]) == (10, 400, 40)
    assert oldest["adjustedPrice"] == pytest.approx(5.0)


def test_a_sell_after_a_split_realizes_against_adjusted_cost(_splits):
    client = _member_client()
    _buy(client, "NVDA", shares=10, price=400.0, day="2023-01-03")       # 100 shares at $40
    body = _buy(client, "NVDA", shares=50, price=100.0, day="2024-07-01", side="sell")
    assert body["oversold"] == []
    assert body["totals"]["realizedGain"] == pytest.approx(50 * (100 - 40))
    assert body["positions"][0]["shares"] == pytest.approx(50)


def test_a_trade_the_source_already_adjusted_is_left_alone(_splits, monkeypatch):
    from app.database import PriceClose

    db = SessionLocal()
    try:
        # The split-adjusted close on the trade's day: $5 (a $200 share / 40).
        db.add(PriceClose(ticker="NVDA", day=date(2020, 1, 2), close=5.0))
        db.commit()
    finally:
        db.close()
    client = _member_client()
    body = _buy(client, "NVDA", shares=400, price=5.1, day="2020-01-02")  # already in today's shares
    assert body["positions"][0]["shares"] == pytest.approx(400)
    assert body["splits"]["alreadyAdjusted"] == 1 and body["splits"]["tradesAdjusted"] == 0


def test_a_holdings_snapshot_from_before_a_split_scales_up(_splits):
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nNVDA,10,4000\n", "kind": "holdings", "as_of": "2024-01-02",
    }).json()["portfolio"]
    assert body["positions"][0]["shares"] == pytest.approx(100)
    assert body["positions"][0]["costBasis"] == pytest.approx(4000)


def test_known_splits_stand_in_until_the_provider_answers(monkeypatch):
    from app.database import SplitCheck, StockSplit

    db = SessionLocal()
    try:
        for model in (SplitCheck, StockSplit):
            db.query(model).delete()
        db.commit()
    finally:
        db.close()

    def unavailable(ticker):
        raise RuntimeError("no provider")

    monkeypatch.setattr(portfolio, "_fetch_splits", unavailable)
    client = _member_client()
    body = _buy(client, "AAPL", shares=1, price=400.0, day="2020-08-28")  # AAPL split 4-for-1 on 2020-08-31
    assert body["positions"][0]["shares"] == pytest.approx(4)


# ── duplicates across sources ───────────────────────────────────────────────

TWO_FEEDS = """date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes
2023-02-21,M1 Finance,M1 Finance My Portfolio,buy,TGT,0.00906,169.88,1.54,0,,PURCHASED
2023-02-21,Uploaded CSV,Imported Account,buy,TGT,0.00906,169.89,1.54,0,,0.00906 shares of TGT purchased.
2023-03-01,Uploaded CSV,Imported Account,buy,TGT,1.2,166.55,199.86,0,,1.2 shares of TGT purchased.
2025-05-02,Uploaded CSV,Imported Account,sell,TGT,1.20905,98.14,118.66,0,,1.20905 shares of TGT sold.
2025-08-12,Uploaded CSV,Robinhood,buy,NVDA,5,182.08,910.40,0,,
2025-08-13,Robinhood,Robinhood individual,buy,NVDA,5,182.08,910.40,0,,buy 5 shares of NVIDIA
2025-09-02,Robinhood,Robinhood individual,buy,NVDA,1,170.00,170.00,0,,buy 1 share
2025-09-03,Robinhood,Robinhood individual,buy,NVDA,1,170.00,170.00,0,,buy 1 share
"""


def test_one_trade_from_two_feeds_is_counted_once():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": TWO_FEEDS}).json()["portfolio"]
    held = {p["ticker"]: p["shares"] for p in body["positions"]}
    # NVDA: the export's 5 and the feed's 5 a day later are one buy; the two
    # 1-share buys are both real (same source, so never paired).
    assert held["NVDA"] == pytest.approx(7)
    # TGT: a cent apart is still the same buy, and with it counted once the
    # sell closes the position, rounding sliver and all.
    assert "TGT" not in held
    assert [c["ticker"] for c in body["closedPositions"]] == ["TGT"]
    assert body["duplicates"]["count"] == 2
    assert body["transactionCount"] == 6

    rows = client.get("/api/stocks/portfolio/transactions", params={"limit": 20}).json()["rows"]
    tagged = [r for r in rows if r["duplicateOf"]]
    assert {(r["ticker"], r["source"]) for r in tagged} == {("TGT", "Uploaded CSV"), ("NVDA", "Robinhood")}
    assert all(not r["counted"] for r in tagged)


def test_a_name_that_repeats_a_tickers_trades_is_counted_as_that_ticker():
    # One feed files the stock by name, the other export by ticker; the
    # name's feed also has the later buys and the sale that closed it.
    csv = """date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes
2025-12-09,Uploaded CSV,Robinhood,buy,XXI,25,11.02,275.50,0,,
2025-12-10,Uploaded CSV,Robinhood,buy,XXI,25,12.00,300.00,0,,
2025-12-10,Robinhood,Robinhood individual,buy,Twenty One Capital,25,11.02,275.50,0,,buy 25 shares of Twenty One Capital
2025-12-11,Robinhood,Robinhood individual,buy,Twenty One Capital,25,12.00,300.00,0,,buy 25 shares of Twenty One Capital
2026-01-21,Robinhood,Robinhood individual,buy,Twenty One Capital,25,8.40,210.00,0,,buy 25 shares of Twenty One Capital
2026-07-22,Robinhood,Robinhood individual,sell,Twenty One Capital,75,4.80,360.00,0,,sell 75 shares of Twenty One Capital
"""
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": csv}).json()["portfolio"]
    assert body["aliases"] == [{"name": "Twenty One Capital", "ticker": "XXI"}]
    assert body["positions"] == []
    assert [c["ticker"] for c in body["closedPositions"]] == ["XXI"]
    assert body["duplicates"]["count"] == 2
    sale = client.get("/api/stocks/portfolio/transactions", params={"side": "sell"}).json()["rows"][0]
    assert (sale["ticker"], sale["aliasOf"]) == ("Twenty One Capital", "XXI")


def test_a_name_is_not_matched_to_a_ticker_on_one_coincidence():
    csv = """date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes
2025-12-09,Uploaded CSV,Robinhood,buy,AAPL,1,200.00,200,0,,
2025-12-09,Robinhood,Robinhood individual,buy,Some Fund,1,200.00,200,0,,
2025-12-20,Robinhood,Robinhood individual,buy,Some Fund,3,50.00,150,0,,
2026-01-20,Robinhood,Robinhood individual,buy,Some Fund,3,52.00,156,0,,
"""
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": csv}).json()["portfolio"]
    assert body["aliases"] == []
    assert {p["ticker"] for p in body["positions"]} == {"AAPL", "Some Fund"}


# ── older history from Tiingo ───────────────────────────────────────────────


def test_tiingo_closes_are_split_adjusted_and_nothing_else(monkeypatch):
    from app.services import tiingo_client as tiingo

    rows = [
        {"date": "2024-06-06T00:00:00.000Z", "close": 1200.0, "splitFactor": 1.0, "adjClose": 119.0},
        {"date": "2024-06-07T00:00:00.000Z", "close": 1210.0, "splitFactor": 1.0, "adjClose": 120.0},
        {"date": "2024-06-10T00:00:00.000Z", "close": 121.0, "splitFactor": 10.0, "adjClose": 121.0},
        {"date": "2024-06-11T00:00:00.000Z", "close": 122.0, "splitFactor": 1.0, "adjClose": 122.0},
    ]
    monkeypatch.setattr(tiingo.TiingoClient, "_get", lambda self, path, params: rows)
    closes = tiingo.TiingoClient().get_daily_closes("NVDA", date(2024, 6, 6))
    assert closes == [
        (date(2024, 6, 6), 120.0), (date(2024, 6, 7), 121.0),
        (date(2024, 6, 10), 121.0), (date(2024, 6, 11), 122.0),
    ]


@pytest.fixture
def _backfill(monkeypatch):
    """Polygon has only the last few weeks; Tiingo has everything."""
    from datetime import timedelta

    from app.database import PriceBackfill

    _reset_prices(monkeypatch)
    db = SessionLocal()
    try:
        db.query(PriceBackfill).delete()
        db.commit()
    finally:
        db.close()
    today = portfolio.utc_today()
    recent_from = today - timedelta(days=30)

    def weekdays(start, end, close):
        return [(start + timedelta(days=i), close) for i in range((end - start).days + 1) if (start + timedelta(days=i)).weekday() < 5]

    monkeypatch.setattr(portfolio, "_fetch_closes", lambda symbol, start, end: weekdays(max(start, recent_from), end, 20.0))
    calls = []

    def tiingo(symbol, start):
        calls.append(symbol)
        return weekdays(start, today, 10.0), [], []

    monkeypatch.setattr(portfolio, "_fetch_old_history", tiingo)
    monkeypatch.setattr(portfolio, "backfill_configured", lambda: True)
    monkeypatch.setattr(portfolio, "_backfill_paused_until", None)
    return calls


def test_old_days_come_from_the_backfill_and_recent_ones_from_polygon(_backfill):
    client = _member_client()
    # MSFT: no split since, so 2 shares are 2 shares.
    _buy(client, "MSFT", shares=2, price=10.0, day="2020-03-02")
    points = client.get("/api/stocks/portfolio/history").json()["points"]
    assert points[0]["date"] == "2020-03-02"
    assert points[0] == {
        "date": "2020-03-02", "value": 20.0, "invested": 20.0, "estimated": False, "flow": 20.0,
        "benchmark": 10.0,
    }
    # The last weeks are Polygon's closes, not Tiingo's for the same days.
    assert points[-1]["value"] == 40.0
    assert not any(p["estimated"] for p in points)
    client.get("/api/stocks/portfolio/history")
    assert _backfill == ["MSFT", "SPY"]  # asked once each, stored; the benchmark too


def test_a_spent_tiingo_allowance_pauses_the_backfill(_backfill, monkeypatch):
    from app.services.tiingo_client import TiingoRateLimited

    def spent(symbol, start):
        _backfill.append(symbol)
        raise TiingoRateLimited("hourly allocation")

    monkeypatch.setattr(portfolio, "_fetch_old_history", spent)
    client = _member_client()
    _buy(client, "AAPL", shares=1, price=10.0, day="2020-03-02")
    body = client.get("/api/stocks/portfolio/history").json()
    assert body["backfilling"] == ["AAPL"] and body["complete"] is False
    assert body["retryAfter"] >= 60
    client.get("/api/stocks/portfolio/history")
    assert _backfill == ["AAPL"]  # paused: not asked again yet


def test_day_change_counts_trades_from_their_own_price():
    from types import SimpleNamespace as Tx

    # Held 10 overnight at a $100 close; bought 5 at $104 today; now $105.
    change, base = portfolio._day_change(15, 105.0, 100.0, [Tx(side="buy", shares=5, price=104.0)])
    assert change == pytest.approx(10 * 5 + 5 * 1)
    assert base == pytest.approx(10 * 100 + 5 * 104)
    # Sold 4 of 10 at $103 today; the other 6 closed at $105.
    change, base = portfolio._day_change(6, 105.0, 100.0, [Tx(side="sell", shares=4, price=103.0)])
    assert change == pytest.approx(6 * 5 + 4 * 3)
    assert base == pytest.approx(1000.0)


def test_breakdown_shows_each_positions_day_change(monkeypatch):
    monkeypatch.setattr(portfolio, "quotes", lambda db, positions: {
        t: {
            "price": PRICES[t], "name": t, "sector": "Technology", "asOf": "2026-10-27",
            "status": "live", "day": date(2026, 10, 27), "dayStart": PRICES[t] * 0.98,
        }
        for t in positions
    })
    client = _member_client()
    _buy(client, ticker="AAPL", shares=10, price=150.0)
    _buy(client, ticker="MSFT", shares=1, price=300.0)

    body = client.get("/api/stocks/portfolio").json()
    aapl = next(p for p in body["positions"] if p["ticker"] == "AAPL")
    assert aapl["dayChange"] == pytest.approx(10 * 4.0)
    assert aapl["dayChangePct"] == pytest.approx(4.0 / 196.0)
    msft = next(p for p in body["positions"] if p["ticker"] == "MSFT")
    assert msft["dayChange"] == pytest.approx(8.0)


def test_a_holding_is_member_only_and_only_the_callers():
    assert TestClient(app).get("/api/stocks/portfolio/holding", params={"ticker": "AAPL"}).status_code == 403
    owner = _member_client()
    _buy(owner, ticker="AAPL", shares=10, price=150.0)
    assert _member_client().get("/api/stocks/portfolio/holding", params={"ticker": "AAPL"}).status_code == 404
    assert _admin_client().get("/api/stocks/portfolio/holding", params={"ticker": "AAPL"}).status_code == 404


def test_a_holding_has_its_closes_trades_and_position(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    today = portfolio.utc_today()
    _buy(client, ticker="AAPL", shares=10, price=150.0, day=(today - timedelta(days=60)).isoformat())
    _buy(client, ticker="AAPL", shares=4, price=180.0, day=(today - timedelta(days=20)).isoformat(), side="sell")

    body = client.get("/api/stocks/portfolio/holding", params={"ticker": "aapl"}).json()
    assert body["ticker"] == "AAPL" and body["open"] is True
    assert [t["side"] for t in body["trades"]] == ["buy", "sell"]
    assert body["trades"][1]["realized"] == pytest.approx(4 * 30.0)
    assert body["position"]["shares"] == 6
    assert body["position"]["avgCost"] == pytest.approx(150.0)
    assert body["position"]["marketValue"] == pytest.approx(6 * 200.0)
    # A year of closes at least, reaching back past the first trade.
    assert body["closes"][0]["date"] <= (today - timedelta(days=360)).isoformat()
    assert body["performance"]["1Y"] == pytest.approx(0.0)


def test_a_closed_holding_still_has_its_page(monkeypatch):
    _flat_history(monkeypatch, {"MSFT": 400.0})
    client = _member_client()
    _buy(client, ticker="MSFT", shares=2, price=300.0)
    _buy(client, ticker="MSFT", shares=2, price=350.0, side="sell")

    body = client.get("/api/stocks/portfolio/holding", params={"ticker": "MSFT"}).json()
    assert body["open"] is False
    assert body["position"]["realizedGain"] == pytest.approx(100.0)
    assert body["position"]["marketValue"] is None


# ── dividends, tax lots, sectors, watchlist, export ─────────────────────────

DIVIDEND_HISTORY = """Date,Action,Symbol,Quantity,Price,Amount
{buy},Buy,AAPL,10,150,-1500
{div1},Qualified Dividend,AAPL,,,$2.50
{div2},Cash Dividend,AAPL,,,$2.50
"""


def _dividend_client():
    from datetime import timedelta

    today = portfolio.utc_today()
    client = _member_client()
    csv_text = DIVIDEND_HISTORY.format(
        buy=(today - timedelta(days=500)).isoformat(),
        div1=(today - timedelta(days=400)).isoformat(),
        div2=(today - timedelta(days=30)).isoformat(),
    )
    body = client.post("/api/stocks/portfolio/import", json={"csv": csv_text}).json()
    return client, body, csv_text


def test_dividends_are_income_not_shares():
    client, body, csv_text = _dividend_client()
    data = body["portfolio"]
    aapl = data["positions"][0]
    assert aapl["shares"] == 10 and aapl["costBasis"] == pytest.approx(1500.0)
    assert aapl["dividends"] == pytest.approx(5.0)
    assert data["dividends"]["total"] == pytest.approx(5.0)
    assert data["dividends"]["trailing12m"] == pytest.approx(2.5)
    assert data["dividends"]["yield"] == pytest.approx(2.5 / 2000.0)
    assert data["totals"]["withdrawn"] == 0
    rows = client.get("/api/stocks/portfolio/transactions", params={"side": "dividend"}).json()["rows"]
    assert [r["amount"] for r in rows] == [2.5, 2.5]
    # The same file again adds nothing.
    again = client.post("/api/stocks/portfolio/import", json={"csv": csv_text}).json()
    assert again["imported"]["count"] == 0


def test_a_dividend_is_money_out_of_the_value_history(monkeypatch):
    _flat_history(monkeypatch, {"AAPL": 150.0})
    client, _, _ = _dividend_client()
    points = client.get("/api/stocks/portfolio/history").json()["points"]
    assert sum(p["flow"] for p in points) == pytest.approx(1500.0 - 5.0)


def test_tax_lots_are_first_in_first_out_with_their_terms():
    from datetime import timedelta

    today = portfolio.utc_today()
    client = _member_client()
    _buy(client, shares=10, price=100.0, day=(today - timedelta(days=500)).isoformat())
    _buy(client, shares=10, price=250.0, day=(today - timedelta(days=100)).isoformat())
    body = _buy(client, shares=4, price=210.0, day=(today - timedelta(days=50)).isoformat(), side="sell")
    taxes = body["taxes"]
    assert [(lot["shares"], lot["term"]) for lot in taxes["lots"]] == [(6, "long"), (10, "short")]
    assert taxes["long"] == pytest.approx(6 * (200 - 100))
    assert taxes["short"] == pytest.approx(10 * (200 - 250))
    assert taxes["lots"][1]["longTermOn"] == portfolio.long_term_from(today - timedelta(days=100)).isoformat()


def test_capital_gains_by_year_split_by_term():
    client = _member_client()
    csv_text = "\n".join([
        "date,type,security,quantity,price,fees_usd",
        "2022-01-10,buy,AAPL,10,100,0",
        "2023-06-01,buy,AAPL,10,200,0",
        # All 10 of the first lot, long-term, and 5 of the second, short-term,
        # with the fee shared across them.
        "2023-09-01,sell,AAPL,15,180,3",
        "2024-05-01,sell,AAPL,2,150,0",
        # Three are left: the other seven were never bought, so have no gain.
        "2025-02-03,sell,AAPL,10,210,0",
    ])
    body = client.post("/api/stocks/portfolio/import", json={"csv": csv_text}).json()
    years = body["portfolio"]["taxes"]["byYear"]
    assert [(y["year"], y["sales"]) for y in years] == [(2025, 1), (2024, 1), (2023, 1)]
    assert [y["long"] for y in years] == pytest.approx([30, 0, 10 * 80 - 2])
    assert [y["short"] for y in years] == pytest.approx([0, -100, 5 * -20 - 1])
    assert [y["total"] for y in years] == pytest.approx([30, -100, 697])


def test_capital_gains_from_a_snapshot_have_no_term_and_need_a_cost():
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nAAPL,10,1000\nMSFT,10,\n", "kind": "holdings", "as_of": "2025-06-30",
    })
    _buy(client, "MSFT", shares=1, price=300.0, day="2025-08-01", side="sell")
    body = _buy(client, "AAPL", shares=4, price=150.0, day="2025-08-01", side="sell")
    assert body["taxes"]["byYear"] == [
        {"year": 2025, "short": 0.0, "long": 0.0, "unknown": pytest.approx(200), "total": pytest.approx(200), "sales": 1},
    ]


def test_long_term_starts_the_day_after_the_anniversary_leap_years_included():
    from datetime import date

    assert portfolio.long_term_from(date(2025, 12, 19)) == date(2026, 12, 20)
    # A year with a Feb 29 in it is 366 days long: still the day after.
    assert portfolio.long_term_from(date(2023, 3, 15)) == date(2024, 3, 16)
    assert portfolio.long_term_from(date(2024, 2, 29)) == date(2025, 3, 1)


def test_familiar_sectors_and_unclassified(monkeypatch):
    monkeypatch.setattr(portfolio, "quotes", REAL_QUOTES)
    monkeypatch.setattr(portfolio, "_company", lambda db, tickers, budget: {t: {"name": t, "sector": "Manufacturing"} for t in tickers})
    _flat_history(monkeypatch, {"XOM": 100.0, "ZZZZ": 10.0})
    client = _member_client()
    _buy(client, "XOM", shares=1, price=90.0)
    body = _buy(client, "ZZZZ", shares=1, price=9.0)
    sectors = {p["ticker"]: p["sector"] for p in body["positions"]}
    assert sectors == {"XOM": "Energy", "ZZZZ": "Manufacturing"}


def test_the_watchlist_is_per_member_and_flags_crossed_alerts():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/watchlist", json={"ticker": "nvda", "alert_above": 90}).json()
    assert [(i["ticker"], i["triggered"]) for i in body["items"]] == [("NVDA", "above")]
    body = client.post("/api/stocks/portfolio/watchlist", json={"ticker": "MSFT", "alert_below": 300}).json()
    assert [(i["ticker"], i["triggered"]) for i in body["items"]] == [("MSFT", None), ("NVDA", "above")]
    assert _member_client().get("/api/stocks/portfolio/watchlist").json()["items"] == []
    assert _member_client().delete("/api/stocks/portfolio/watchlist/NVDA").status_code == 404
    body = client.delete("/api/stocks/portfolio/watchlist/NVDA").json()
    assert [i["ticker"] for i in body["items"]] == ["MSFT"]
    assert client.post("/api/stocks/portfolio/watchlist", json={"ticker": "CASH"}).status_code == 422


def test_exports_are_csv_of_positions_and_realized_gains():
    from datetime import timedelta

    today = portfolio.utc_today()
    client = _member_client()
    _buy(client, shares=10, price=100.0, day=(today - timedelta(days=500)).isoformat())
    _buy(client, shares=4, price=180.0, day=(today - timedelta(days=10)).isoformat(), side="sell")
    positions = client.get("/api/stocks/portfolio/export", params={"kind": "positions"})
    assert positions.headers["content-type"].startswith("text/csv")
    lines = positions.text.strip().splitlines()
    assert lines[0].startswith("Symbol,Name,Shares") and lines[1].startswith("AAPL,AAPL,6.000000,200.00,1200.00")
    realized = client.get("/api/stocks/portfolio/export", params={"kind": "realized"}).text.strip().splitlines()
    assert realized[1].split(",")[1:] == ["AAPL", "4.000000", "180.00", "720.00", "0.00", "320.00", "Long", ""]


def test_the_position_brief_is_shares_and_average_cost_of_open_positions():
    client = _member_client()
    _buy(client, "AAPL", shares=10, price=100.0)
    _buy(client, "MSFT", shares=2, price=300.0)
    _buy(client, "MSFT", shares=2, price=350.0, day="2026-02-02", side="sell")
    brief = client.get("/api/stocks/portfolio/positions").json()["positions"]
    assert list(brief) == ["AAPL"]
    assert {k: brief["AAPL"][k] for k in ("shares", "avgCost", "price")} == {"shares": 10, "avgCost": 100.0, "price": None}
    assert _member_client().get("/api/stocks/portfolio/positions").json()["positions"] == {}


def test_the_position_brief_carries_the_trackers_stored_price(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=1, price=150.0, day=(portfolio.utc_today() - timedelta(days=90)).isoformat())
    client.get("/api/stocks/portfolio/history")
    aapl = client.get("/api/stocks/portfolio/positions").json()["positions"]["AAPL"]
    assert aapl["price"] == 200.0 and aapl["dayChangePct"] == 0 and aapl["priceAsOf"] and set(aapl["spark"]) == {200.0}


def test_each_position_carries_its_last_month_of_closes(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    today = portfolio.utc_today()
    _buy(client, shares=1, price=150.0, day=(today - timedelta(days=90)).isoformat())
    client.get("/api/stocks/portfolio/history")
    spark = client.get("/api/stocks/portfolio").json()["positions"][0]["spark"]
    assert 15 <= len(spark) <= 23 and set(spark) == {200.0}


def _declare(ticker, rows):
    """Store a stock's dividend history as (ex-date, pay date, cash)."""
    from app.database import DividendCheck, StockDividend

    db = SessionLocal()
    try:
        db.query(StockDividend).filter(StockDividend.ticker == ticker).delete()
        db.query(DividendCheck).filter(DividendCheck.ticker == ticker).delete()
        for ex, pay, cash in rows:
            db.add(StockDividend(ticker=ticker, ex_date=ex, pay_date=pay, cash_amount=cash))
        db.add(DividendCheck(ticker=ticker, checked_at=portfolio._naive_now(), found=True))
        db.commit()
    finally:
        db.close()


def test_upcoming_lists_held_stocks_earnings_and_ex_dividend_dates_soonest_first(monkeypatch):
    from datetime import timedelta

    today = portfolio.utc_today()
    soon, later, past = (today + timedelta(days=d) for d in (3, 20, -2))
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio, "_calendar_cache", {})
    monkeypatch.setattr(portfolio, "_earnings_by_ticker", lambda start, end: {
        "AAPL": [{"date": later.isoformat(), "hour": "amc"}], "TSLA": [{"date": soon.isoformat(), "hour": "bmo"}],
    })
    _declare("AAPL", [(soon, later, 0.25), (past, None, 0.25)])
    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=10, price=150.0)
    events = client.get("/api/stocks/portfolio/upcoming").json()["events"]
    assert [(e["ticker"], e["kind"], e["date"]) for e in events] == [
        ("AAPL", "dividend", soon.isoformat()), ("AAPL", "earnings", later.isoformat()),
    ]
    assert events[0]["total"] == 2.5 and events[1]["hour"] == "amc"


def test_upcoming_keeps_a_dividend_gone_ex_until_it_is_paid(monkeypatch):
    from datetime import timedelta

    today = portfolio.utc_today()
    day = lambda d: today + timedelta(days=d)  # noqa: E731
    _declare("AAPL", [(day(-10), day(6), 0.25), (day(-30), day(-2), 0.25)])
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio, "_calendar_cache", {})
    monkeypatch.setattr(portfolio, "_earnings_by_ticker", lambda start, end: {})
    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=4, price=150.0)
    events = client.get("/api/stocks/portfolio/upcoming").json()["events"]
    assert [(e["date"], e["payDate"]) for e in events] == [(day(-10).isoformat(), day(6).isoformat())]


def test_history_carries_the_t_bill_rate_from_its_first_month(monkeypatch):
    from datetime import timedelta

    from app.services import treasury

    monkeypatch.setattr(treasury, "monthly_rates", lambda today=None: {"2000-01": 0.05, "2099-01": 0.04})
    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=1, price=150.0, day=(portfolio.utc_today() - timedelta(days=40)).isoformat())
    assert client.get("/api/stocks/portfolio/history").json()["riskFree"] == [{"month": "2099-01", "rate": 0.04}]


def test_t_bill_rates_parse_fred_csv_and_fall_back_to_empty(monkeypatch):
    from app.services import treasury

    monkeypatch.setattr(treasury.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(treasury, "_cache", {})
    monkeypatch.delenv("FRED_API_KEY", raising=False)
    monkeypatch.setattr(treasury, "_fetch_text", lambda url: "observation_date,TB3MS\n2026-09-01,4.12\n2026-10-01,.\n")
    assert treasury.monthly_rates() == {"2026-09": 0.0412}

    def down(url):
        raise OSError("offline")

    monkeypatch.setattr(treasury, "_cache", {})
    monkeypatch.setattr(treasury, "_fetch_text", down)
    assert treasury.monthly_rates() == {}


def test_a_failed_earnings_calendar_leaves_dividends_and_is_not_asked_again_at_once(monkeypatch):
    from datetime import timedelta

    calls = []

    def broken(start, end):
        calls.append(1)
        raise RuntimeError("down")

    soon = portfolio.utc_today() + timedelta(days=5)
    _declare("AAPL", [(soon, None, 0.25)])
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio, "_calendar_cache", {})
    monkeypatch.setattr(portfolio, "_earnings_by_ticker", broken)
    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=1, price=150.0)
    for _ in range(2):
        events = client.get("/api/stocks/portfolio/upcoming").json()["events"]
        assert [(e["kind"], e["date"]) for e in events] == [("dividend", soon.isoformat())]
    assert len(calls) == 1


def test_history_splits_each_ranges_gain_by_holding(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 200.0, "MSFT": 100.0})
    client = _member_client()
    today = portfolio.utc_today()
    _buy(client, "AAPL", shares=10, price=150.0, day=(today - timedelta(days=120)).isoformat())
    _buy(client, "MSFT", shares=5, price=120.0, day=(today - timedelta(days=120)).isoformat())
    attribution = client.get("/api/stocks/portfolio/history").json()["attribution"]
    assert attribution["ALL"]["rows"] == [{"ticker": "AAPL", "gain": 500.0}, {"ticker": "MSFT", "gain": -100.0}]
    assert attribution["1Y"] == attribution["ALL"] and attribution["ALL"]["capital"] == 2100.0
    assert attribution["1M"]["rows"] == []


def test_income_by_month_and_the_next_twelve_projected_on_todays_shares():
    from datetime import timedelta

    client, body, _ = _dividend_client()
    today = portfolio.utc_today()
    paid = today - timedelta(days=30)
    income = body["portfolio"]["dividends"]
    received = {m["month"]: m["amount"] for m in income["received"]}
    assert len(received) == 12 and received[paid.strftime("%Y-%m")] == 2.5 and sum(received.values()) == 2.5
    # Ten more shares bought after the payment: it comes again a year on, doubled.
    _buy(client, "AAPL", shares=10, price=200.0, day=(today - timedelta(days=10)).isoformat())
    income = client.get("/api/stocks/portfolio").json()["dividends"]
    projected = {m["month"]: m["amount"] for m in income["projected"]}
    assert len(projected) == 13 and income["projectedTotal"] == 5.0
    assert projected[(paid + timedelta(days=365)).strftime("%Y-%m")] == 5.0


def test_a_dividend_already_paid_this_month_is_still_in_the_next_twelve_months():
    from datetime import date
    from types import SimpleNamespace

    today = date(2026, 11, 16)
    paid = [SimpleNamespace(ticker="AAPL", trade_date=date(2026, m, 5), amount=8.75) for m in (2, 5, 8, 11)]
    income = portfolio._income_calendar(paid, [], {"AAPL": 35.0}, today)
    projected = {m["month"]: m["amount"] for m in income["projected"]}
    assert income["projectedTotal"] == 35.0
    assert projected["2027-11"] == 8.75 and projected["2026-11"] == 0.0


# ── 2026-11-13 review: each a bug that shipped ──────────────────────────────


def test_replacing_trades_with_a_file_of_no_usable_rows_keeps_them():
    client = _member_client()
    _buy(client)
    body = client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Date,Action\nAAPL,10,garbage,Buy\n", "kind": "transactions", "replace": True,
    }).json()
    assert body["imported"]["count"] == 0 and len(body["skipped"]) == 1
    assert body["portfolio"]["transactionCount"] == 1


def test_bitcoin_in_a_holdings_snapshot_is_crypto_not_the_btc_etf():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nBTC,0.5,30000\nAAPL,1,100\n", "kind": "holdings",
    }).json()
    assets = {p["ticker"]: p["asset"] for p in body["portfolio"]["positions"]}
    assert assets == {"BTC": "crypto", "AAPL": "stock"}
    assert portfolio.market_symbol("BTC", assets["BTC"]) == "X:BTCUSD"


def test_an_oversold_sell_leaves_the_chart_on_the_breakdowns_shares(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 10.0})
    client = _member_client()
    today = portfolio.utc_today()
    _buy(client, shares=10, price=10.0, day=(today - timedelta(days=30)).isoformat())
    _buy(client, shares=15, price=10.0, day=(today - timedelta(days=20)).isoformat(), side="sell")
    _buy(client, shares=10, price=10.0, day=(today - timedelta(days=10)).isoformat())
    assert client.get("/api/stocks/portfolio").json()["positions"][0]["shares"] == 10
    assert client.get("/api/stocks/portfolio/history").json()["points"][-1]["value"] == 100.0


def test_a_name_closed_before_the_snapshot_and_bought_again_keeps_the_invested_line(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 10.0, "MSFT": 10.0})
    client = _member_client()
    today = portfolio.utc_today()
    snap = today - timedelta(days=60)
    client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nAAPL,10,100\n", "kind": "holdings", "as_of": snap.isoformat(),
    })
    _buy(client, "MSFT", shares=5, price=10.0, day=(snap - timedelta(days=30)).isoformat())
    _buy(client, "MSFT", shares=5, price=12.0, day=(snap - timedelta(days=20)).isoformat(), side="sell")
    _buy(client, "MSFT", shares=5, price=10.0, day=(snap + timedelta(days=10)).isoformat())
    last = client.get("/api/stocks/portfolio/history").json()["points"][-1]
    assert last["invested"] == 150.0 and last["value"] == 150.0


def test_a_named_security_opens_its_holding_page():
    client = _member_client()
    _buy(client, ticker="IBIT call $100", shares=1, price=5.0)
    response = client.get("/api/stocks/portfolio/holding", params={"ticker": "IBIT call $100"})
    assert response.status_code == 200, response.text
    assert response.json()["asset"] == "other"
    assert client.get("/api/stocks/portfolio/holding", params={"ticker": "aapl"}).status_code == 404


def test_the_same_dividend_from_two_sources_counts_once():
    client = _member_client()
    csv = (
        "Symbol,Quantity,Price,Date,Action,Amount,Source\n"
        "MSFT,10,400,2026-01-05,Buy,4000,Feed A\n"
        "MSFT,10,400,2026-01-06,Buy,4000,Export B\n"
        "MSFT,0,0,2026-03-12,Dividend,8.30,Feed A\n"
        "MSFT,0,0,2026-03-12,Dividend,8.30,Export B\n"
        "MSFT,0,0,2026-06-11,Dividend,8.30,Feed A\n"
    )
    body = client.post("/api/stocks/portfolio/import", json={"csv": csv}).json()["portfolio"]
    assert body["positions"][0]["shares"] == 10
    assert body["dividends"]["count"] == 2 and body["dividends"]["total"] == 16.6
    rows = client.get("/api/stocks/portfolio/transactions", params={"side": "dividend"}).json()["rows"]
    assert sorted(r["counted"] for r in rows) == [False, True, True]


def test_realized_export_sells_snapshot_shares_first_with_an_unknown_term():
    from datetime import timedelta

    client = _member_client()
    today = portfolio.utc_today()
    snap = today - timedelta(days=30)
    client.post("/api/stocks/portfolio/import", json={
        "csv": "Symbol,Quantity,Cost Basis\nAAPL,10,1000\n", "kind": "holdings", "as_of": snap.isoformat(),
    })
    _buy(client, shares=5, price=150.0, day=(snap + timedelta(days=5)).isoformat())
    _buy(client, shares=10, price=200.0, day=(snap + timedelta(days=10)).isoformat(), side="sell")
    text = client.get("/api/stocks/portfolio/export", params={"kind": "realized"}).text
    assert text.splitlines()[1].split(",")[7] == "Unknown"


def test_a_failed_company_lookup_is_asked_again_later(monkeypatch):
    from datetime import timedelta

    monkeypatch.setattr(portfolio, "_rate_limited_until", None)
    portfolio._meta.pop("ZZZT", None)
    portfolio._meta_retry.pop("ZZZT", None)
    answers = [None, {"name": "Zed", "sector": "Technology"}]
    monkeypatch.setattr(portfolio, "_fetch_meta", lambda t: answers.pop(0))
    db = SessionLocal()
    try:
        assert portfolio._company(db, ["ZZZT"], portfolio._Budget(4))["ZZZT"]["name"] is None
        # Not asked again straight away...
        assert portfolio._company(db, ["ZZZT"], portfolio._Budget(4))["ZZZT"]["name"] is None and len(answers) == 1
        # ...but once the wait is over.
        portfolio._meta_retry["ZZZT"] = portfolio._now() - timedelta(seconds=1)
        assert portfolio._company(db, ["ZZZT"], portfolio._Budget(4))["ZZZT"]["name"] == "Zed"
    finally:
        db.close()


def _trade(ticker, side, shares, day):
    from types import SimpleNamespace

    return SimpleNamespace(ticker=ticker, side=side, shares=shares, trade_date=day)


def test_dividends_are_worked_out_from_shares_held_before_each_ex_date():
    from datetime import date

    today = date(2026, 11, 16)
    history = {"AAPL": [
        (date(2025, 2, 10), date(2025, 2, 24), 1.00),   # before the first buy
        (date(2025, 5, 10), date(2025, 5, 24), 0.50),   # 10 held
        (date(2025, 8, 10), date(2025, 8, 24), 0.50),   # bought 5 more on the ex-date: not entitled
        (date(2025, 11, 10), date(2025, 11, 24), 0.50), # 15 held, 3 sold since
        (date(2026, 11, 10), date(2026, 12, 1), 0.50),  # not paid yet
    ]}
    trades = [
        _trade("AAPL", "buy", 10, date(2025, 3, 1)),
        _trade("AAPL", "buy", 5, date(2025, 8, 10)),
        _trade("AAPL", "sell", 3, date(2025, 12, 1)),
    ]
    got = portfolio.estimate_dividends([], trades, [], {}, history, today)
    assert [(d.trade_date, d.amount) for d in got] == [
        (date(2025, 5, 24), 5.0), (date(2025, 8, 24), 5.0), (date(2025, 11, 24), 7.5),
    ]
    assert all(d.estimated and d.side == "dividend" for d in got)


def test_estimated_dividends_yield_to_recorded_ones_and_respect_splits():
    from datetime import date
    from types import SimpleNamespace

    today = date(2026, 11, 16)
    history = {"NVDA": [(date(2024, 3, 5), date(2024, 3, 27), 0.04), (date(2024, 9, 12), date(2024, 10, 3), 0.01)]}
    # 40 shares in today's terms; a 10-for-1 split on Jun 10, 2024.
    trades = [_trade("NVDA", "buy", 40, date(2024, 1, 2))]
    splits = {"NVDA": [(date(2024, 6, 10), 10.0)]}
    recorded = [SimpleNamespace(ticker="NVDA", trade_date=date(2024, 10, 3), amount=0.4)]
    got = portfolio.estimate_dividends([], trades, recorded, splits, history, today)
    assert [(d.trade_date, d.amount) for d in got] == [(date(2024, 3, 27), 0.16)]


def test_dividends_from_a_snapshot_back_out_later_trades():
    from datetime import date
    from types import SimpleNamespace

    today = date(2026, 11, 16)
    holdings = [SimpleNamespace(ticker="KO", shares=100, as_of=date(2026, 6, 30))]
    trades = [_trade("KO", "buy", 20, date(2026, 5, 1)), _trade("KO", "buy", 50, date(2026, 8, 1))]
    history = {"KO": [
        (date(2026, 3, 13), date(2026, 4, 1), 0.5),   # a year before the snapshot: 100 less May's 20
        (date(2026, 6, 13), date(2026, 7, 1), 0.5),   # the snapshot's 100: no trades from Jun 13 to Jun 30
        (date(2026, 9, 12), date(2026, 10, 1), 0.5),  # 100 + 50
    ]}
    got = portfolio.estimate_dividends(holdings, trades, [], {}, history, today)
    assert [(d.trade_date, d.amount) for d in got] == [(date(2026, 4, 1), 40.0), (date(2026, 7, 1), 50.0), (date(2026, 10, 1), 75.0)]


def test_breakdown_counts_public_dividends_and_says_which_are_estimated(monkeypatch):
    from datetime import timedelta

    today = portfolio.utc_today()
    ex, pay = today - timedelta(days=40), today - timedelta(days=20)
    from app.database import DividendCheck, StockDividend

    db = SessionLocal()
    try:
        db.query(StockDividend).delete()
        db.query(DividendCheck).delete()
        db.commit()
    finally:
        db.close()
    monkeypatch.setattr(portfolio, "_fetch_dividends", lambda ticker: [(ex, pay, 0.5)] if ticker == "AAPL" else [])
    _flat_history(monkeypatch, {"AAPL": 200.0})
    client = _member_client()
    _buy(client, shares=10, price=150.0, day=(today - timedelta(days=90)).isoformat())
    d = client.get("/api/stocks/portfolio").json()
    assert d["pendingDividends"] == 0
    assert d["dividends"]["total"] == 5.0 and d["dividends"]["estimatedCount"] == 1
    assert d["dividends"]["recent"] == [{"ticker": "AAPL", "date": pay.isoformat(), "amount": 5.0, "estimated": True}]


def test_dividend_history_falls_back_to_tiingo_when_polygon_fails_or_has_none(monkeypatch):
    from datetime import date

    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio.stock_data_client, "_require_real_data_configured", lambda: None)
    monkeypatch.setattr(portfolio.tiingo_client, "is_configured", lambda: True)
    monkeypatch.setattr(portfolio.tiingo_client, "get_dividends", lambda t: [(date(2025, 3, 3), None, 0.4)])

    def refused(ticker):
        raise RuntimeError("403 not on this plan")

    monkeypatch.setattr(portfolio.stock_data_client.polygon, "get_dividends", refused)
    assert portfolio._fetch_dividends("VTSAX") == [(date(2025, 3, 3), None, 0.4)]
    monkeypatch.setattr(portfolio.stock_data_client.polygon, "get_dividends", lambda t: [])
    assert portfolio._fetch_dividends("VTSAX") == [(date(2025, 3, 3), None, 0.4)]
    monkeypatch.setattr(portfolio.stock_data_client.polygon, "get_dividends", lambda t: [(date(2025, 3, 3), date(2025, 3, 20), 0.4)])
    assert portfolio._fetch_dividends("VTI") == [(date(2025, 3, 3), date(2025, 3, 20), 0.4)]


def test_a_failed_dividend_history_is_asked_again_within_hours_not_days():
    from datetime import timedelta
    from types import SimpleNamespace

    now = portfolio._naive_now()
    assert portfolio._dividend_check_due(SimpleNamespace(checked_at=now - timedelta(hours=2), found=False))
    assert not portfolio._dividend_check_due(SimpleNamespace(checked_at=now - timedelta(hours=2), found=True))
    assert portfolio._dividend_check_due(SimpleNamespace(checked_at=now - timedelta(days=4), found=True))


def test_two_refreshes_of_one_ticker_fetch_once_and_store_one_history(monkeypatch):
    # A page load and the background dividend worker can both find the same
    # ticker due. Both used to delete and re-insert its history and both
    # insert its check row: one 500'd on the primary key, and on Postgres the
    # two delete-and-insert cycles could leave the history in twice.
    import threading
    import time

    from app.database import DividendCheck, StockDividend

    ticker = f"Z{uuid.uuid4().hex[:4].upper()}"
    calls = []

    def slow_fetch(symbol):
        calls.append(symbol)
        time.sleep(0.2)
        return [(date(2026, 3, 1), date(2026, 3, 15), 0.5), (date(2026, 6, 1), date(2026, 6, 15), 0.5)]

    monkeypatch.setattr(portfolio, "_fetch_dividends", slow_fetch)
    errors = []

    def refresh():
        db = SessionLocal()
        try:
            portfolio.ensure_dividends(db, [ticker], portfolio._Budget(1))
        except Exception as exc:  # noqa: BLE001 - the assertion reports it
            errors.append(exc)
        finally:
            db.close()

    threads = [threading.Thread(target=refresh) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    db = SessionLocal()
    try:
        assert errors == []
        assert calls == [ticker]
        assert db.query(StockDividend).filter(StockDividend.ticker == ticker).count() == 2
        assert db.query(DividendCheck).filter(DividendCheck.ticker == ticker).count() == 1
    finally:
        db.close()


def _seed_closes(symbol, closes):
    from app.database import PriceClose, PriceCoverage

    db = SessionLocal()
    try:
        for day, close in closes:
            db.add(PriceClose(ticker=symbol, day=day, close=close))
        days = [d for d, _ in closes]
        db.add(PriceCoverage(symbol=symbol, requested_from=min(days), requested_to=max(days), checked_at=portfolio._naive_now()))
        db.commit()
    finally:
        db.close()


def _central(monkeypatch, *args):
    from datetime import datetime as dt

    at = dt(*args, tzinfo=portfolio.CENTRAL)
    monkeypatch.setattr(portfolio, "central_now", lambda: at)
    monkeypatch.setattr(portfolio, "central_today", lambda: at.date())


def test_a_stocks_day_is_its_latest_trading_day(monkeypatch):
    _reset_prices(monkeypatch)
    _seed_closes("AAPL", [(date(2026, 12, 15), 190.0), (date(2026, 12, 16), 200.0), (date(2026, 12, 17), 210.0)])
    db = SessionLocal()
    try:
        assert portfolio.day_start_prices(db, ["AAPL"], date(2026, 12, 17)) == {"AAPL": 200.0}
        # Friday before its close is in, and the weekend, still show Thursday's move.
        assert portfolio.day_start_prices(db, ["AAPL"], date(2026, 12, 18)) == {"AAPL": 200.0}
        assert portfolio.day_start_prices(db, ["AAPL"], date(2026, 12, 20)) == {"AAPL": 200.0}
        # Closes that stopped weeks ago aren't a day's change.
        assert portfolio.day_start_prices(db, ["AAPL"], date(2027, 1, 10)) == {}
    finally:
        db.close()


def test_the_breakdown_shows_the_last_trading_days_change_until_todays_close_is_in(monkeypatch):
    _reset_prices(monkeypatch)
    monkeypatch.setattr(portfolio, "quotes", REAL_QUOTES)
    monkeypatch.setattr(portfolio, "utc_today", lambda: date(2026, 12, 19))
    monkeypatch.setattr(portfolio, "_fetch_meta", lambda ticker: {"name": ticker, "sector": "Technology"})
    _central(monkeypatch, 2026, 12, 19, 9, 0)
    _seed_closes("AAPL", [(date(2026, 12, 17), 200.0), (date(2026, 12, 18), 210.0)])
    client = _member_client()
    _buy(client, ticker="AAPL", shares=10, price=150.0, day="2026-12-17")
    # Bought at Friday's close: no gain from Friday's move.
    _buy(client, ticker="AAPL", shares=2, price=210.0, day="2026-12-18")

    body = client.get("/api/stocks/portfolio").json()
    assert body["totals"]["dayChange"] == pytest.approx(100.0)
    assert body["totals"]["stockDay"] == "2026-12-18"
    assert body["totals"]["dayStart"] == "2026-12-19"
    assert sum(p["dayChange"] for p in body["positions"][0]["byKind"]) == pytest.approx(100.0)


def test_crypto_is_marked_at_midnight_central_and_the_day_starts_there(monkeypatch):
    from app.database import PriceMark

    _reset_prices(monkeypatch)
    _seed_closes("X:BTCUSD", [(date(2026, 12, 16), 100000.0), (date(2026, 12, 17), 101000.0)])
    # The midnight fetch finds today's bar has moved on.
    monkeypatch.setattr(portfolio, "_fetch_closes", lambda s, a, b: [(date(2026, 12, 17), 102000.0)])
    _central(monkeypatch, 2026, 12, 17, 0, 3)
    db = SessionLocal()
    try:
        assert portfolio.take_midnight_marks(db) == 1
        assert portfolio.take_midnight_marks(db) == 0  # once a day
        assert portfolio.day_start_prices(db, ["X:BTCUSD"], date(2026, 12, 17)) == {"X:BTCUSD": 102000.0}
        assert db.query(PriceMark).count() == 1
    finally:
        db.close()


def test_no_midnight_mark_after_the_window_and_a_missed_one_stands_in_from_the_last_close(monkeypatch):
    from app.database import PriceMark

    _reset_prices(monkeypatch)
    _seed_closes("X:BTCUSD", [(date(2026, 12, 16), 100000.0), (date(2026, 12, 17), 101000.0)])
    _central(monkeypatch, 2026, 12, 17, 9, 30)
    db = SessionLocal()
    try:
        assert portfolio.take_midnight_marks(db) == 0
        assert portfolio.day_start_prices(db, ["X:BTCUSD"], date(2026, 12, 17)) == {"X:BTCUSD": 100000.0}
        # Kept, so the day's start doesn't move once closes change.
        assert db.query(PriceMark).filter(PriceMark.day == date(2026, 12, 17)).one().price == 100000.0
    finally:
        db.close()


def _bitcoin_hours(*prices):
    from datetime import datetime as dt

    # Midnight Central on December 19 is 06:00 UTC.
    return [(dt(2026, 12, 19, hour, 0, 5, tzinfo=portfolio.timezone.utc), price) for hour, price in prices]


@pytest.mark.parametrize("coingecko_up", [True, False])
def test_bitcoins_change_runs_from_midnight_to_its_live_price(monkeypatch, coingecko_up):
    from datetime import datetime as dt

    _reset_prices(monkeypatch)
    monkeypatch.setattr(portfolio, "quotes", REAL_QUOTES)
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio, "utc_today", lambda: date(2026, 12, 19))
    monkeypatch.setattr(portfolio, "_now", lambda: dt(2026, 12, 19, 15, 10, tzinfo=portfolio.timezone.utc))
    # The provider has only finished days.
    _seed_closes("X:BTCUSD", [(date(2026, 12, 17), 99000.0), (date(2026, 12, 18), 100000.0)])
    hours = _bitcoin_hours((5, 90000.0), (6, 101000.0), (7, 95000.0), (15, 103000.0))
    calls = []

    def coingecko():
        calls.append(1)
        if not coingecko_up:
            raise RuntimeError("rate limited")
        return hours

    monkeypatch.setattr(portfolio, "_coingecko_hourly", coingecko)
    monkeypatch.setattr(portfolio, "_coinbase_hourly", lambda: hours)
    client = _member_client()
    _buy(client, ticker="BTC", shares=2, price=50000.0, day="2026-12-17")

    body = client.get("/api/stocks/portfolio").json()
    assert body["positions"][0]["price"] == 103000.0
    assert body["totals"]["dayChange"] == pytest.approx(4000.0)
    client.get("/api/stocks/portfolio")
    assert len(calls) == 1  # kept for five minutes


def test_bitcoin_shows_no_change_rather_than_zero_without_a_price_from_today(monkeypatch):
    from app.database import PriceMark

    _reset_prices(monkeypatch)
    _seed_closes("X:BTCUSD", [(date(2026, 12, 17), 99000.0), (date(2026, 12, 18), 100000.0)])
    db = SessionLocal()
    try:
        db.add(PriceMark(ticker="X:BTCUSD", day=date(2026, 12, 19), price=100000.0, taken_at=portfolio._naive_now()))
        db.commit()
        assert portfolio.day_start_prices(db, ["X:BTCUSD"], date(2026, 12, 19)) == {}
    finally:
        db.close()


def test_a_newer_value_for_a_stored_day_replaces_it(monkeypatch):
    from app.database import PriceClose

    _reset_prices(monkeypatch)
    db = SessionLocal()
    try:
        portfolio._store(db, "X:BTCUSD", [(date(2026, 12, 17), 101000.0)])
        portfolio._store(db, "X:BTCUSD", [(date(2026, 12, 16), 100000.0), (date(2026, 12, 17), 103000.0)])
        assert dict(db.query(PriceClose.day, PriceClose.close).filter(PriceClose.ticker == "X:BTCUSD")) == {
            date(2026, 12, 16): 100000.0, date(2026, 12, 17): 103000.0,
        }
    finally:
        db.close()


# ── retirement accounts ─────────────────────────────────────────────────────


def _kinds(body, ticker):
    position = next(p for p in body["positions"] if p["ticker"] == ticker)
    parts = {part["retirement"]: part for part in position["byKind"]}
    assert sum(p["shares"] for p in parts.values()) == pytest.approx(position["shares"])
    return parts


def _import(client, rows, **extra):
    csv = "date,source,account,type,security,quantity,price\n" + "\n".join(rows)
    response = client.post("/api/stocks/portfolio/import", json={"csv": csv, **extra})
    assert response.status_code == 200, response.text
    return response.json()["portfolio"]


@pytest.mark.parametrize("name,expected", [
    ("Robinhood Roth IRA", True), ("Traditional IRA", True), ("ROTH_IRA", True), ("Acme 401(k)", True),
    ("401k", True), ("403(b) plan", True), ("Rollover", True), ("Robinhood individual", False),
    ("Crypto Account", False), ("Miranda joint", False), ("Account 4017", False), ("No account", False),
])
def test_retirement_accounts_are_guessed_by_name(name, expected):
    assert portfolio.looks_like_retirement(name) is expected


def test_a_security_in_both_kinds_of_account_is_split_at_each_ones_cost():
    body = _import(_member_client(), [
        "2026-01-05,RH,Roth IRA,buy,AAPL,10,100", "2026-01-06,RH,Individual,buy,AAPL,5,160",
        "2026-02-06,RH,Individual,sell,AAPL,2,170", "2026-01-07,RH,Individual,buy,MSFT,1,300",
    ])
    parts = _kinds(body, "AAPL")
    assert (parts[True]["shares"], parts[True]["costBasis"]) == (10, pytest.approx(1000))
    assert (parts[False]["shares"], parts[False]["costBasis"]) == (3, pytest.approx(480))
    assert parts[True]["gain"] == pytest.approx(1000) and parts[False]["gain"] == pytest.approx(120)
    assert list(_kinds(body, "MSFT")) == [False]
    assert body["crossedKinds"] == []
    assert sum(part["weight"] for p in body["positions"] for part in p["byKind"]) == pytest.approx(1)


def test_a_sell_its_own_side_cannot_cover_comes_from_the_other_and_is_reported():
    body = _import(_member_client(), [
        "2026-01-05,RH,Roth IRA,buy,AAPL,10,100", "2026-02-06,RH,Individual,sell,AAPL,4,170",
    ])
    parts = _kinds(body, "AAPL")
    assert list(parts) == [True] and parts[True]["shares"] == 6
    assert body["crossedKinds"] == ["AAPL"]


def test_a_trade_from_two_feeds_is_retirement_if_either_names_one():
    body = _import(_member_client(), [
        "2026-01-05,Uploaded CSV,Imported Account,buy,AAPL,10,100", "2026-01-06,Robinhood,Roth IRA,buy,AAPL,10,100",
    ])
    assert body["duplicates"]["count"] == 1
    assert list(_kinds(body, "AAPL")) == [True]


def test_an_account_can_be_marked_by_its_owner_only():
    owner, other = _member_client(), _member_client()
    _import(owner, ["2026-01-05,RH,Brokerage,buy,AAPL,10,100"])
    url = "/api/stocks/portfolio/accounts"
    assert other.put(url, json={"name": "Brokerage", "retirement": True}).status_code == 404

    body = owner.put(url, json={"name": "Brokerage", "retirement": True}).json()
    assert body["accountKinds"] == [{"name": "Brokerage", "retirement": True, "guessed": False}]
    assert list(_kinds(body, "AAPL")) == [True]
    body = owner.put(url, json={"name": "Brokerage", "retirement": False}).json()
    assert list(_kinds(body, "AAPL")) == [False]

    owner.delete("/api/stocks/portfolio")
    body = _import(owner, ["2026-01-05,RH,Brokerage,buy,AAPL,10,100"])
    assert body["accountKinds"][0]["guessed"] is True


def test_a_holdings_statement_keeps_its_accounts():
    client = _member_client()
    body = client.post("/api/stocks/portfolio/import", json={"csv": FIDELITY_POSITIONS}).json()["portfolio"]
    parts = _kinds(body, "AAPL")
    assert (parts[True]["shares"], parts[True]["costBasis"]) == (5, pytest.approx(900))
    assert (parts[False]["shares"], parts[False]["costBasis"]) == (10, pytest.approx(1500))
    assert _kinds(body, "NVDA")[True]["costBasis"] is None
    assert [a["name"] for a in body["accountKinds"]] == ["Individual", "Roth IRA"]


def test_a_snapshot_from_before_accounts_were_kept_still_reads():
    from app.database import PortfolioHolding
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={"csv": "Ticker,Shares\nMSFT,1\n"})
    db = SessionLocal()
    try:
        row = db.query(PortfolioHolding).order_by(PortfolioHolding.id.desc()).first()
        assert row.ticker == "MSFT"
        row.accounts = None
        db.commit()
    finally:
        db.close()
    body = client.get("/api/stocks/portfolio").json()
    assert list(_kinds(body, "MSFT")) == [False]
    assert [a["name"] for a in body["accountKinds"]] == ["No account"]


# ── undoing a delete ────────────────────────────────────────────────────────


def test_undo_puts_a_deleted_trade_back_exactly():
    client = _member_client()
    csv = (
        "date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes\n"
        "2024-01-02,Export,Roth IRA,buy,AAPL,10,100,1000,0,,first\n"
        "2024-06-03,Export,Roth IRA,sell,AAPL,4,150,599.5,0.5,199.5,trimmed\n"
    )
    before = client.post("/api/stocks/portfolio/import", json={"csv": csv}).json()["portfolio"]
    rows = client.get("/api/stocks/portfolio/transactions").json()["rows"]
    sale = next(r for r in rows if r["side"] == "sell")

    deleted = client.delete(f"/api/stocks/portfolio/transactions/{sale['id']}").json()
    assert deleted["transactionCount"] == 1
    restored = client.post("/api/stocks/portfolio/transactions/restore", json=deleted["removed"])
    assert restored.status_code == 201
    assert restored.json()["totals"] == before["totals"]
    again = next(r for r in client.get("/api/stocks/portfolio/transactions").json()["rows"] if r["side"] == "sell")
    assert {k: v for k, v in again.items() if k != "id"} == {k: v for k, v in sale.items() if k != "id"}


def test_undo_restores_a_dividend_and_only_for_members():
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={"csv": (
        "date,type,security,quantity,price,amount\n2024-01-02,buy,AAPL,10,100,1000\n2024-02-02,dividend,AAPL,,,12.5\n"
    )})
    paid = next(r for r in client.get("/api/stocks/portfolio/transactions").json()["rows"] if r["side"] == "dividend")
    removed = client.delete(f"/api/stocks/portfolio/transactions/{paid['id']}").json()["removed"]
    assert TestClient(app).post("/api/stocks/portfolio/transactions/restore", json=removed).status_code == 403
    assert client.post("/api/stocks/portfolio/transactions/restore", json=removed).status_code == 201
    back = [r for r in client.get("/api/stocks/portfolio/transactions").json()["rows"] if r["side"] == "dividend"]
    assert [r["amount"] for r in back] == [12.5]


def test_the_session_check_never_runs_on_the_event_loop(monkeypatch):
    """Waiting there for a database connection froze the whole server."""
    import asyncio

    on_loop = []
    real = accounts.get_user

    def watched(db, username):
        try:
            asyncio.get_running_loop()
            on_loop.append(True)
        except RuntimeError:
            on_loop.append(False)
        return real(db, username)

    client = _member_client()
    monkeypatch.setattr(accounts, "get_user", watched)
    assert client.get("/api/stocks/portfolio").status_code == 200
    assert on_loop and not any(on_loop)


def test_request_logs_are_written_off_the_calling_thread(monkeypatch):
    """Uvicorn logs requests from the event loop; a write there could freeze it."""
    import logging
    import threading

    from app import log_handler

    wrote_on = []
    monkeypatch.setattr(log_handler, "SessionLocal", lambda: wrote_on.append(threading.current_thread()) or SessionLocal())
    handler = log_handler.DatabaseLogHandler()
    message = f"hello {uuid.uuid4().hex}"
    handler.emit(logging.LogRecord("app.test", logging.INFO, __file__, 1, message, None, None))
    assert handler.drain()
    assert wrote_on and threading.current_thread() not in wrote_on
    db = SessionLocal()
    try:
        assert db.query(log_handler.LogEntry).filter(log_handler.LogEntry.message == message).count() == 1
    finally:
        db.close()


def test_trades_are_found_by_the_name_the_page_shows():
    client = _member_client()
    client.post("/api/stocks/portfolio/import", json={"csv": (
        "date,type,security,quantity,price\n2024-01-02,buy,AAPL,10,100\n2024-01-03,buy,XOM,5,100\n2024-01-04,buy,BTC,1,40000\n"
    )})
    found = lambda q: [r["ticker"] for r in client.get("/api/stocks/portfolio/transactions", params={"q": q}).json()["rows"]]
    assert found("apple") == ["AAPL"]
    assert found("Exxon") == ["XOM"]
    assert found("bitc") == ["BTC"]
    assert found("xom") == ["XOM"]
    assert found("nothing") == []


def _market_hours(monkeypatch, hour, minute=0, day=21):
    """A December 2026 moment in New York (the 21st is a Monday)."""
    from datetime import datetime as dt

    at = dt(2026, 12, day, hour, minute, tzinfo=portfolio.EASTERN)
    monkeypatch.setattr(portfolio, "_now", lambda: at.astimezone(portfolio.timezone.utc))
    monkeypatch.setattr(portfolio, "utc_today", lambda: at.astimezone(portfolio.timezone.utc).date())
    _central(monkeypatch, 2026, 12, day, hour - 1, minute)


def test_while_the_market_is_open_stocks_use_their_live_price(monkeypatch):
    from datetime import datetime as dt

    _reset_prices(monkeypatch)
    monkeypatch.setattr(portfolio, "quotes", REAL_QUOTES)
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio, "_live", {})
    monkeypatch.setattr(portfolio, "_live_next", None)
    monkeypatch.setattr(portfolio, "ensure_closes", lambda db, wants, budget: {s: "ready" for s in wants})
    monkeypatch.setattr(portfolio, "_company", lambda db, tickers, budget: {t: {"name": t, "sector": "Technology"} for t in tickers})
    monkeypatch.setattr(portfolio.tiingo_client, "is_configured", lambda: True)
    calls = []

    def live(tickers):
        calls.append(tickers)
        return {"AAPL": (220.0, dt(2026, 12, 21, 15, 1, tzinfo=portfolio.timezone.utc))}

    monkeypatch.setattr(portfolio.tiingo_client, "get_live_prices", live)
    _market_hours(monkeypatch, 10, 5)
    _seed_closes("AAPL", [(date(2026, 12, 17), 200.0), (date(2026, 12, 18), 210.0)])
    client = _member_client()
    _buy(client, ticker="AAPL", shares=10, price=150.0, day="2026-12-17")

    body = client.get("/api/stocks/portfolio").json()
    assert body["positions"][0]["price"] == 220.0
    assert body["totals"]["dayChange"] == pytest.approx(100.0)  # from Friday's close
    assert body["totals"]["stockDay"] == "2026-12-21"
    assert body["totals"]["dayStart"] == "2026-12-21"
    points = client.get("/api/stocks/portfolio/history").json()["points"]
    assert points[-1] == {**points[-1], "date": "2026-12-21", "value": 2200.0}
    assert len(calls) == 1  # asked once for both

    # After the bell: the last close until the day's close is out.
    _market_hours(monkeypatch, 16, 30)
    body = client.get("/api/stocks/portfolio").json()
    assert body["positions"][0]["price"] == 210.0
    assert body["totals"]["stockDay"] == "2026-12-18"


def test_a_live_price_from_before_today_is_not_todays(monkeypatch):
    from datetime import datetime as dt

    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio.tiingo_client, "is_configured", lambda: True)
    monkeypatch.setattr(portfolio, "_live", {})
    monkeypatch.setattr(portfolio, "_live_next", None)
    monkeypatch.setattr(portfolio.tiingo_client, "get_live_prices", lambda tickers: {
        "AAPL": (220.0, dt(2026, 12, 18, 20, 59, tzinfo=portfolio.timezone.utc)),
    })
    _market_hours(monkeypatch, 9, 31)
    assert portfolio.live_prices(["AAPL"]) == {}
    _market_hours(monkeypatch, 11, 0, day=19)  # Saturday
    assert portfolio.live_prices(["AAPL"]) == {}


def test_the_chart_has_weekends_while_bitcoin_is_held(monkeypatch):
    from datetime import timedelta

    _flat_history(monkeypatch, {"AAPL": 10.0})
    client = _member_client()
    today = portfolio.utc_today()
    _buy(client, ticker="AAPL", shares=1, price=10.0, day=(today - timedelta(days=40)).isoformat())

    def weekend_points():
        points = client.get("/api/stocks/portfolio/history").json()["points"]
        return [p["date"] for p in points if date.fromisoformat(p["date"]).weekday() >= 5 and p["date"] != today.isoformat()]

    assert weekend_points() == []
    _buy(client, ticker="BTC", shares=0.1, price=90000.0, day=(today - timedelta(days=20)).isoformat())
    days = weekend_points()
    assert days and min(days) >= (today - timedelta(days=20)).isoformat()
