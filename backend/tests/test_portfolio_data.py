"""The portfolio's market data (how few calls it costs, and what happens at a
split, on a holiday or when a provider is down) and the sums made from it.

The providers are faked at the HTTP level, so the clients' own parsing and
error handling are covered too.
"""
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.database import (
    DividendCheck, PortfolioHolding, PortfolioTransaction, PriceBackfill, PriceClose, PriceCoverage, PriceMark,
    SessionLocal, SplitCheck, StockDividend, StockSplit,
)
from app.services import polygon_client as polygon_module
from app.services import portfolio, treasury
from app.services.tiingo_client import TiingoRateLimited

# Thursday, December 17, 2026, 9 PM Eastern: that day's closes are out.
THURSDAY_NIGHT = datetime(2026, 12, 18, 2, 0, tzinfo=timezone.utc)
THURSDAY = date(2026, 12, 17)
USER = "data-tests"


class Provider:
    """Polygon: prices are `price(ticker, day)`, in the shares of `today`."""

    def __init__(self):
        self.calls, self.prices, self.splits, self.dividends = [], {}, {}, {}
        self.holidays, self.refuse, self.today = set(), {}, THURSDAY

    def close(self, ticker, day):
        raw = self.prices[ticker]
        raw = raw(day) if callable(raw) else raw
        for when, ratio in self.splits.get(ticker, []):
            if day < when <= self.today:
                raw /= ratio
        return raw

    def open(self, day):
        return day.weekday() < 5 and day not in self.holidays and day <= self.today

    def get(self, url, params=None, timeout=None, **_):
        path = url.replace(polygon_module.PolygonClient.BASE_URL, "")
        kind = (
            "market" if "/grouped/" in path else "range" if "/range/" in path
            else "together" if path.startswith("/stocks/v1/") else path.rsplit("/", 1)[-1]
        )
        self.calls.append((kind, path))
        status, body = self.refuse.get(kind, 200), {}
        # The free plan: two years of prices, and 403 for a range from before.
        if kind == "range" and date.fromisoformat(path.split("/")[-2]) < portfolio.utc_today() - timedelta(days=730):
            status = 403
        if status == 200:
            body = {"results": self.results(kind, path, params)}
        return SimpleNamespace(status_code=status, json=lambda: body, raise_for_status=lambda: self.check(status))

    @staticmethod
    def check(status):
        if status >= 400:
            raise polygon_module.requests.HTTPError(str(status))

    def results(self, kind, path, params):
        if kind == "market":
            day = date.fromisoformat(path.rsplit("/", 1)[-1])
            return [{"T": t, "c": self.close(t, day)} for t in self.prices] if self.open(day) else []
        if kind == "range":
            parts = path.split("/")
            ticker, start, end = parts[4], date.fromisoformat(parts[-2]), date.fromisoformat(parts[-1])
            days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
            return [
                {"t": datetime(d.year, d.month, d.day, 5, tzinfo=timezone.utc).timestamp() * 1000, "c": self.close(ticker, d)}
                for d in days if self.open(d)
            ] if ticker in self.prices else []
        tickers = (params.get("ticker.any_of") or params.get("ticker")).split(",")
        if "splits" in path:
            return [
                {"ticker": t, "execution_date": d.isoformat(), "split_from": 1, "split_to": r}
                for t in tickers for d, r in self.splits.get(t, [])
            ]
        return [
            {"ticker": t, "ex_dividend_date": ex.isoformat(), "pay_date": pay and pay.isoformat(), "cash_amount": c, "currency": "USD"}
            for t in tickers for ex, pay, c in self.dividends.get(t, [])
        ]

    def count(self, kind):
        return sum(1 for k, _ in self.calls if k == kind)


@pytest.fixture
def db(monkeypatch):
    session = SessionLocal()
    for model in (
        DividendCheck, PortfolioHolding, PortfolioTransaction, PriceBackfill, PriceClose, PriceCoverage, PriceMark,
        SplitCheck, StockDividend, StockSplit,
    ):
        session.query(model).delete()
    session.commit()
    for state in (portfolio._settled, portfolio._price_retry, portfolio._market_days, portfolio._together_off_until,
                  portfolio._actions_retry, portfolio._dividends_asked, portfolio._meta):
        state.clear()
    for name in ("_rate_limited_until", "_market_off_until", "_backfill_paused_until", "_bitcoin_next"):
        monkeypatch.setattr(portfolio, name, None)
    monkeypatch.setattr(portfolio, "_fetch_meta", lambda t: {"name": t, "sector": "Technology"})
    monkeypatch.setattr(portfolio, "_queue_dividends", lambda tickers: None)
    monkeypatch.setattr(portfolio.stock_data_client, "_use_mock", lambda: False)
    monkeypatch.setattr(portfolio.tiingo_client, "api_key", "")
    monkeypatch.setattr(treasury, "rates_since", lambda *a, **k: [])
    yield session
    session.rollback()
    session.close()


@pytest.fixture
def provider(db, monkeypatch):
    fake = Provider()
    fake.prices["SPY"] = 500.0
    monkeypatch.setattr(polygon_module.requests, "get", fake.get)
    monkeypatch.setattr(portfolio.stock_data_client.polygon, "api_key", "test-key")

    def at(moment):
        monkeypatch.setattr(portfolio, "_now", lambda: moment)
        monkeypatch.setattr(portfolio, "utc_today", lambda: moment.date())
        day = moment - timedelta(hours=25, minutes=15)  # a day is out at 8:15 PM Eastern
        fake.today = portfolio.market_today() if day.date() != portfolio.market_today() else day.date()

    fake.at = at
    at(THURSDAY_NIGHT)
    return fake


def _trade(db, ticker, side, shares, price, day, **extra):
    portfolio.add_transactions(db, USER, [{
        "ticker": ticker, "asset": "stock", "side": side, "shares": shares, "price": price, "fees": 0.0,
        "trade_date": day, **extra,
    }], upload=False)


def _settle_in(db):
    """Load the pages until nothing is pending, as the page itself does."""
    for _ in range(30):
        body = portfolio.breakdown(db, USER)
        chart = portfolio.value_history(db, USER)
        if chart["complete"] and not body["totals"]["pendingPrices"] and not body["pendingDividends"]:
            return body, chart
    raise AssertionError("still pending")


# ── how many calls it takes ─────────────────────────────────────────────────


def test_a_new_portfolio_is_priced_at_once_for_two_calls(db, provider):
    for i in range(12):
        provider.prices[f"S{chr(65 + i)}"] = lambda day: 10.0 if day < THURSDAY else 11.0
        _trade(db, f"S{chr(65 + i)}", "buy", 1, 10.0, date(2026, 11, 2))
    body = portfolio.breakdown(db, USER)
    assert provider.count("market") == 2
    assert body["totals"]["pendingPrices"] == 0 and body["totals"]["marketValue"] == pytest.approx(132.0)
    assert body["totals"]["dayChange"] == pytest.approx(12.0)


def test_a_days_closes_for_every_stock_are_one_call(db, provider):
    tickers = [f"S{chr(65 + i)}" for i in range(12)]
    for t in tickers:
        provider.prices[t] = 10.0
        _trade(db, t, "buy", 1, 10.0, date(2026, 11, 2))
    _settle_in(db)

    provider.calls.clear()
    portfolio.breakdown(db, USER)
    assert provider.calls == []  # nothing new can be out yet
    # Friday night, with nobody visiting.
    provider.prices.update({t: 12.0 for t in tickers})
    provider.at(THURSDAY_NIGHT + timedelta(days=1))
    assert portfolio.refresh_prices(db) == 13  # and the benchmark
    assert (provider.count("market"), provider.count("range")) == (1, 0)
    assert provider.count("together") == 2  # everyone's splits, everyone's dividends

    provider.calls.clear()
    assert portfolio.refresh_prices(db) == 0
    body = portfolio.breakdown(db, USER)
    assert provider.calls == [] and body["totals"]["marketValue"] == pytest.approx(144.0)
    # The weekend brings no closes, so no one is asked for any.
    provider.at(THURSDAY_NIGHT + timedelta(days=3))
    portfolio.refresh_prices(db)
    assert provider.count("market") == provider.count("range") == 0


def test_a_holiday_costs_a_call_not_a_price(db, provider):
    for t in ("SA", "SB", "SC"):
        provider.prices[t] = 10.0
        _trade(db, t, "buy", 1, 10.0, date(2026, 11, 2))
    _settle_in(db)
    provider.holidays.add(date(2026, 12, 18))
    provider.at(THURSDAY_NIGHT + timedelta(days=1))
    portfolio.refresh_prices(db)
    body = portfolio.breakdown(db, USER)
    assert body["totals"]["marketValue"] == pytest.approx(30.0)
    assert {p["priceAsOf"] for p in body["positions"]} == {"2026-12-17"}


def test_without_the_market_file_each_stock_is_asked_for(db, provider):
    provider.refuse = {"market": 403, "together": 404}
    for t in ("SA", "SB", "SC"):
        provider.prices[t] = 10.0
        _trade(db, t, "buy", 1, 10.0, date(2026, 11, 2))
    body, _ = _settle_in(db)
    assert body["totals"]["marketValue"] == pytest.approx(30.0)
    assert provider.count("market") == 1 and provider.count("together") == 2  # tried once each, then left alone


def test_a_failed_price_call_is_tried_again_in_minutes(db, provider):
    provider.prices["SA"] = 10.0
    _trade(db, "SA", "buy", 1, 9.0, date(2026, 11, 2))
    provider.refuse = {"range": 500}
    assert portfolio.breakdown(db, USER)["positions"][0]["priceStatus"] == "trade"
    calls = provider.count("range")
    portfolio.breakdown(db, USER)
    assert provider.count("range") == calls  # not on every page load
    provider.refuse = {}
    provider.at(THURSDAY_NIGHT + timedelta(minutes=20))
    assert portfolio.breakdown(db, USER)["positions"][0]["price"] == 10.0


def test_a_fund_polygon_does_not_carry_keeps_its_price_current(db, provider, monkeypatch):
    asked = []

    def closes(symbol, start):
        asked.append(start)
        days = [start + timedelta(days=i) for i in range((portfolio.utc_today() - start).days + 1)]
        return [(d, 100.0 + (d - THURSDAY).days) for d in days if d.weekday() < 5 and d <= provider.today]

    monkeypatch.setattr(portfolio.tiingo_client, "api_key", "test-key")
    monkeypatch.setattr(portfolio.tiingo_client, "get_daily_closes", closes)
    monkeypatch.setattr(portfolio.tiingo_client, "get_daily_history", lambda s, start: (closes(s, start), [], []))
    monkeypatch.setattr(portfolio.tiingo_client, "get_dividends", lambda t: [])
    _trade(db, "VTSAX", "buy", 1, 90.0, date(2026, 11, 2))
    assert portfolio.breakdown(db, USER)["positions"][0]["price"] == 100.0
    provider.at(THURSDAY_NIGHT + timedelta(days=1))
    assert portfolio.breakdown(db, USER)["positions"][0]["price"] == 101.0


def test_a_spent_tiingo_allowance_does_not_erase_a_funds_dividends(db, provider, monkeypatch):
    monkeypatch.setattr(portfolio.tiingo_client, "api_key", "test-key")
    db.add(StockDividend(ticker="VTSAX", ex_date=date(2026, 9, 20), pay_date=None, cash_amount=0.5))
    db.commit()

    def spent(ticker):
        raise TiingoRateLimited("hourly allocation")

    monkeypatch.setattr(portfolio.tiingo_client, "get_dividends", spent)
    portfolio.ensure_dividends(db, ["VTSAX"], portfolio._Budget(1))
    assert db.query(StockDividend).filter(StockDividend.ticker == "VTSAX").count() == 1
    assert db.query(DividendCheck).filter(DividendCheck.ticker == "VTSAX").one().found is False


def test_a_cut_off_earnings_calendar_is_asked_for_in_halves(monkeypatch):
    from app.services import finnhub_client as finnhub

    asked = []

    def get(url, params, timeout):
        asked.append((params["from"], params["to"]))
        days = (date.fromisoformat(params["to"]) - date.fromisoformat(params["from"])).days + 1
        rows = [{"symbol": f"{params['from']}-{i}"} for i in range(min(1500, days * 100))]
        return SimpleNamespace(raise_for_status=lambda: None, json=lambda: {"earningsCalendar": rows})

    monkeypatch.setattr(finnhub.requests, "get", get)
    client = finnhub.FinnhubEstimatesClient()
    assert len(client.get_earnings_calendar(date(2026, 12, 1), date(2026, 12, 20))) == 2000
    assert asked[1:] == [("2026-12-01", "2026-12-10"), ("2026-12-11", "2026-12-20")]


# ── splits ──────────────────────────────────────────────────────────────────


def _split_on(provider, day, known_ahead):
    """SA trades at $100 and splits 10-for-1 on `day`."""
    provider.prices["SA"] = lambda d: 100.0 if d < day else 10.0
    if known_ahead:
        provider.splits["SA"] = [(day, 10)]


@pytest.mark.parametrize("known_ahead", [True, False])
def test_a_split_never_moves_the_value_or_the_chart(db, provider, known_ahead):
    friday = date(2026, 12, 18)
    _split_on(provider, friday, known_ahead)
    for t in ("SB", "SC"):
        provider.prices[t] = 10.0
    _trade(db, "SA", "buy", 1, 100.0, date(2026, 11, 2))
    body, _ = _settle_in(db)
    # Announced, not yet in effect: nothing changes.
    assert (body["positions"][0]["shares"], body["positions"][0]["price"]) == (1, 100.0)

    provider.splits["SA"] = [(friday, 10)]
    for moment in (THURSDAY_NIGHT + timedelta(hours=12), THURSDAY_NIGHT + timedelta(days=1), THURSDAY_NIGHT + timedelta(days=4)):
        provider.at(moment)
        body, chart = _settle_in(db)
        assert body["totals"]["marketValue"] == pytest.approx(100.0)
        assert {p["value"] for p in chart["points"]} == {100.0}
        assert abs(body["totals"]["dayChange"]) < 1e-6
    (position,) = body["positions"]
    assert (position["shares"], position["price"], position["avgCost"]) == pytest.approx((10, 10.0, 10.0))


def test_closes_stored_before_this_was_handled_are_put_right(db, provider):
    split = date(2026, 12, 7)
    provider.prices["SA"] = 10.0
    for i in range(40):
        day = date(2026, 11, 8) + timedelta(days=i)
        if day.weekday() < 5:
            db.add(PriceClose(ticker="SA", day=day, close=100.0 if day < split else 10.0))
    db.add(PriceCoverage(symbol="SA", requested_from=date(2026, 11, 8), requested_to=THURSDAY, checked_at=portfolio._naive_now()))
    db.add(StockSplit(ticker="SA", execution_date=split, split_from=1, split_to=10))
    db.add(SplitCheck(ticker="SA", checked_at=portfolio._naive_now(), found=True))
    db.commit()
    _trade(db, "SA", "buy", 1, 100.0, date(2026, 11, 9))
    assert {p["value"] for p in portfolio.value_history(db, USER)["points"]} == {100.0}
    # Once only, whatever the process remembers.
    portfolio._settled.clear()
    assert {p["value"] for p in portfolio.value_history(db, USER)["points"]} == {100.0}


def test_a_plunge_is_not_taken_for_a_split(db, provider):
    for t in ("SB", "SC"):
        provider.prices[t] = 10.0
        _trade(db, t, "buy", 1, 10.0, date(2026, 11, 2))
    provider.prices["SA"] = lambda d: 100.0 if d < date(2026, 12, 18) else 45.0
    _trade(db, "SA", "buy", 1, 100.0, date(2026, 11, 2))
    _settle_in(db)
    provider.at(THURSDAY_NIGHT + timedelta(days=1))
    body, chart = _settle_in(db)
    assert next(p for p in body["positions"] if p["ticker"] == "SA")["price"] == 45.0
    assert chart["points"][0]["value"] == 120.0 and chart["points"][-1]["value"] == 65.0


def test_old_splits_survive_a_provider_that_only_knows_two_years(db, provider):
    # The plan's answer for AAPL has no 2020 split in it; the list does.
    provider.prices["AAPL"] = 100.0
    _trade(db, "AAPL", "buy", 1, 400.0, date(2020, 8, 28))
    portfolio.ensure_splits(db, ["AAPL"], portfolio._Budget(1))
    assert portfolio.position_brief(db, USER)["positions"]["AAPL"]["shares"] == 4


def test_the_backfill_brings_old_splits_and_dividends_and_a_refresh_keeps_them(db, provider, monkeypatch):
    provider.prices["SA"] = 10.0
    provider.dividends["SA"] = [(date(2026, 9, 10), date(2026, 9, 24), 0.1)]
    _trade(db, "SA", "buy", 5, 20.0, date(2021, 3, 1))
    bars = [(date(2021, 3, 1) + timedelta(days=i), 10.0) for i in range(2000)]
    monkeypatch.setattr(portfolio.tiingo_client, "api_key", "test-key")
    monkeypatch.setattr(portfolio.tiingo_client, "get_daily_history", lambda s, start: (
        [b for b in bars if b[0].weekday() < 5], [(date(2022, 6, 1), 1.0, 2.0)] if s == "SA" else [],
        [(date(2021, 6, 10), None, 0.4), (date(2026, 9, 10), None, 0.1)] if s == "SA" else [],
    ))
    body, chart = _settle_in(db)
    for _ in range(2):
        assert body["positions"][0]["shares"] == 10
        # $0.40 on the 5 shares held then; $0.10 on today's 10; neither twice.
        assert body["dividends"]["total"] == pytest.approx(3.0) and body["dividends"]["count"] == 2
        assert chart["points"][0]["value"] == 100.0
        provider.at(THURSDAY_NIGHT + timedelta(days=8))
        portfolio.refresh_prices(db)
        body, chart = _settle_in(db)


def test_an_old_backfill_gets_its_dividends_in_the_background(db, provider, monkeypatch):
    provider.prices["SA"] = 10.0
    _trade(db, "SA", "buy", 5, 10.0, date(2021, 3, 1))
    for i in range(0, (THURSDAY - date(2021, 3, 1)).days + 1):
        day = date(2021, 3, 1) + timedelta(days=i)
        if day.weekday() < 5:
            db.add(PriceClose(ticker="SA", day=day, close=10.0))
    stamp = portfolio._naive_now()
    db.add(PriceCoverage(symbol="SA", requested_from=date(2021, 3, 1), requested_to=THURSDAY, checked_at=stamp))
    db.add(PriceBackfill(symbol="SA", requested_from=date(2021, 3, 1), checked_at=stamp, found=True, actions=False))
    db.commit()
    asked = []

    def history(symbol, start):
        asked.append(symbol)
        return [], [], [(date(2021, 6, 10), None, 0.4)]

    monkeypatch.setattr(portfolio.tiingo_client, "api_key", "test-key")
    monkeypatch.setattr(portfolio.tiingo_client, "get_dividends", lambda t: [])
    monkeypatch.setattr(portfolio.tiingo_client, "get_daily_history", history)
    for _ in range(3):
        portfolio.refresh_prices(db)
    assert asked == ["SA"]
    assert portfolio.breakdown(db, USER)["dividends"]["total"] == pytest.approx(2.0)


# ── the sums ────────────────────────────────────────────────────────────────


def _import(db, text):
    parsed = portfolio.parse_csv(text)
    return parsed, portfolio.add_transactions(db, USER, parsed["rows"])


def test_a_day_trade_closes_whichever_way_round_the_file_lists_it(db):
    _import(db, "Date,Action,Symbol,Quantity,Price\n2026-03-02,Sell,SA,10,12\n2026-03-02,Buy,SA,10,10\n2026-03-01,Buy,SB,1,1\n")
    # Oldest first, but with the sell listed above its buy.
    _import(db, "Date,Action,Symbol,Quantity,Price\n2026-03-01,Buy,SD,1,1\n2026-03-02,Sell,SC,10,12\n2026-03-02,Buy,SC,10,10\n")
    holdings, trades, _ = portfolio.load_adjusted(db, USER)
    positions, meta = portfolio.build_positions(holdings, trades)
    for ticker in ("SA", "SC"):
        assert positions[ticker]["shares"] == 0 and positions[ticker]["realized"] == pytest.approx(20.0)
    assert meta["oversold"] == []


def test_a_sell_before_a_rebuy_the_same_day_keeps_its_order(db):
    _import(db, "Date,Action,Symbol,Quantity,Price\n2026-03-01,Buy,SA,10,10\n2026-03-02,Sell,SA,10,12\n2026-03-02,Buy,SA,10,11\n")
    holdings, trades, _ = portfolio.load_adjusted(db, USER)
    position = portfolio.build_positions(holdings, trades)[0]["SA"]
    assert (position["shares"], position["cost"], position["realized"]) == pytest.approx((10, 110.0, 20.0))


def test_robinhoods_own_export_keeps_its_sells_and_dividends():
    parsed = portfolio.parse_csv(
        '"Activity Date","Process Date","Settle Date","Instrument","Description","Trans Code","Quantity","Price","Amount"\n'
        '1/5/2026,1/5/2026,1/6/2026,SA,Apple,Sell,5,$200.00,"$1,000.00"\n'
        '1/4/2026,1/4/2026,1/4/2026,SA,Cash Div,CDIV,,,$1.25\n'
        '1/2/2026,1/2/2026,1/3/2026,SA,Apple,Buy,5,$190.00,($950.00)\n')
    assert [(r["side"], r["shares"]) for r in parsed["rows"]] == [("buy", 5), ("dividend", 0), ("sell", 5)]


def test_values_that_cannot_be_real_are_skipped_with_a_reason():
    assert portfolio.parse_number("NaN") is None and portfolio.parse_number("1e999") is None
    parsed = portfolio.parse_csv("Date,Action,Symbol,Quantity,Price\n2199-01-01,Buy,SA,1,1\n2026-01-02,Buy,SB,NaN,1\n")
    assert parsed["rows"] == [] and [s["reason"] for s in parsed["skipped"]] == ["dated 2199-01-01", "no share count"]
    parsed = portfolio.parse_csv("Symbol,Quantity\nSA,-5\nSB,5\n")
    assert [r["ticker"] for r in parsed["rows"]] == ["SB"] and parsed["skipped"][0]["reason"] == "a short position"


def test_a_price_worked_out_from_the_total_leaves_the_fee_out(db):
    text = "Date,Action,Symbol,Quantity,Amount,Fees\n2026-01-02,Buy,SA,10,-1005,5\n2026-01-05,Sell,SA,10,1095,5\n"
    parsed, _ = _import(db, text)
    assert [r["price"] for r in parsed["rows"]] == [100.0, 110.0]
    holdings, trades, _ = portfolio.load_adjusted(db, USER)
    assert portfolio.build_positions(holdings, trades)[0]["SA"]["realized"] == pytest.approx(1095 - 1005)
    # Uploaded before this was right, the saved rows have the fee in the price.
    for row, price in zip(db.query(PortfolioTransaction).order_by(PortfolioTransaction.id), (100.5, 109.5)):
        row.price = price
    db.commit()
    assert _import(db, text)[1]["added"] == 0


def test_a_second_identical_fill_in_a_later_export_is_added_once(db):
    head, row = "Date,Action,Symbol,Quantity,Price\n", "2026-01-02,Buy,SA,1,10\n"
    assert _import(db, head + row)[1]["added"] == 1
    for added in (1, 0):
        assert _import(db, head + row + row)[1]["added"] == added


def test_an_options_total_says_when_its_price_is_per_share(db):
    _import(db, "Date,Action,Symbol,Quantity,Price,Amount\n2026-01-02,Buy,IBIT call $100,2,4.10,820.04\n2026-01-02,Buy,IBIT call $90,2,4.10,8.20\n")
    _, trades, _ = portfolio.load_adjusted(db, USER)
    assert {t.ticker: t.price for t in trades} == pytest.approx({"IBIT call $100": 410.0, "IBIT call $90": 4.10})


def test_a_round_trip_within_the_day_counts_only_its_own_gain():
    trade = lambda side, price: SimpleNamespace(side=side, shares=10, price=price, trade_date=THURSDAY)  # noqa: E731
    assert portfolio._day_change(0, 105.0, 100.0, [trade("buy", 101.0), trade("sell", 103.0)])[0] == pytest.approx(20.0)


def test_shares_bought_after_a_days_close_have_no_part_in_its_move(db, provider):
    provider.prices["SA"] = lambda d: 100.0 if d < THURSDAY else 110.0
    _trade(db, "SA", "buy", 1, 100.0, date(2026, 12, 1))
    provider.today = THURSDAY
    _trade(db, "SA", "buy", 5, 120.0, date(2026, 12, 18))
    body = portfolio.breakdown(db, USER)
    assert body["totals"]["stockDay"] == "2026-12-17" and body["totals"]["dayChange"] == pytest.approx(10.0)


def test_a_sell_of_shares_not_on_record_is_no_gain(db, provider):
    provider.prices["SA"] = 10.0
    _trade(db, "SA", "buy", 1, 10.0, date(2026, 11, 2))
    _trade(db, "SA", "sell", 100, 10.0, date(2026, 11, 20))
    _, chart = _settle_in(db)
    assert chart["attribution"]["ALL"]["rows"] == []
    assert next(p for p in chart["points"] if p["date"] == "2026-11-20")["flow"] == -10.0


def test_a_stock_that_stopped_trading_is_charted_at_its_last_close(db, provider):
    stop = date(2026, 11, 13)
    db.add_all([PriceClose(ticker="SA", day=stop - timedelta(days=i), close=50.0) for i in range(12) if (stop - timedelta(days=i)).weekday() < 5])
    db.add(PriceCoverage(symbol="SA", requested_from=date(2026, 11, 2), requested_to=THURSDAY, checked_at=portfolio._naive_now()))
    db.commit()
    _trade(db, "SA", "buy", 1, 10.0, date(2026, 11, 2))
    body, chart = _settle_in(db)
    assert body["totals"]["marketValue"] == chart["points"][-1]["value"] == 50.0 and chart["points"][-1]["estimated"]


def test_trades_older_than_the_longest_chart_still_count(db, provider):
    provider.prices["SA"] = 10.0
    _trade(db, "SA", "buy", 5, 10.0, date(2006, 3, 1))
    _trade(db, "SA", "buy", 1, 10.0, date(2026, 11, 2))
    body, chart = _settle_in(db)
    assert body["totals"]["marketValue"] == chart["points"][-1]["value"] == 60.0
    assert chart["attribution"]["ALL"]["rows"] == []


def test_the_benchmark_runs_the_whole_chart_after_it_is_sold(db, provider):
    provider.prices["SA"] = 10.0
    _trade(db, "SA", "buy", 1, 10.0, date(2026, 10, 1))
    _trade(db, "SPY", "buy", 1, 500.0, date(2026, 11, 2))
    _trade(db, "SPY", "sell", 1, 500.0, date(2026, 11, 20))
    _, chart = _settle_in(db)
    assert {p["benchmark"] for p in chart["points"]} == {500.0}


def test_a_projection_uses_the_declared_rate_not_one_thinned_by_later_buys():
    ex, pay, today = date(2026, 9, 10), date(2026, 9, 24), THURSDAY
    trades = [
        SimpleNamespace(ticker="SA", side="buy", shares=10, trade_date=date(2026, 1, 5)),
        SimpleNamespace(ticker="SA", side="buy", shares=90, trade_date=date(2026, 9, 15)),  # after the ex-date
    ]
    paid = portfolio.estimate_dividends([], trades, [], {}, {"SA": [(ex, pay, 0.5)]}, today)
    assert [d.amount for d in paid] == [5.0]
    assert portfolio._income_calendar(paid, trades, {"SA": 100.0}, today)["projectedTotal"] == pytest.approx(50.0)


def test_a_sale_from_old_and_new_lots_is_exported_as_mixed(db):
    for day, shares in ((date(2024, 1, 2), 5), (date(2026, 1, 2), 5)):
        _trade(db, "SA", "buy", shares, 10.0, day)
    _trade(db, "SA", "sell", 8, 12.0, date(2026, 6, 1))
    assert ",Mixed," in portfolio.export_csv(db, USER, "realized")


def test_a_coin_worth_a_fraction_of_a_cent_keeps_its_price():
    assert portfolio._price(0.0000123456) == 0.0000123456 and portfolio._price(123.456789) == 123.4568
    assert portfolio._csv_price(0.0000123) == "0.0000123"
