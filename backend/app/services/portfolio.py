"""Personal portfolio: a member's holdings and trades, and the breakdown of both.

Privacy rule: every read and write here takes the caller's username and
filters on it. Nothing in this module ever lists rows across accounts, and a
row that belongs to someone else is a 404, the same as one that doesn't exist.

How the two kinds of upload combine: a holdings upload is a snapshot "as of"
a date and replaces the previous snapshot. Transactions dated after that day
are applied on top of it; ones on or before it are already in the snapshot,
so they are kept for the record but not counted twice. With no snapshot,
every transaction counts.

Positions are per security across every account, at average cost. Account
labels in real exports don't line up (one brokerage's history under two
names, say), so splitting cost basis by account would sell shares an account
never bought; the per-account view is activity, not cost basis.

The one split that holds up is retirement against everything else
(`split_by_kind`): two names for one account nearly always fall on the same
side, and a sell its own side can't cover is taken from the other.
"""
import csv
import functools
import io
import json
import logging
import re
import math
import threading
from bisect import bisect_left, bisect_right
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, Dict, Iterable, List, Optional, Tuple
from zoneinfo import ZoneInfo

import requests
from fastapi import HTTPException
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app import accounts
from app.database import (
    DividendCheck, PortfolioAccount, PortfolioHolding, PortfolioTransaction, PortfolioWatch, PriceBackfill, PriceClose, PriceCoverage, PriceMark, SecurityName, SplitCheck,
    StockDividend, StockSplit, StockSummary,
)
from app.services.polygon_client import PolygonPlanLimited, PolygonRateLimited
from app.services.stock_data_client import stock_data_client
from app.services.tiingo_client import TiingoRateLimited, tiingo_client
from app.services import treasury
from app.services.common_names import COMMON_NAMES, clean_name, common_name

logger = logging.getLogger(__name__)

MAX_CSV_CHARS = 5_000_000
MAX_ROWS = 20_000
MAX_TRANSACTIONS = 20_000
EPSILON = 1e-9
# Fewer shares than this left after a sell is rounding between sources, not
# a position: a full sale recorded as 12.04173 against 12.04174 bought.
DUST_SHARES = 1e-4

TICKER_PATTERN = re.compile(r"^[A-Z][A-Z0-9]{0,5}([.\-/][A-Z0-9]{1,3})?$")
NOT_FOUND = "No such transaction."

# Symbols that are crypto wherever they appear. Others count as crypto only
# when the row's account or source says so ("Crypto Account", "BTC log").
ALWAYS_CRYPTO = {"BTC", "ETH", "DOGE", "SHIB"}
CRYPTO_SYMBOLS = ALWAYS_CRYPTO | {
    "SOL", "LTC", "BCH", "ADA", "XRP", "AVAX", "DOT", "LINK", "MATIC", "ETC",
    "XLM", "UNI", "AAVE", "COMP", "USDC", "USDT", "PEPE", "XTZ", "ATOM",
}
CRYPTO_NAMES = {"BTC": "Bitcoin", "ETH": "Ethereum", "DOGE": "Dogecoin", "SOL": "Solana", "LTC": "Litecoin"}


def holding_asset(ticker: str) -> str:
    """A snapshot row's asset. A positions export says nothing more than the
    symbol, so only the always-crypto ones count as crypto: priced as a
    stock, "BTC" and "ETH" would be the Grayscale mini trusts."""
    return "crypto" if ticker in ALWAYS_CRYPTO else "stock"


def username_for(identity: Dict[str, Any]) -> str:
    username = accounts.normalize_username(str(identity.get("username", "")))
    if not username:
        raise HTTPException(status_code=403, detail="Sign in to see your portfolio.")
    return username


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


# ── CSV parsing ─────────────────────────────────────────────────────────────
#
# Brokerage exports disagree on everything: column names, a few lines of
# preamble above the header, totals rows, "$1,234.50" and "(12.00)". The
# parser finds the header by its column names and normalizes each value, and
# returns every row it couldn't use with a reason, so the page can say so.

COLUMN_ALIASES = {
    "ticker": ("symbol", "ticker", "tickersymbol", "securitysymbol", "stocksymbol", "security", "instrument", "asset"),
    "shares": ("quantity", "shares", "qty", "units", "sharesquantity", "numberofshares"),
    "price": ("price", "priceusd", "pricepershare", "tradeprice", "executionprice", "shareprice", "fillprice"),
    "cost_basis": ("costbasis", "costbasistotal", "totalcost", "totalcostbasis", "cost"),
    "avg_cost": (
        "averagecost", "avgcost", "averagecostbasis", "avgcostbasis", "costpershare",
        "averageprice", "avgprice", "unitcost",
    ),
    "date": ("tradedate", "date", "transactiondate", "rundate", "activitydate", "settlementdate"),
    "side": ("action", "side", "type", "transactiontype", "activity", "buysell", "activitytype", "transcode"),
    "fees": (
        "fees", "feesusd", "fee", "commission", "commissions", "feescomm", "commissionfees",
        "commissionsandfees",
    ),
    "amount": ("amount", "amountusd", "netamount", "total", "totalusd", "value"),
    "account": ("account", "accountname", "accountnumber", "portfolio"),
    "source": ("source", "broker", "brokerage", "institution"),
    "notes": ("notes", "note", "description", "memo"),
    "realized": ("realizedgainloss", "realizedgain", "realizedpl", "gainloss", "realized"),
}
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%Y/%m/%d", "%d-%b-%Y", "%b %d, %Y")


def _key(cell: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (cell or "").lower())


def _header_map(row: List[str]) -> Dict[str, int]:
    keys = [_key(cell) for cell in row]
    found: Dict[str, int] = {}
    taken = set()
    for field, aliases in COLUMN_ALIASES.items():
        # Alias order is preference order: "Trade Date" beats "Settlement Date".
        for alias in aliases:
            if alias in keys and keys.index(alias) not in taken:
                found[field] = keys.index(alias)
                taken.add(found[field])
                break
    return found


def parse_number(value: Optional[str]) -> Optional[float]:
    text = (value or "").strip()
    if not text or text in {"-", "--", "n/a", "N/A"}:
        return None
    negative = text.startswith("(") and text.endswith(")")
    text = re.sub(r"[,$\s()%+]", "", text)
    try:
        number = float(text)
    except ValueError:
        return None
    if not math.isfinite(number):  # "NaN", or too big to be real
        return None
    return -number if negative else number


def parse_date(value: Optional[str]) -> Optional[date]:
    # Schwab writes "10/01/2026 as of 09/30/2026"; the first date is the trade.
    text = (value or "").strip().split(" as of ")[0].strip()
    if "T" in text[:11] and len(text) > 10:
        text = text[:10]  # an ISO timestamp: the day is enough
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def plausible_trade_date(day: date) -> bool:
    # A day's grace: it may already be tomorrow where the trade was made.
    return date(1950, 1, 1) <= day <= utc_today() + timedelta(days=1)


def parse_side(value: Optional[str]) -> Optional[str]:
    text = (value or "").lower()
    if "sell" in text or "sold" in text:
        return "sell"
    if "buy" in text or "bought" in text or "reinvest" in text or "purchase" in text:
        return "buy"
    if "dividend" in text or text.strip() in {"div", "cash div", "qualified div", "cdiv"}:
        return "dividend"
    return None


def _is_cash(raw: str) -> bool:
    return "*" in raw or raw in {"CASH", "PENDING ACTIVITY"} or "CASH" in raw.split()


def clean_ticker(value: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    """The ticker, or None and why the row was skipped."""
    raw = (value or "").strip().upper()
    if not raw:
        return None, "no symbol"
    if _is_cash(raw):
        return None, "cash or money market"
    if not TICKER_PATTERN.match(raw):
        return None, f"'{raw[:20]}' isn't a stock symbol"
    return raw.replace("/", "."), None


def classify_security(value: Optional[str], account: str = "", source: str = "") -> Tuple[Optional[str], str, Optional[str]]:
    """(security, asset, reason skipped) for a trade row.

    A trade can name something with no market symbol ("IBIT call $100", a
    company name from the trade description). It's still a real position, so
    it's kept as asset "other" under its own label rather than dropped.
    """
    raw = (value or "").strip()
    upper = raw.upper()
    if not raw:
        return None, "stock", "no symbol"
    if _is_cash(upper):
        return None, "stock", "cash or money market"
    hint = f"{account} {source}".lower()
    crypto_hint = any(word in hint for word in ("crypto", "btc", "bitcoin", "coin"))
    if upper in ALWAYS_CRYPTO or (crypto_hint and upper in CRYPTO_SYMBOLS):
        return upper, "crypto", None
    if TICKER_PATTERN.match(upper):
        return upper.replace("/", "."), "stock", None
    return raw[:60], "other", None


def parse_csv(text: str, kind: str = "auto") -> Dict[str, Any]:
    if len(text) > MAX_CSV_CHARS:
        raise HTTPException(status_code=413, detail="That file is too large. Keep it under 5 MB.")
    rows = list(csv.reader(io.StringIO(text.lstrip("﻿"))))

    header_index, columns = None, {}
    for index, row in enumerate(rows[:25]):
        candidate = _header_map(row)
        if "ticker" in candidate and "shares" in candidate:
            header_index, columns = index, candidate
            break
    if header_index is None:
        raise HTTPException(
            status_code=422,
            detail="Couldn't find a header row with a Symbol (or Ticker, or Security) and a Quantity (or Shares) column.",
        )

    if kind == "auto":
        # A trade has a date; a positions export doesn't. (Not "has an Action
        # column": Fidelity's positions export has a "Type" of Cash or Margin.)
        kind = "transactions" if "date" in columns else "holdings"
    body = rows[header_index + 1:]
    if len(body) > MAX_ROWS:
        raise HTTPException(status_code=413, detail=f"That file has more than {MAX_ROWS:,} rows.")

    def cell(row: List[str], field: str) -> Optional[str]:
        index = columns.get(field)
        return row[index] if index is not None and index < len(row) else None

    def text_cell(row: List[str], field: str, limit: int) -> Optional[str]:
        value = (cell(row, field) or "").strip()
        return value[:limit] or None

    parsed: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    for offset, row in enumerate(body):
        line = header_index + offset + 2  # 1-based, and the header is a line
        if not any((c or "").strip() for c in row):
            continue

        if kind == "holdings":
            ticker, reason = clean_ticker(cell(row, "ticker"))
            if not ticker:
                skipped.append({"line": line, "reason": reason})
                continue
            shares = parse_number(cell(row, "shares"))
            if shares is None or abs(shares) < EPSILON:
                skipped.append({"line": line, "reason": "no share count"})
                continue
            cost = parse_number(cell(row, "cost_basis"))
            if cost is None:
                avg = parse_number(cell(row, "avg_cost"))
                cost = avg * abs(shares) if avg is not None else None
            if shares < 0:
                # Counting it as shares owned would add what it takes away.
                skipped.append({"line": line, "reason": "a short position"})
                continue
            parsed.append({
                "ticker": ticker, "shares": shares, "cost_basis": abs(cost) if cost is not None else None,
                "account": text_cell(row, "account", 120),
            })
            continue

        account = text_cell(row, "account", 120)
        source = text_cell(row, "source", 120)
        ticker, asset, reason = classify_security(cell(row, "ticker"), account or "", source or "")
        if not ticker:
            skipped.append({"line": line, "reason": reason})
            continue
        shares = parse_number(cell(row, "shares"))
        side = parse_side(cell(row, "side")) if "side" in columns else None
        if side == "dividend":
            # Cash paid out, kept by its amount: no shares change hands.
            paid = parse_number(cell(row, "amount"))
            trade_date = parse_date(cell(row, "date"))
            if not paid or not trade_date:
                skipped.append({"line": line, "reason": "a dividend with no amount or date"})
                continue
            if not plausible_trade_date(trade_date):
                skipped.append({"line": line, "reason": f"dated {trade_date.isoformat()}"})
                continue
            parsed.append({
                "ticker": ticker, "asset": asset, "side": "dividend", "shares": 0.0, "price": 0.0, "fees": 0.0,
                "trade_date": trade_date, "amount": abs(paid), "account": account, "source": source,
                "notes": text_cell(row, "notes", 500), "realized_reported": None,
            })
            continue
        if shares is None or abs(shares) < EPSILON:
            skipped.append({"line": line, "reason": "no share count"})
            continue
        if "side" not in columns:
            side = "sell" if shares < 0 else "buy"
        if not side:
            skipped.append({"line": line, "reason": f"'{(cell(row, 'side') or '').strip()[:30]}' isn't a buy or sell"})
            continue
        trade_date = parse_date(cell(row, "date"))
        if not trade_date:
            skipped.append({"line": line, "reason": "no trade date"})
            continue
        if not plausible_trade_date(trade_date):
            skipped.append({"line": line, "reason": f"dated {trade_date.isoformat()}"})
            continue
        shares = abs(shares)
        amount = parse_number(cell(row, "amount"))
        price = parse_number(cell(row, "price"))
        fees = abs(parse_number(cell(row, "fees")) or 0.0)
        if price is None and amount is not None:
            # The total is after fees: on top of a buy, out of a sale.
            price = max(abs(amount) + (fees if side == "sell" else -fees), 0.0) / shares
        if price is None or price < 0:
            skipped.append({"line": line, "reason": "no price"})
            continue
        parsed.append({
            "ticker": ticker, "asset": asset, "side": side, "shares": shares, "price": abs(price),
            "fees": fees, "trade_date": trade_date,
            "amount": abs(amount) if amount is not None else None,
            "account": account, "source": source,
            "notes": text_cell(row, "notes", 500),
            "realized_reported": parse_number(cell(row, "realized")),
        })

    if kind == "transactions" and parsed and parsed[0]["trade_date"] > parsed[-1]["trade_date"]:
        # Newest first, as most brokerages export: turned round, so trades on
        # the same day are kept in the order they were made.
        parsed.reverse()
    return {"kind": kind, "rows": parsed, "skipped": skipped}


# ── writes ──────────────────────────────────────────────────────────────────


def replace_holdings(db: Session, username: str, rows: Iterable[Dict[str, Any]], as_of: date) -> int:
    # One statement can list a ticker once per account; fold them together.
    merged: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        entry = merged.setdefault(row["ticker"], {"shares": 0.0, "cost_basis": 0.0, "accounts": []})
        entry["accounts"].append({"account": row.get("account"), "shares": row["shares"], "cost": row["cost_basis"]})
        entry["shares"] += row["shares"]
        if entry["cost_basis"] is None or row["cost_basis"] is None:
            entry["cost_basis"] = None
        else:
            entry["cost_basis"] += row["cost_basis"]

    db.query(PortfolioHolding).filter(PortfolioHolding.username == username).delete()
    for ticker, entry in merged.items():
        db.add(PortfolioHolding(
            username=username, ticker=ticker, shares=entry["shares"],
            cost_basis=entry["cost_basis"], as_of=as_of, accounts=json.dumps(entry["accounts"]),
        ))
    db.commit()
    return len(merged)


# The page's "Try a sample" trades, before they were tagged with a source.
# A real upload on top of exactly these replaces them, so nobody's history
# is quietly mixed with thirteen made-up trades.
_LEGACY_SAMPLE = {
    ("AAPL", "buy", 20.0, 228.0), ("MSFT", "buy", 8.0, 415.0), ("NVDA", "buy", 40.0, 135.0),
    ("JPM", "buy", 15.0, 240.0), ("AAPL", "buy", 15.0, 240.0), ("GOOGL", "buy", 25.0, 170.0),
    ("NVDA", "sell", 15.0, 120.0), ("AMZN", "buy", 20.0, 195.0), ("XOM", "buy", 30.0, 108.0),
    ("MSFT", "buy", 6.0, 455.0), ("JPM", "sell", 5.0, 265.0), ("NVDA", "buy", 20.0, 170.0),
    ("GOOGL", "buy", 10.0, 245.0),
}
SAMPLE_SOURCE = "Sample"


def _trade_key(ticker: str, side: str, shares: float, price: float, day: date, account: Optional[str]) -> tuple:
    return (ticker, side, round(shares, 6), round(price, 4), day, account or "")


def add_transactions(
    db: Session, username: str, rows: List[Dict[str, Any]], replace: bool = False, upload: bool = True,
) -> Dict[str, int]:
    """Save trades. From an upload, rows identical to one already saved are
    skipped, one for one, so the same export twice doesn't double it and a
    later one with a second identical fill adds just that. The sample's
    trades make way for real ones. A trade added by hand is just added.

    A file with no usable rows changes nothing, even with `replace`: one
    that failed to parse must not wipe the history it was meant to replace."""
    if not rows:
        return {"added": 0, "duplicates": 0, "removedSample": 0, "dividends": 0}
    query = db.query(PortfolioTransaction).filter(PortfolioTransaction.username == username)
    existing = query.all()
    removed_sample = 0
    is_sample_upload = rows and all(r.get("source") == SAMPLE_SOURCE for r in rows)
    if upload and not replace and existing and not is_sample_upload:
        legacy = {(t.ticker, t.side, t.shares, t.price) for t in existing}
        if all(t.source == SAMPLE_SOURCE for t in existing) or (
            len(existing) == len(_LEGACY_SAMPLE) and legacy == _LEGACY_SAMPLE and not any(t.source for t in existing)
        ):
            replace, removed_sample = True, len(existing)
        else:
            sample_rows = [t for t in existing if t.source == SAMPLE_SOURCE]
            for t in sample_rows:
                db.delete(t)
            removed_sample = len(sample_rows)
            existing = [t for t in existing if t.source != SAMPLE_SOURCE]
    if replace:
        query.delete()
        existing = []

    # A dividend has no price; its amount tells two apart.
    saved = Counter(
        _trade_key(t.ticker, t.side, t.shares, t.amount if t.side == "dividend" else t.price, t.trade_date, t.account)
        for t in existing
    )
    fresh = []
    for r in rows:
        key = _trade_key(
            r["ticker"], r["side"], r["shares"], r.get("amount") if r["side"] == "dividend" else r["price"],
            r["trade_date"], r.get("account"),
        )
        if not saved[key] and r["side"] != "dividend" and r.get("fees") and r.get("amount"):
            # One saved when a missing price was the total over the shares, fee and all.
            key = _trade_key(r["ticker"], r["side"], r["shares"], r["amount"] / r["shares"], r["trade_date"], r.get("account"))
        if upload and saved[key] > 0:
            saved[key] -= 1
        else:
            fresh.append(r)
    if len(existing) + len(fresh) > MAX_TRANSACTIONS:
        db.rollback()
        raise HTTPException(status_code=422, detail=f"A portfolio holds up to {MAX_TRANSACTIONS:,} transactions.")
    db.bulk_insert_mappings(PortfolioTransaction, [{"username": username, "asset": "stock", **row} for row in fresh])
    db.commit()
    return {
        "added": len(fresh), "duplicates": len(rows) - len(fresh), "removedSample": removed_sample,
        "dividends": sum(1 for r in fresh if r["side"] == "dividend"),
    }


# What a trade is, apart from whose it is and its row id: enough to put a
# deleted one back exactly as it was.
TRADE_FIELDS = (
    "ticker", "asset", "side", "shares", "price", "fees", "trade_date",
    "account", "source", "notes", "amount", "realized_reported",
)


def delete_transaction(db: Session, username: str, transaction_id: int) -> Dict[str, Any]:
    """Delete one trade and return it, so the page can offer to undo."""
    trade = (
        db.query(PortfolioTransaction)
        .filter(PortfolioTransaction.username == username, PortfolioTransaction.id == transaction_id)
        .first()
    )
    if trade is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    removed = {field: getattr(trade, field) for field in TRADE_FIELDS}
    db.delete(trade)
    db.commit()
    return removed


def clear(db: Session, username: str, holdings: bool = True, transactions: bool = True) -> None:
    if holdings:
        db.query(PortfolioHolding).filter(PortfolioHolding.username == username).delete()
    if transactions:
        db.query(PortfolioTransaction).filter(PortfolioTransaction.username == username).delete()
    if holdings and transactions:
        db.query(PortfolioAccount).filter(PortfolioAccount.username == username).delete()
    db.commit()


# ── retirement accounts ─────────────────────────────────────────────────────

NO_ACCOUNT = "No account"
_RETIREMENT_NAME = re.compile(
    r"\b(roth|iras?|rollover|retirement|pension|tsp|keogh|thrift savings)\b|\b(401|403|457)\s*\(?[abk]\b", re.IGNORECASE,
)


def looks_like_retirement(name: str) -> bool:
    return bool(_RETIREMENT_NAME.search(name.replace("_", " ")))


def _held_in(holding: Any) -> List[Dict[str, Any]]:
    """A snapshot position by account; one unnamed account if it didn't say."""
    stored = getattr(holding, "accounts", None)
    return json.loads(stored) if stored else [{"account": None, "shares": holding.shares, "cost": holding.cost_basis}]


def account_kinds(db: Session, username: str) -> List[Dict[str, Any]]:
    """Every account named in the caller's uploads, and whether it's for
    retirement: as they set it, or as its name suggests."""
    holdings, transactions = _load(db, username)
    names = {_label(t.account, NO_ACCOUNT) for t in transactions}
    names |= {_label(part["account"], NO_ACCOUNT) for h in holdings for part in _held_in(h)}
    chosen = {
        row.name: row.retirement
        for row in db.query(PortfolioAccount).filter(PortfolioAccount.username == username)
    }
    return [
        {"name": name, "retirement": chosen.get(name, looks_like_retirement(name)), "guessed": name not in chosen}
        for name in sorted(names, key=str.lower)
    ]


def set_account_kind(db: Session, username: str, name: str, retirement: bool) -> None:
    if name not in {a["name"] for a in account_kinds(db, username)}:
        raise HTTPException(status_code=404, detail="No account by that name in your portfolio.")
    row = db.query(PortfolioAccount).filter(PortfolioAccount.username == username, PortfolioAccount.name == name).first()
    if row:
        row.retirement = retirement
    else:
        db.add(PortfolioAccount(username=username, name=name, retirement=retirement))
    db.commit()


def split_by_kind(
    holdings: List[Any], transactions: List[Any], retirement: Dict[str, bool]
) -> Tuple[Dict[str, Dict[bool, Dict[str, Any]]], List[str]]:
    """Each security's shares and average cost in retirement accounts (True)
    and in the rest (False), and the securities with a sell its own side
    couldn't cover.

    Follows `build_positions` trade for trade, so the two sides' shares always
    add up to the position's. Each side keeps its own average cost, as the
    accounts do.
    """
    def side_of(names: Iterable[Optional[str]]) -> bool:
        return any(retirement.get(_label(n, NO_ACCOUNT), False) for n in names)

    split: Dict[str, Dict[bool, Dict[str, Any]]] = {}

    def sides(ticker: str) -> Dict[bool, Dict[str, Any]]:
        return split.setdefault(ticker, {k: {"shares": 0.0, "cost": 0.0, "trades": []} for k in (True, False)})

    for holding in holdings:
        for part in _held_in(holding):
            side = sides(holding.ticker)[side_of([part["account"]])]
            side["shares"] += part["shares"]
            side["cost"] = None if side["cost"] is None or part["cost"] is None else side["cost"] + part["cost"]

    as_of = holdings[0].as_of if holdings else None
    crossed: List[str] = []
    for tx in sorted(transactions, key=_made_at):
        if as_of and tx.trade_date <= as_of:
            continue
        both = sides(tx.ticker)
        kind = side_of([tx.account, *getattr(tx, "also_accounts", [])])
        own = both[kind]
        if tx.side == "buy":
            own["shares"] += tx.shares
            if own["cost"] is not None:
                own["cost"] += tx.shares * tx.price + (tx.fees or 0.0)
            own["trades"].append(tx)
            continue
        left = tx.shares
        for side in (own, both[not kind]):
            sold = min(left, side["shares"])
            if sold <= EPSILON:
                continue
            if side is not own and sold >= DUST_SHARES and tx.ticker not in crossed:
                crossed.append(tx.ticker)
            if side["cost"] is not None:
                side["cost"] -= side["cost"] / side["shares"] * sold
            side["shares"] -= sold
            left -= sold
            side["trades"].append(SimpleNamespace(side="sell", shares=sold, price=tx.price, trade_date=tx.trade_date))
            if side["shares"] < DUST_SHARES:
                side["shares"] = 0.0
                side["cost"] = None if side["cost"] is None else 0.0
    return split, crossed


# ── positions ───────────────────────────────────────────────────────────────


def _made_at(tx: Any) -> Tuple[date, int, int]:
    """The order trades were made in."""
    return tx.trade_date, getattr(tx, "after_buys", 0), tx.id


def _order_same_day(holdings: List[Any], transactions: List[Any]) -> None:
    """A file gives a trade's day but not its time, so a day trade can be
    listed with its sell before the buy that covered it. Where a day's sells
    need more shares than were held and the same day has buys, the buys are
    taken to have come first."""
    as_of = holdings[0].as_of if holdings else None
    held = {h.ticker: h.shares for h in holdings}
    days: Dict[Tuple[date, str], List[Any]] = {}
    for tx in sorted(transactions, key=lambda t: (t.trade_date, t.id)):
        if not (as_of and tx.trade_date <= as_of):
            days.setdefault((tx.trade_date, tx.ticker), []).append(tx)
    for (_, ticker), trades in days.items():
        shares = start = held.get(ticker, 0.0)
        short = False
        for tx in trades:
            short = short or (tx.side == "sell" and tx.shares - shares > DUST_SHARES)
            shares = shares + tx.shares if tx.side == "buy" else max(shares - tx.shares, 0.0)
        if short and any(tx.side == "buy" for tx in trades):
            for tx in trades:
                tx.after_buys = int(tx.side == "sell")
            shares = max(start + sum(t.shares if t.side == "buy" else -t.shares for t in trades), 0.0)
        held[ticker] = 0.0 if shares < DUST_SHARES else shares


def _load(db: Session, username: str) -> Tuple[List[PortfolioHolding], List[PortfolioTransaction]]:
    holdings = db.query(PortfolioHolding).filter(PortfolioHolding.username == username).all()
    # Columns, not objects: nothing here changes them, and it's twice as fast.
    transactions = (
        db.query(*(getattr(PortfolioTransaction, field) for field in ("id", *TRADE_FIELDS)))
        .filter(PortfolioTransaction.username == username)
        .order_by(PortfolioTransaction.trade_date, PortfolioTransaction.id)
        .all()
    )
    return holdings, transactions


def build_positions(
    holdings: List[PortfolioHolding], transactions: List[PortfolioTransaction]
) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Any]]:
    """Fold the snapshot and the later trades into positions, at average cost.

    `cost` is None for a position whose cost the statement didn't give, and
    stays None: a gain on top of an unknown basis would be invented. Each
    position also keeps its trade history in brief (first and last trade,
    totals bought and sold), and each counted sell's realized gain is kept by
    transaction id and by year.
    """
    as_of = holdings[0].as_of if holdings else None
    positions: Dict[str, Dict[str, Any]] = {}

    def blank(ticker: str, asset: str = "stock") -> Dict[str, Any]:
        return {
            "shares": 0.0, "cost": 0.0, "realized": 0.0, "asset": asset, "trades": 0,
            "bought": 0.0, "sold": 0.0, "first": None, "last": None, "lastPrice": None,
            "lastTradeDate": None, "realizedCounted": False,
        }

    for holding in holdings:
        positions[holding.ticker] = {
            **blank(holding.ticker, holding_asset(holding.ticker)), "shares": holding.shares, "cost": holding.cost_basis,
        }

    counted = ignored = sells = 0
    oversold: List[str] = []
    realized_by_tx: Dict[int, float] = {}
    by_year: Dict[int, Dict[str, float]] = {}
    for tx in sorted(transactions, key=_made_at):
        position = positions.setdefault(tx.ticker, blank(tx.ticker, tx.asset or "stock"))
        position["asset"] = tx.asset or position["asset"]
        position["trades"] += 1
        position["first"] = position["first"] or tx.trade_date
        position["last"] = tx.trade_date
        position["lastPrice"], position["lastTradeDate"] = tx.price, tx.trade_date
        value = tx.shares * tx.price
        year = by_year.setdefault(tx.trade_date.year, {"bought": 0.0, "sold": 0.0, "realized": 0.0, "trades": 0, "fees": 0.0})
        year["trades"] += 1
        year["fees"] += tx.fees or 0.0
        year["bought" if tx.side == "buy" else "sold"] += value
        position["bought" if tx.side == "buy" else "sold"] += value

        if as_of and tx.trade_date <= as_of:
            ignored += 1
            continue
        counted += 1
        if tx.side == "buy":
            position["shares"] += tx.shares
            if position["cost"] is not None:
                position["cost"] += value + (tx.fees or 0.0)
            continue

        sells += 1
        sold = min(tx.shares, position["shares"])
        if tx.shares - sold > EPSILON and tx.ticker not in oversold:
            oversold.append(tx.ticker)
        if position["cost"] is None:
            # A snapshot with no cost basis: any gain would be invented.
            position["realized"] = None
        elif position["shares"] > EPSILON:
            average = position["cost"] / position["shares"]
            position["cost"] -= average * sold
            gain = sold * tx.price - (tx.fees or 0.0) - average * sold
            realized_by_tx[tx.id] = gain
            year["realized"] += gain
            if position["realized"] is not None:
                position["realized"] += gain
                position["realizedCounted"] = True
        # else: nothing on record to sell (it's in `oversold`); later sells of
        # shares that were bought still count.
        position["shares"] -= sold
        if position["shares"] < DUST_SHARES:
            position["shares"] = 0.0
            if position["cost"] is not None:
                position["cost"] = 0.0

    return positions, {
        "as_of": as_of, "counted": counted, "ignored": ignored, "sells": sells,
        "oversold": oversold, "realized_by_tx": realized_by_tx, "by_year": by_year,
    }


# ── prices ──────────────────────────────────────────────────────────────────
#
# Every market price here is a daily close from one provider call per symbol:
# a range of daily bars. The newest close is a position's price and the rest
# draw the value chart. Closes are stored in `price_closes`, and which days
# have been asked about in `price_coverage`, so after the first fill a symbol
# costs one small call a few times a day and history the plan can't serve is
# never asked for twice. The provider plan allows only a handful of calls a
# minute: each request spends at most CALLS_PER_REQUEST, and a 429 stops all
# fetching for a minute and leaves the rest "pending", which the page asks
# about again after `retryAfter` seconds.
#
# Where there's no close — a day older than the plan's history, a position
# with no market symbol — the position is valued at its own last trade price,
# and the page labels that as an estimate.

CALLS_PER_REQUEST = 4
# How long after asking in vain for a close that should be out to ask again.
PRICE_RECHECK = timedelta(hours=4)
# How long after a failed call to try that symbol again.
PRICE_RETRY = timedelta(minutes=15)
# The provider has a trading day's closes from 8:15 PM Eastern; a few minutes' grace.
EASTERN = ZoneInfo("America/New_York")
CLOSES_OUT = (20, 20)
# A close this far from the last one is looked at on its own before it's kept.
MARKET_JUMP = math.log(1.25)
# The same day's close coming back this different means the provider has
# rewritten its history, as it does at a split.
REWRITTEN = math.log(1.1)
RATE_LIMIT_COOLDOWN = timedelta(seconds=65)
# A close this many days old (a long weekend, a holiday) is still current.
STALE_AFTER_DAYS = 5
# Short-history plans refuse a range that starts further back than this.
PLAN_HISTORY_DAYS = 729

_lock = threading.RLock()
# When a symbol whose last price call failed may be asked about again.
_price_retry: Dict[str, datetime] = {}
# Set while the one-call-for-everything endpoints can't be used.
_market_off_until: Optional[datetime] = None
_meta: Dict[str, Dict[str, Optional[str]]] = {}
# When a ticker whose details lookup failed may be asked about again.
_meta_retry: Dict[str, datetime] = {}
META_RETRY = timedelta(hours=6)
_rate_limited_until: Optional[datetime] = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _naive_now() -> datetime:
    return _now().replace(tzinfo=None)


def retry_after_seconds() -> int:
    if _rate_limited_until and _rate_limited_until > _now():
        return int((_rate_limited_until - _now()).total_seconds()) + 1
    return 2


def _paused(until: Optional[datetime]) -> bool:
    return until is not None and until > _now()


def market_today() -> date:
    """The date in New York: a split takes effect when its day starts there."""
    return _now().astimezone(EASTERN).date()


def latest_session() -> Tuple[date, datetime]:
    """The latest weekday whose closes should be out, and when they came out
    (naive UTC). A holiday counts as a session; asking finds it empty."""
    now = _now().astimezone(EASTERN)
    day = now.date() if (now.hour, now.minute) >= CLOSES_OUT else now.date() - timedelta(days=1)
    while day.weekday() > 4:
        day -= timedelta(days=1)
    out = datetime(day.year, day.month, day.day, *CLOSES_OUT, tzinfo=EASTERN)
    return day, out.astimezone(timezone.utc).replace(tzinfo=None)


def market_symbol(ticker: str, asset: str) -> Optional[str]:
    """The provider's symbol for a position, or None if it has none."""
    if asset == "crypto":
        return f"X:{ticker}USD"
    if asset == "other":
        return None
    return ticker


def _coingecko_closes(start: date, end: date) -> List[Tuple[date, float]]:
    """Bitcoin's daily closes from CoinGecko, which the Bitcoin page already
    uses; its free tier covers the last year."""
    from app.services.bitcoin_coingecko import CoinGeckoClient

    days = min(365, max(1, (utc_today() - start).days + 1))
    data = CoinGeckoClient().get_market_chart(days)
    closes: Dict[date, float] = {}
    for stamp, price in data.get("prices") or []:
        day = datetime.fromtimestamp(stamp / 1000, tz=timezone.utc).date()
        if start <= day <= end:
            closes[day] = float(price)
    return sorted(closes.items())


BITCOIN = "X:BTCUSD"
# How long a live bitcoin price is kept before asking again.
BITCOIN_RECHECK = timedelta(minutes=5)
_bitcoin_next: Optional[datetime] = None


def _coingecko_hourly() -> List[Tuple[datetime, float]]:
    from app.services.bitcoin_coingecko import CoinGeckoClient

    prices = CoinGeckoClient(timeout=6).get_market_chart(2).get("prices") or []
    return [(datetime.fromtimestamp(stamp / 1000, tz=timezone.utc), float(price)) for stamp, price in prices]


def _coinbase_hourly() -> List[Tuple[datetime, float]]:
    response = requests.get(
        "https://api.exchange.coinbase.com/products/BTC-USD/candles", params={"granularity": 3600}, timeout=6,
    )
    response.raise_for_status()
    # [start, low, high, open, close, volume]; the newest is still forming.
    candles = sorted(response.json())
    points = [(datetime.fromtimestamp(c[0], tz=timezone.utc), float(c[3])) for c in candles]
    return points + [(_now(), float(candles[-1][4]))] if candles else []


def refresh_bitcoin(db: Session) -> bool:
    """Store bitcoin's price now as today's close so far, and its price at
    midnight Central as the day's start. The daily closes arrive only once a
    day is over, which would leave the day's change at 0."""
    global _bitcoin_next
    if stock_data_client._use_mock() or (_bitcoin_next and _bitcoin_next > _now()):
        return False
    _bitcoin_next = _now() + BITCOIN_RECHECK
    today = central_today()
    midnight = datetime(today.year, today.month, today.day, tzinfo=CENTRAL)
    for source in (_coingecko_hourly, _coinbase_hourly):
        try:
            points = source()
        except Exception as exc:  # noqa: BLE001 - the other source, or the last close, stands in
            logger.warning("Live bitcoin price unavailable (%s): %s", source.__name__, type(exc).__name__)
            continue
        if not points or _now() - points[-1][0] > timedelta(hours=2):
            continue
        at, start = min(points, key=lambda p: abs(p[0] - midnight))
        if abs(at - midnight) > timedelta(hours=1):
            continue
        with _lock:
            _store(db, BITCOIN, [(utc_today(), points[-1][1])])
        with _lock:
            mark = db.query(PriceMark).filter(PriceMark.ticker == BITCOIN, PriceMark.day == today).first()
            if mark is None:
                db.add(PriceMark(ticker=BITCOIN, day=today, price=start, taken_at=_naive_now()))
            else:
                mark.price = start
            db.commit()
        return True
    return False


def _fetch_closes(symbol: str, start: date, end: date) -> List[Tuple[date, float]]:
    if stock_data_client._use_mock():
        history = stock_data_client.mock.get_price_history(symbol.replace("X:", "").replace("USD", "") if symbol.startswith("X:") else symbol, days=min(4000, (end - start).days + 1))
        rows = [(parse_date(r.get("date")), r.get("close")) for r in history]
        return [(d, float(c)) for d, c in rows if d and c is not None and start <= d <= end]
    stock_data_client._require_real_data_configured()
    failure: Optional[Exception] = None
    try:
        rows = stock_data_client.polygon.get_daily_closes(symbol, start, end)
        if rows:
            return rows
    except PolygonRateLimited:
        raise
    except Exception as exc:  # noqa: BLE001 - another provider may have it
        failure = exc
        if symbol == BITCOIN:
            return _coingecko_closes(start, end)
        if isinstance(exc, PolygonPlanLimited) and start < utc_today() - timedelta(days=PLAN_HISTORY_DAYS):
            raise  # it has the recent part: the caller asks again for that
    # Tiingo stands in for recent days: when Polygon is down, and for what it
    # doesn't carry at all, like mutual funds. (Old days have their own backfill.)
    if end >= utc_today() - timedelta(days=STALE_AFTER_DAYS) and tiingo_client.is_configured():
        try:
            closes = (
                tiingo_client.get_crypto_closes(symbol[2:], max(start, end - timedelta(days=PLAN_HISTORY_DAYS)))
                if symbol.startswith("X:")
                else tiingo_client.get_daily_closes(symbol, max(start, end - timedelta(days=PLAN_HISTORY_DAYS)))
            )
            if closes:
                return [(day, close) for day, close in closes if start <= day <= end]
        except Exception as exc:  # noqa: BLE001 - as if it had nothing
            logger.warning("[%s] Tiingo closes unavailable: %s", symbol, type(exc).__name__)
            failure = failure or exc
    if failure:
        raise failure
    return []


def _fetch_meta(ticker: str) -> Optional[Dict[str, Optional[str]]]:
    """Name and sector, or None when the provider couldn't say."""
    if stock_data_client._use_mock():
        data = stock_data_client.mock.get_stock_data(ticker) or {}
        return {"name": data.get("name"), "sector": data.get("sector")}
    polygon = stock_data_client.polygon
    try:
        details = polygon._get_ticker_details(ticker)
    except Exception as exc:  # noqa: BLE001 - a name is nice to have
        if "429" in str(exc):
            raise PolygonRateLimited(ticker) from exc
        return None
    return {"name": details.get("name"), "sector": polygon._company_metadata(details).get("sector")}


class _Budget:
    def __init__(self, calls: int):
        self.calls = calls

    def spend(self) -> bool:
        if _rate_limited_until and _rate_limited_until > _now():
            return False
        if self.calls <= 0:
            return False
        self.calls -= 1
        return True


def _rate_limited() -> None:
    global _rate_limited_until
    _rate_limited_until = _now() + RATE_LIMIT_COOLDOWN
    logger.warning("Price provider rate limit hit; pausing portfolio price fetches")


def _store(db: Session, symbol: str, rows: List[Tuple[date, float]]) -> None:
    if not rows:
        return
    have = {
        row.day: row for row in db.query(PriceClose).filter(
            PriceClose.ticker == symbol, PriceClose.day >= rows[0][0], PriceClose.day <= rows[-1][0]
        )
    }
    fresh = []
    seen = set()
    for day, close in rows:
        if day in seen:
            continue
        seen.add(day)
        if day not in have:
            fresh.append({"ticker": symbol, "day": day, "close": close})
        elif have[day].close != close:
            # The newest bar is still forming when first fetched: keep it current.
            have[day].close = close
    if fresh:
        db.bulk_insert_mappings(PriceClose, fresh)
    db.commit()


def _ask(symbol: str, start: date, end: date, budget: _Budget) -> Tuple[List[Tuple[date, float]], Optional[str]]:
    """One range of closes, and None or why there are none: "pending" (no
    call to spend), "limited" (the plan doesn't reach that far back) or
    "failed". A plan that can't reach `start` is asked again from as far back
    as it can go."""
    if start > end:
        return [], None
    if _paused(_price_retry.get(symbol)):
        return [], "failed"
    if not budget.spend():
        return [], "pending"
    try:
        rows = _fetch_closes(symbol, start, end)
    except PolygonRateLimited:
        _rate_limited()
        return [], "pending"
    except PolygonPlanLimited:
        floor = utc_today() - timedelta(days=PLAN_HISTORY_DAYS)
        if start >= floor or floor > end:
            return [], "limited"
        return _ask(symbol, floor, end, budget)
    except Exception as exc:  # noqa: BLE001 - one bad symbol shouldn't sink the page
        logger.warning("[%s] daily closes unavailable: %s", symbol, type(exc).__name__)
        _price_retry[symbol] = _now() + PRICE_RETRY
        return [], "failed"
    _price_retry.pop(symbol, None)
    return rows, None


def _fetch_range(db: Session, symbol: str, start: date, end: date, budget: _Budget) -> Optional[str]:
    rows, problem = _ask(symbol, start, end, budget)
    _store(db, symbol, rows)
    return problem


class _SplitFound(Exception):
    """A split turned up while prices were loading: what was worked out from
    the shares before it has to be worked out again."""


def _again_after_a_split(view):
    """Run a page's figures again when a split turned up part-way."""
    @functools.wraps(view)
    def run(*args, **kwargs):
        for _ in range(5):
            try:
                return view(*args, **kwargs)
            except _SplitFound:
                continue
        return view(*args, **kwargs)
    return run


def _newer_due(symbol: str, row: PriceCoverage, last: Optional[date]) -> bool:
    """Whether a close newer than the stored ones should be out."""
    waited = _naive_now() - row.checked_at > PRICE_RECHECK
    if _around_the_clock(symbol) or last is None:
        return waited
    session, out = latest_session()
    if row.checked_at < out:
        return True  # not asked since that day's closes came out
    return last < session and waited


def _newest_days(db: Session, symbols: Iterable[str]) -> Dict[str, date]:
    return dict(
        db.query(PriceClose.ticker, func.max(PriceClose.day))
        .filter(PriceClose.ticker.in_(list(symbols))).group_by(PriceClose.ticker).all()
    )


def _closes_on(db: Session, days: Dict[str, date]) -> Dict[str, float]:
    """Each symbol's stored close on its own day, in one query."""
    if not days:
        return {}
    return {
        symbol: close for symbol, day, close in db.query(PriceClose.ticker, PriceClose.day, PriceClose.close)
        .filter(PriceClose.ticker.in_(list(days)), PriceClose.day.in_(set(days.values())))
        if days[symbol] == day
    }


_market_days: Dict[Tuple[date, date], Dict[str, float]] = {}


def _market_closes(day: date, budget: _Budget) -> Optional[Dict[str, float]]:
    """Every US stock's close on one day (empty for a holiday), or None if
    it can't be had now. The last few are remembered: a second member's new
    stocks are then priced without a call."""
    global _market_off_until
    # Kept only for the day it was asked: a split changes what it would say.
    key = (day, market_today())
    if key in _market_days:
        return _market_days[key]
    if (
        stock_data_client._use_mock() or not stock_data_client.polygon.is_configured()
        or _paused(_market_off_until) or not budget.spend()
    ):
        return None
    try:
        closes = stock_data_client.polygon.get_market_closes(day)
    except PolygonRateLimited:
        _rate_limited()
        return None
    except Exception as exc:  # noqa: BLE001 - back to a call per stock
        logger.warning("Market closes for %s unavailable: %s", day, type(exc).__name__)
        _market_off_until = _now() + timedelta(hours=1)
        return None
    if closes:  # an empty one may be a holiday, or just late
        while len(_market_days) >= 4:
            _market_days.pop(next(iter(_market_days)))
        _market_days[key] = closes
    return closes


def _first_prices(db: Session, symbols: List[str], budget: _Budget) -> None:
    """The latest two closes for stocks with none stored, in two calls for
    all of them, so a new portfolio has its prices and day change at once
    while each stock's history is still being fetched."""
    if len(symbols) <= 2:
        return
    day, _ = latest_session()
    fresh, found = [], 0
    while found < 2:
        closes = _market_closes(day, budget)
        if closes is None:
            break
        if closes:
            found += 1
            fresh += [{"ticker": s, "day": day, "close": closes[s]} for s in symbols if s in closes]
        day -= timedelta(days=3 if day.weekday() == 0 else 1)
    if fresh:
        db.bulk_insert_mappings(PriceClose, fresh)
        db.commit()


def _update_from_market(db: Session, due: Dict[str, PriceCoverage], newest: Dict[str, date], budget: _Budget) -> None:
    """Bring many stocks up to date with one call per missing day, where
    that's fewer calls than one per stock. A stock the market file doesn't
    have, or whose price jumped as it does at a split, is left due for a call
    of its own."""
    session, _ = latest_session()
    behind = {
        s: newest[s] for s in due
        if not _around_the_clock(s) and s in newest and session - timedelta(days=7) <= newest[s] < session
    }
    if not behind:
        return
    first = min(behind.values())
    days = [d for i in range(1, (session - first).days + 1) if (d := first + timedelta(days=i)).weekday() < 5]
    if len(days) >= len(behind):
        return
    market: Dict[date, Dict[str, float]] = {}
    for day in days:
        closes = _market_closes(day, budget)
        if closes is None:
            return
        market[day] = closes
    previous = _closes_on(db, behind)
    fresh = []
    for symbol, last in behind.items():
        traded = [d for d in days if d > last and market[d]]
        if any(symbol not in market[d] for d in traded):
            continue
        prices = [previous[symbol]] + [market[d][symbol] for d in traded]
        if any(a <= 0 or b <= 0 or abs(math.log(b / a)) > MARKET_JUMP for a, b in zip(prices, prices[1:])):
            continue
        fresh += [{"ticker": symbol, "day": d, "close": market[d][symbol]} for d in traded]
        due[symbol].requested_to = max(due[symbol].requested_to, utc_today())
        due[symbol].checked_at = _naive_now()
        if traded:
            newest[symbol] = traded[-1]
    if fresh:
        db.bulk_insert_mappings(PriceClose, fresh)
    db.commit()


def _extend(db: Session, symbol: str, row: PriceCoverage, last: Optional[date], end: date, budget: _Budget) -> Optional[str]:
    """Ask for one symbol's closes since its newest stored one, that one
    included: if it comes back changed, the history before it has too."""
    # Bitcoin's newest days hold a live price until their close is in.
    held = last - timedelta(days=3) if last and symbol == BITCOIN else last
    begin = max(held or row.requested_to + timedelta(days=1), row.requested_from)
    rows, problem = _ask(symbol, begin, end, budget)
    if problem:
        return problem
    split = False
    if last and not _around_the_clock(symbol):
        before, after = _closes_on(db, {symbol: last}).get(symbol), dict(rows).get(last)
        if before and after and before > 0 and after > 0 and abs(math.log(after / before)) > REWRITTEN:
            known = splits_for(db, [symbol])
            ensure_splits(db, [symbol], _Budget(1), recheck=timedelta(0))
            now_known = splits_for(db, [symbol])
            rescaled = settle_splits(db, now_known)
            split = bool(rescaled) or now_known != known
            if not rescaled:
                # No split explains it: take the whole history as it is now.
                rows, problem = _ask(symbol, row.requested_from, end, budget)
                if problem:
                    return problem
    _store(db, symbol, rows)
    row.requested_to = max(row.requested_to, end)
    row.checked_at = _naive_now()
    db.commit()
    if split:
        raise _SplitFound(symbol)
    return None


def ensure_closes(db: Session, wants: Dict[str, Tuple[date, date]], budget: _Budget) -> Dict[str, str]:
    """For each symbol, make sure closes for its (from, to) window have been
    asked for, within budget. Symbols come back "ready" (asked; whatever the
    provider had is stored) or "pending" (not asked yet; ask again)."""
    today = utc_today()
    wants = {s: (start, min(end, today)) for s, (start, end) in wants.items()}

    def rows() -> Dict[str, PriceCoverage]:
        return {
            c.symbol: c for c in db.query(PriceCoverage)
            .filter(PriceCoverage.symbol.in_(list(wants))).populate_existing()
        }

    def needs(symbol: str, row: Optional[PriceCoverage], newest: Dict[str, date]) -> Tuple[bool, bool]:
        """(older days wanted, newer days due)"""
        start, end = wants[symbol]
        if row is None:
            return False, True
        older = start < row.requested_from - timedelta(days=STALE_AFTER_DAYS)
        newer = (end > row.requested_to or end >= today - timedelta(days=1)) and _newer_due(symbol, row, newest.get(symbol))
        return older, newer

    coverage, newest = rows(), _newest_days(db, wants)
    status = {symbol: "ready" for symbol in wants}
    if any(any(needs(s, coverage.get(s), newest)) for s in wants):
        with _lock:  # the breakdown and the chart load together; fetch once
            coverage, newest = rows(), _newest_days(db, wants)
            _update_from_market(
                db, {s: c for s, c in coverage.items() if needs(s, c, newest)[1]}, newest, budget,
            )
            _first_prices(
                db, [s for s in wants if s not in coverage and s not in newest and not _around_the_clock(s)], budget,
            )
            for symbol, (start, end) in wants.items():
                row = coverage.get(symbol)
                older, newer = needs(symbol, row, newest)
                if row is None:
                    problem = _fetch_range(db, symbol, start, end, budget)
                    if problem == "pending":
                        status[symbol] = "pending"
                    elif problem != "failed":  # a failure is asked again shortly
                        db.add(PriceCoverage(symbol=symbol, requested_from=start, requested_to=end, checked_at=_naive_now()))
                        db.commit()
                    continue
                if older:
                    problem = _fetch_range(db, symbol, start, row.requested_from - timedelta(days=1), budget)
                    if problem == "pending":
                        status[symbol] = "pending"
                        continue
                    if problem != "failed":
                        row.requested_from = start
                        db.commit()
                if newer and _extend(db, symbol, row, newest.get(symbol), end, budget) == "pending":
                    status[symbol] = "pending"
    if BITCOIN in wants:
        refresh_bitcoin(db)
    return status


def refresh_prices(db: Session) -> int:
    """Keep every symbol in use up to date without waiting for a visit: once
    a day's closes are out, normally one call for all of them, and one each
    for their splits and dividends. Run every minute; with nothing due it
    asks no one. Returns how many symbols were brought up to date."""
    if stock_data_client._use_mock() or _paused(_rate_limited_until):
        return 0
    today = utc_today()
    in_use = {
        c.symbol: (c.requested_from, today) for c in db.query(PriceCoverage)
        .filter(PriceCoverage.requested_to >= today - timedelta(days=7)) if not _around_the_clock(c.symbol)
    }
    if not in_use:
        return 0
    # Splits first, so a price is never stored in shares the trades aren't in.
    stocks = sorted(in_use)
    _refresh_splits_together(db, stocks, _Budget(1))
    settle_splits(db, splits_for(db, stocks))
    _refresh_dividends_together(db, stocks, _Budget(1))
    _backfill_missing_extras(db)
    before = _newest_days(db, in_use)
    try:
        ensure_closes(db, in_use, _Budget(2))
    except _SplitFound:
        pass  # stored; the next page load reads it
    after = _newest_days(db, in_use)
    return sum(1 for s in after if after[s] != before.get(s))


# The provider's sector is its SIC code's division ("Manufacturing" for an
# oil major); for the common names, the familiar sector instead.
KNOWN_SECTORS = {
    **dict.fromkeys(("AAPL", "MSFT", "NVDA", "AMD", "AVGO", "ORCL", "CRM", "ADBE", "INTC", "CSCO", "QCOM", "TXN",
                     "IBM", "NOW", "PLTR", "MU", "AMAT", "SHOP", "SNOW", "UBER", "TSM", "ASML"), "Technology"),
    **dict.fromkeys(("GOOGL", "GOOG", "META", "NFLX", "DIS", "T", "VZ", "TMUS", "SPOT", "RDDT"), "Communication Services"),
    **dict.fromkeys(("AMZN", "TSLA", "HD", "MCD", "NKE", "SBUX", "LOW", "BKNG", "NIO", "RIVN", "GM", "F", "CMG"), "Consumer Discretionary"),
    **dict.fromkeys(("WMT", "COST", "PG", "KO", "PEP", "PM", "MO", "CL", "TGT"), "Consumer Staples"),
    **dict.fromkeys(("XOM", "CVX", "COP", "OXY", "SLB", "EOG", "BP", "SHEL"), "Energy"),
    **dict.fromkeys(("JPM", "BAC", "WFC", "GS", "MS", "C", "V", "MA", "AXP", "BRK.B", "BRK.A", "SCHW", "PYPL", "SOFI",
                     "HOOD", "COIN", "BLK"), "Financials"),
    **dict.fromkeys(("UNH", "JNJ", "LLY", "PFE", "MRK", "ABBV", "TMO", "ABT", "NVO", "AMGN", "CVS", "ISRG"), "Health Care"),
    **dict.fromkeys(("BA", "CAT", "GE", "HON", "UPS", "LMT", "RTX", "DE", "UNP"), "Industrials"),
    **dict.fromkeys(("NEE", "DUK", "SO"), "Utilities"),
    **dict.fromkeys(("AMT", "PLD", "O", "SPG"), "Real Estate"),
    **dict.fromkeys(("LIN", "NEM", "FCX"), "Materials"),
    **dict.fromkeys(("SPY", "VOO", "IVV", "VTI", "QQQ", "DIA", "IWM", "SCHD", "VT", "VXUS", "VEA", "VWO", "VUG", "VTV",
                     "SCHB", "SCHX", "ITOT", "RSP", "QQQM", "SPLG"), "Funds"),
    **dict.fromkeys(("IBIT", "FBTC", "GBTC", "BITO", "MSTR"), "Bitcoin"),
    **dict.fromkeys(("BND", "AGG", "TLT", "SHY", "IEF", "BIL", "SGOV", "TIP"), "Bonds"),
    **dict.fromkeys(("GLD", "IAU", "SLV"), "Commodities"),
}
UNCLASSIFIED = "Unclassified"


def _company(db: Session, tickers: List[str], budget: _Budget) -> Dict[str, Dict[str, Optional[str]]]:
    """Name and sector: the stock pages' cache if it has them, then what was
    looked up before, else one details call each, with whatever budget the
    prices left over."""
    summaries = {row.ticker: row for row in db.query(StockSummary).filter(StockSummary.ticker.in_(tickers))}
    for row in db.query(SecurityName).filter(SecurityName.ticker.in_(tickers)):
        _meta.setdefault(row.ticker, {"name": row.name, "sector": row.sector})
    result = {}
    for ticker in tickers:
        row = summaries.get(ticker)
        if row and row.sector and (ticker in COMMON_NAMES or row.name not in (None, "", ticker)):
            result[ticker] = {"name": row.name, "sector": row.sector}
        elif ticker in _meta:
            result[ticker] = _meta[ticker]
        elif _meta_retry.get(ticker, _now()) <= _now() and budget.spend():
            try:
                found = _fetch_meta(ticker)
            except PolygonRateLimited:
                _rate_limited()
                found = None
            else:
                # A failed lookup is asked again later, not kept as "no name".
                if found is None:
                    _meta_retry[ticker] = _now() + META_RETRY
            if found is not None:
                _meta[ticker] = found
                _meta_retry.pop(ticker, None)
                if found["name"] and found["name"] != ticker:
                    db.merge(SecurityName(ticker=ticker, name=found["name"], sector=found["sector"]))
                    db.commit()
            result[ticker] = found or {"name": row.name if row else None, "sector": None}
        else:
            result[ticker] = {"name": row.name if row else None, "sector": None}
    return result


def closed_names(db: Session, closed: Dict[str, Dict[str, Any]], prices_settled: bool) -> Dict[str, Optional[str]]:
    """Everyday names for positions since sold. One not known yet is looked
    up, one a visit and only once no price is waiting on the same calls."""
    unknown = [t for t, p in closed.items() if p["asset"] == "stock" and t not in COMMON_NAMES]
    found = _company(db, unknown, _Budget(1 if prices_settled else 0)) if unknown else {}
    return {
        t: CRYPTO_NAMES.get(t) if p["asset"] == "crypto"
        else clean_name(t) if p["asset"] == "other"
        else common_name(t, found.get(t, {}).get("name"))
        for t, p in closed.items()
    }


# ── the day's change ───────────────────────────────────────────────────────
#
# A stock's day is its latest trading day: the newest close against the close
# before it. The provider posts a day's close only once that day is over, so
# measuring from the last close before today would compare a price with
# itself and read 0. The page names the day when it isn't today.
# Crypto's day starts at midnight US Central. It trades through the
# night, so its price at midnight is kept in `price_marks`: bitcoin's comes from
# `refresh_bitcoin` with the live price, any other's from
# `take_midnight_marks`, which the app runs every minute. Failing both, the
# last close before the day stands in.

CENTRAL = ZoneInfo("America/Chicago")
# How long after midnight a mark still counts as taken at midnight.
MARK_WINDOW = timedelta(minutes=20)
MARK_CALLS = 2


def central_now() -> datetime:
    return _now().astimezone(CENTRAL)


def central_today() -> date:
    return central_now().date()


def _around_the_clock(symbol: str) -> bool:
    return symbol.startswith("X:")


def _close_before(db: Session, symbol: str, day: date) -> Optional[float]:
    return (
        db.query(PriceClose.close)
        .filter(PriceClose.ticker == symbol, PriceClose.day < day)
        .order_by(PriceClose.day.desc()).limit(1).scalar()
    )


def take_midnight_marks(db: Session) -> int:
    """Record each crypto symbol's price for the Central day just begun, while
    it's still just past midnight. Returns how many were taken."""
    now = central_now()
    today = now.date()
    midnight = datetime(today.year, today.month, today.day, tzinfo=CENTRAL)
    if now - midnight > MARK_WINDOW:
        return 0
    symbols = [s for (s,) in db.query(PriceCoverage.symbol) if _around_the_clock(s)]
    if BITCOIN in symbols:
        refresh_bitcoin(db)
    marked = {t for (t,) in db.query(PriceMark.ticker).filter(PriceMark.day == today)}
    budget = _Budget(MARK_CALLS)
    taken = 0
    for symbol in symbols:
        if symbol in marked:
            continue
        last = db.query(func.max(PriceClose.day)).filter(PriceClose.ticker == symbol).scalar()
        if last is None:
            continue
        with _lock:
            if _fetch_range(db, symbol, last, utc_today(), budget) is not None:
                continue  # try again next minute
        price = (
            db.query(PriceClose.close).filter(PriceClose.ticker == symbol)
            .order_by(PriceClose.day.desc()).limit(1).scalar()
        )
        db.add(PriceMark(ticker=symbol, day=today, price=price, taken_at=_naive_now()))
        db.commit()
        taken += 1
    return taken


def _trading_day(symbol: Optional[str], newest: date, today: date) -> date:
    """The day a symbol's change covers, given the day of its newest close."""
    return today if symbol and _around_the_clock(symbol) else min(newest, today)


def day_start_prices(db: Session, symbols: Iterable[str], today: date) -> Dict[str, float]:
    """The price each symbol's day is measured from: crypto's at midnight
    Central starting `today`, a stock's at the close before its latest one.
    A stock with no recent close has no day to measure."""
    symbols = list(set(symbols))
    if not symbols:
        return {}
    # Enough days back to hold the close before a recent one, long weekends
    # included, for every symbol in one query.
    recent: Dict[str, List[Tuple[date, float]]] = {}
    for symbol, day, close in (
        db.query(PriceClose.ticker, PriceClose.day, PriceClose.close)
        .filter(PriceClose.ticker.in_(symbols), PriceClose.day >= today - timedelta(days=STALE_AFTER_DAYS + 10))
        .order_by(PriceClose.day)
    ):
        recent.setdefault(symbol, []).append((day, close))
    marks = dict(
        db.query(PriceMark.ticker, PriceMark.price)
        .filter(PriceMark.day == today, PriceMark.ticker.in_(symbols))
    )

    def close_before(symbol: str, day: date) -> Optional[float]:
        earlier = [close for at, close in recent[symbol] if at < day]
        return earlier[-1] if earlier else _close_before(db, symbol, day)

    result: Dict[str, float] = {}
    missed: Dict[str, float] = {}
    for symbol in symbols:
        days = [day for day, _ in recent.get(symbol, [])]
        if _around_the_clock(symbol):
            # UTC's day can be a day ahead of Central's in the evening.
            if not days or days[-1] < today:
                continue  # no price from today yet, so no change to show
            price = marks.get(symbol)
            if price is None:
                price = close_before(symbol, today)
                if price is not None:
                    missed[symbol] = price
        else:
            days = [day for day in days if day <= today]
            if not days or days[-1] < today - timedelta(days=STALE_AFTER_DAYS):
                continue
            price = close_before(symbol, _trading_day(symbol, days[-1], today))
        if price is not None:
            result[symbol] = price
    if missed:
        # Missed midnight: keep the stand-in so the day's start doesn't move.
        with _lock:
            marked = {t for (t,) in db.query(PriceMark.ticker).filter(PriceMark.day == today, PriceMark.ticker.in_(list(missed)))}
            for symbol, price in missed.items():
                if symbol not in marked:
                    db.add(PriceMark(ticker=symbol, day=today, price=price, taken_at=_naive_now()))
            db.commit()
    return result


# ── live stock prices ──────────────────────────────────────────────────────
#
# A day's closes come out after the market shuts, so while it's open the
# price is Tiingo's latest trade on IEX: one call for every stock, asked at
# most every three minutes. Kept in memory only, never stored as a
# close, so the real close replaces it as soon as it's out.

LIVE_RECHECK = timedelta(minutes=3)
MARKET_OPEN, MARKET_SHUT = (9, 30), (16, 0)
_live: Dict[str, Tuple[float, datetime]] = {}
_live_next: Optional[datetime] = None


def market_open_now() -> bool:
    now = _now().astimezone(EASTERN)
    return now.weekday() < 5 and MARKET_OPEN <= (now.hour, now.minute) < MARKET_SHUT


def live_prices(symbols: Iterable[str]) -> Dict[str, float]:
    """Today's latest price for each stock that has traded today, while
    the market is open; nothing otherwise."""
    global _live_next
    stocks = sorted({s for s in symbols if s and not _around_the_clock(s)})
    if not stocks or stock_data_client._use_mock() or not tiingo_client.is_configured():
        return {}
    if not market_open_now():
        return {}
    if not (_live_next and _live_next > _now()):
        _live_next = _now() + LIVE_RECHECK
        try:
            _live.update(tiingo_client.get_live_prices(stocks))
        except Exception as exc:  # noqa: BLE001 - the last close stands in
            logger.warning("Live stock prices unavailable: %s", type(exc).__name__)
    today = market_today()
    return {
        s: price for s in stocks
        if (hit := _live.get(s)) and (price := hit[0]) > 0 and hit[1].astimezone(EASTERN).date() == today
    }


def quotes(db: Session, positions: Dict[str, Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """Price and name for each open position. Fetches each symbol's closes
    back to its first trade in the same call, so the chart rarely needs
    another."""
    if not positions:
        return {}
    budget = _Budget(CALLS_PER_REQUEST)
    today = utc_today()
    symbols = {t: market_symbol(t, p["asset"]) for t, p in positions.items()}
    wants = {
        s: (p["first"] or today - timedelta(days=365), today)
        for t, p in positions.items() if (s := symbols[t])
    }
    status = ensure_closes(db, wants, budget)
    latest = _newest_days(db, wants)
    latest_close = _closes_on(db, latest)
    stocks = [t for t, p in positions.items() if p["asset"] == "stock"]
    company = _company(db, stocks, budget)
    stale_before = today - timedelta(days=STALE_AFTER_DAYS)
    day_starts = day_start_prices(db, [s for s in symbols.values() if s and latest.get(s)], central_today())
    live = live_prices(s for t, s in symbols.items() if positions[t]["asset"] == "stock")
    market_day = market_today()
    result = {}
    for ticker, position in positions.items():
        symbol = symbols[ticker]
        day = latest.get(symbol) if symbol else None
        price = latest_close.get(symbol) if day else None
        if symbol in live and day and day < market_day:
            # Trading now: today's price, measured from the last close.
            price, day = live[symbol], market_day
            day_starts[symbol] = latest_close[symbol]
        if position["asset"] == "crypto":
            info = {"name": CRYPTO_NAMES.get(ticker, ticker), "sector": "Bitcoin"}
        elif position["asset"] == "other":
            info = {"name": clean_name(ticker), "sector": "Other holdings"}
        else:
            info = company.get(ticker, {"name": None, "sector": None})
            if ticker in KNOWN_SECTORS:
                info = {**info, "sector": KNOWN_SECTORS[ticker]}
            info = {**info, "name": common_name(ticker, info["name"])}

        if price is not None:
            state = "sample" if stock_data_client._use_mock() else ("live" if day >= stale_before else "stale")
        elif symbol and status.get(symbol) == "pending":
            state = "pending"
        elif position["lastPrice"] is not None:
            # No market price to be had: value it at the last trade.
            price, day, state = position["lastPrice"], position["lastTradeDate"], "trade"
        else:
            state = "unavailable"
        result[ticker] = {
            **info, "price": price, "status": state, "asOf": day.isoformat() if day else None,
            "day": day, "dayStart": day_starts.get(symbol) if state != "trade" else None,
        }
    return result


# ── stock splits ────────────────────────────────────────────────────────────
#
# A trade from before a split is recorded in the old shares: 10 NVDA bought
# in 2017 are 400 today. Trades are stored exactly as uploaded and adjusted
# when read, so every share count, average cost and chart point is in
# today's shares (which is also how the provider's closes are adjusted).
# Splits come from the provider: one call for every ticker a day, else one
# call per ticker a week. Its free plan goes back two years, so older ones come
# with the price backfill (Tiingo) and from a built-in list of well-known ones.
#
# Stored closes are in the shares of the day they were fetched, so a split
# since then rescales them (`settle_splits`). An announced split changes
# nothing until its day.
#
# Some sources adjust old trades themselves. A trade whose price already
# matches that day's split-adjusted close is left alone rather than
# adjusted twice.

SPLIT_RECHECK = timedelta(days=7)
# How often one call asks about every ticker's splits, or dividends.
TOGETHER_RECHECK = timedelta(days=1)
TOGETHER_MAX = 100
SPLIT_CALLS_PER_REQUEST = 2
# (ticker, execution date, split_from, split_to)
KNOWN_SPLITS = [
    ("AAPL", date(2020, 8, 31), 1, 4),
    ("TSLA", date(2020, 8, 31), 1, 5), ("TSLA", date(2022, 8, 25), 1, 3),
    ("NVDA", date(2021, 7, 20), 1, 4), ("NVDA", date(2024, 6, 10), 1, 10),
    ("AMZN", date(2022, 6, 6), 1, 20),
    ("GOOGL", date(2022, 7, 18), 1, 20), ("GOOG", date(2022, 7, 18), 1, 20),
    ("SHOP", date(2022, 6, 29), 1, 10),
    ("AVGO", date(2024, 7, 15), 1, 10),
    ("CMG", date(2024, 6, 26), 1, 50),
    ("WMT", date(2024, 2, 26), 1, 3),
    ("SCHD", date(2024, 10, 11), 1, 3),
    ("SMCI", date(2024, 10, 1), 1, 10),
    ("LRCX", date(2024, 10, 3), 1, 10),
    ("MSTR", date(2024, 8, 8), 1, 10),
    ("NFLX", date(2025, 11, 17), 1, 10),
]


def _fetch_splits(ticker: str) -> List[Tuple[date, float, float]]:
    if stock_data_client._use_mock():
        return [(d, f, t) for k, d, f, t in KNOWN_SPLITS if k == ticker]
    stock_data_client._require_real_data_configured()
    return stock_data_client.polygon.get_splits(ticker)


def _fetch_together(kind: str, tickers: List[str], budget: _Budget) -> Optional[Dict[str, list]]:
    """Every ticker's splits or dividends in one call, by ticker, or None if
    that can't be had: the caller goes back to a call per ticker."""
    if (
        stock_data_client._use_mock() or not stock_data_client.polygon.is_configured()
        or _paused(_together_off_until.get(kind)) or not budget.spend()
    ):
        return None
    polygon = stock_data_client.polygon
    found: Dict[str, list] = {}
    try:
        for i in range(0, len(tickers), TOGETHER_MAX):
            fetch = polygon.get_splits_for if kind == "splits" else polygon.get_dividends_for
            found.update(fetch(tickers[i:i + TOGETHER_MAX]))
    except PolygonRateLimited:
        _rate_limited()
        return None
    except Exception as exc:  # noqa: BLE001 - a call per ticker still works
        logger.warning("%s for %d stocks together unavailable: %s", kind, len(tickers), type(exc).__name__)
        _together_off_until[kind] = _now() + timedelta(hours=6)
        return None
    return found


_together_off_until: Dict[str, datetime] = {}
# When a stock's dividends were last part of the one call, whatever it said.
_dividends_asked: Dict[str, datetime] = {}


def _asked_together(ticker: str) -> bool:
    at = _dividends_asked.get(ticker)
    return at is not None and _now() - at < TOGETHER_RECHECK


def _save_splits(db: Session, ticker: str, found: List[Tuple[date, float, float]]) -> None:
    """The provider's answer replaces what's stored for the years it covers;
    older splits, from the price backfill, stay."""
    covers = min([day for day, _, _ in found] + [utc_today() - timedelta(days=PLAN_HISTORY_DAYS)])
    db.query(StockSplit).filter(StockSplit.ticker == ticker, StockSplit.execution_date >= covers).delete()
    for day, split_from, split_to in {row[0]: row for row in found}.values():
        db.add(StockSplit(ticker=ticker, execution_date=day, split_from=split_from, split_to=split_to))


def _mark_checked(db: Session, model: Any, ticker: str, found: bool) -> None:
    check = _fresh(db, model, ticker)
    if check is None:
        db.add(model(ticker=ticker, checked_at=_naive_now(), found=found))
    else:
        check.checked_at, check.found = _naive_now(), found


def _checks(db: Session, model: Any, tickers: List[str]) -> Dict[str, Any]:
    return {c.ticker: c for c in db.query(model).filter(model.ticker.in_(tickers)).populate_existing()}


def _refresh_splits_together(db: Session, tickers: List[str], budget: _Budget) -> None:
    def due_now() -> List[str]:
        checks = _checks(db, SplitCheck, tickers)
        return [t for t in tickers if _split_check_due(checks.get(t), TOGETHER_RECHECK)]

    if len(due_now()) < 2:
        return
    with _ticker_lock("splits", "*"):
        due = due_now()  # another page may have asked while this one waited
        found = _fetch_together("splits", due, budget) if len(due) > 1 else None
        if found is None:
            return
        for ticker in due:
            with _ticker_lock("splits", ticker):
                _save_splits(db, ticker, found.get(ticker, []))
                _mark_checked(db, SplitCheck, ticker, True)
                db.commit()


def ensure_splits(db: Session, tickers: List[str], budget: _Budget, recheck: Optional[timedelta] = None) -> None:
    """Ask the provider for the stocks' splits where that's due: together in
    one call if it can, else a call each, within budget."""
    if recheck is None:
        _refresh_splits_together(db, tickers, budget)
    recheck = SPLIT_RECHECK if recheck is None else recheck
    checks = {c.ticker: c for c in db.query(SplitCheck).filter(SplitCheck.ticker.in_(tickers))}
    for ticker in tickers:
        if not _split_check_due(checks.get(ticker), recheck):
            continue
        with _ticker_lock("splits", ticker):
            # Two pages loading at once both find a ticker due; the second
            # to get here sees the first one's answer and leaves it.
            check = _fresh(db, SplitCheck, ticker)
            if not _split_check_due(check, recheck):
                continue
            if not budget.spend():
                return
            try:
                found = _fetch_splits(ticker)
            except PolygonRateLimited:
                _rate_limited()
                return
            except Exception as exc:  # noqa: BLE001 - the built-in list stands in
                logger.warning("[%s] splits unavailable: %s", ticker, type(exc).__name__)
                found = None
            if found is not None:
                _save_splits(db, ticker, found)
            _mark_checked(db, SplitCheck, ticker, found is not None or bool(check and check.found))
            db.commit()


def _split_check_due(check: Optional[Any], recheck: timedelta = SPLIT_RECHECK) -> bool:
    return check is None or _naive_now() - check.checked_at >= recheck


# One lock per (kind, ticker): a refresh deletes and re-inserts the ticker's
# rows, so two at once (a request and the background dividend worker, or two
# pages loading together) could leave duplicate rows or race on the check
# row's primary key. Different tickers still refresh in parallel.
_ticker_locks: Dict[str, threading.Lock] = {}
_ticker_locks_guard = threading.Lock()


def _ticker_lock(kind: str, ticker: str) -> threading.Lock:
    with _ticker_locks_guard:
        return _ticker_locks.setdefault(f"{kind}:{ticker}", threading.Lock())


def _fresh(db: Session, model: Any, ticker: str) -> Optional[Any]:
    """The check row as committed now, not as this session first read it."""
    return db.query(model).filter(model.ticker == ticker).populate_existing().first()


def splits_for(db: Session, tickers: List[str]) -> Dict[str, List[Tuple[date, float]]]:
    """Each ticker's splits so far as (execution date, new shares per old
    share): what the providers have said, and any well-known one they left out."""
    result: Dict[str, List[Tuple[date, float]]] = {}
    for row in db.query(StockSplit).filter(StockSplit.ticker.in_(list(tickers))):
        if row.split_from > 0 and row.split_to > 0:
            result.setdefault(row.ticker, []).append((row.execution_date, row.split_to / row.split_from))
    wanted = set(tickers)
    for ticker, day, split_from, split_to in KNOWN_SPLITS:
        if ticker in wanted and not any(abs((day - known).days) <= SAME_ACTION_DAYS for known, _ in result.get(ticker, [])):
            result.setdefault(ticker, []).append((day, split_to / split_from))
    today = market_today()
    return {t: sorted(s for s in v if s[0] <= today) for t, v in result.items() if any(s[0] <= today for s in v)}


# Two providers' dates for one split or dividend can be a few days apart.
SAME_ACTION_DAYS = 5
# (symbol, split date) whose stored closes are known to be in the new shares.
_settled: set = set()


def settle_splits(db: Session, splits: Dict[str, List[Tuple[date, float]]]) -> List[str]:
    """Put closes stored before a split into the shares after it. Returns the
    symbols rescaled.

    The closes say whether that's still to do: unadjusted, they fall by the
    split's ratio overnight on its day. With none from after it yet, they're
    as old as the last time the provider was asked."""
    todo = [
        (ticker, day, ratio) for ticker, own in splits.items() for day, ratio in own
        if (ticker, day) not in _settled and abs(math.log(ratio)) > MARKET_JUMP
    ]
    if not todo or stock_data_client._use_mock():
        return []
    changed = []
    with _lock:
        for ticker, day, ratio in todo:
            before = _close_before(db, ticker, day)
            after = (
                db.query(PriceClose.close).filter(PriceClose.ticker == ticker, PriceClose.day >= day)
                .order_by(PriceClose.day).limit(1).scalar()
            )
            if not before or before <= 0 or (after is not None and after <= 0):
                _settled.add((ticker, day))  # any that come later come adjusted
                continue
            if after is None:
                checked = db.query(PriceCoverage.checked_at).filter(PriceCoverage.symbol == ticker).scalar()
                opened = datetime(day.year, day.month, day.day, tzinfo=EASTERN).astimezone(timezone.utc).replace(tzinfo=None)
                behind = checked is None or checked < opened
            else:
                behind = abs(math.log(before / after) - math.log(ratio)) < 0.25 * abs(math.log(ratio))
            if behind:
                db.query(PriceClose).filter(PriceClose.ticker == ticker, PriceClose.day < day).update(
                    {PriceClose.close: PriceClose.close / ratio}, synchronize_session=False)
                db.commit()
                db.expire_all()
                logger.info("[%s] stored closes rescaled for the split on %s", ticker, day)
                changed.append(ticker)
            _settled.add((ticker, day))
    return changed


# ── dividends from the public record ────────────────────────────────────────
#
# Most exports carry trades but not the dividends they earned. Every stock's
# dividend history is public, and the trades say how many shares were held
# the day before each ex-date, so a payment missing from the file is worked
# out: shares then (in that day's shares, before later splits) times the
# declared cash per share, received on the pay date. A payment the file does
# record, near the same dates, is kept instead. One call a day asks about every
# stock; failing that, each is rechecked every few days, a call per request,
# since the provider's allowance is small and prices come first. Payments older
# than the provider's plan reaches come with the price backfill.

DIVIDEND_RECHECK = timedelta(days=3)
# A history neither provider could give is asked for again sooner.
DIVIDEND_RETRY = timedelta(hours=1)
DIVIDEND_CALLS_PER_REQUEST = 1
# The rest are fetched in the background, one every this many seconds, so
# a long list fills in without the page open and without bursting the
# provider's per-minute allowance.
DIVIDEND_FETCH_SPACING = 15
# A recorded payment this close to an estimated one's ex-date and pay date
# is the same payment.
RECORDED_BEFORE = timedelta(days=5)
RECORDED_AFTER = timedelta(days=12)
# Sample data's payers: cash per share and the months they go ex.
SAMPLE_PAYERS = {
    "AAPL": (0.25, (2, 5, 8, 11)), "MSFT": (0.83, (2, 5, 8, 11)), "JPM": (1.25, (1, 4, 7, 10)),
    "XOM": (0.99, (2, 5, 8, 11)), "KO": (0.51, (3, 6, 9, 11)), "JNJ": (1.24, (2, 5, 8, 11)),
    "VTI": (0.93, (3, 6, 9, 12)), "SCHD": (0.26, (3, 6, 9, 12)), "GOOGL": (0.21, (3, 6, 9, 12)),
}


def _sample_dividends(ticker: str) -> List[Tuple[date, Optional[date], float]]:
    payer = SAMPLE_PAYERS.get(ticker)
    if not payer:
        return []
    amount, months = payer
    today = utc_today()
    out = []
    for year in range(today.year - 6, today.year + 1):
        for month in months:
            ex = date(year, month, 10)
            if ex <= today + timedelta(days=45):
                out.append((ex, ex + timedelta(days=14), amount))
    return out


def _fetch_dividends(ticker: str) -> List[Tuple[date, Optional[date], float]]:
    """Polygon first, for its pay dates; Tiingo when Polygon can't answer or
    has nothing (it covers mutual funds, which Polygon's stock data doesn't).
    A rate limit is passed up so the caller can wait."""
    if stock_data_client._use_mock():
        return _sample_dividends(ticker)
    stock_data_client._require_real_data_configured()
    failure: Optional[Exception] = None
    try:
        # The one call for every stock had nothing on it: no need to ask again.
        found = [] if _asked_together(ticker) else stock_data_client.polygon.get_dividends(ticker)
        if found:
            return found
    except PolygonRateLimited:
        raise
    except Exception as exc:  # noqa: BLE001 - try the other provider
        logger.warning("[%s] Polygon dividends unavailable: %s", ticker, exc)
        failure = exc
    if tiingo_client.is_configured():
        try:
            return tiingo_client.get_dividends(ticker)
        except TiingoRateLimited as exc:
            # Not "no dividends": that would drop a fund's stored history.
            raise failure or exc
    if failure:
        raise failure
    return []


def _dividend_check_due(check: Optional[Any]) -> bool:
    if check is None:
        return True
    age = _naive_now() - check.checked_at
    return age >= (DIVIDEND_RECHECK if check.found else DIVIDEND_RETRY)


def _save_dividends(db: Session, ticker: str, found: List[Tuple[date, Optional[date], float]]) -> None:
    """As `_save_splits`: the answer replaces the years it covers."""
    covers = min([ex for ex, _, _ in found] + [utc_today() - timedelta(days=PLAN_HISTORY_DAYS)])
    db.query(StockDividend).filter(StockDividend.ticker == ticker, StockDividend.ex_date >= covers).delete()
    for ex, pay, amount in dict.fromkeys(found):
        db.add(StockDividend(ticker=ticker, ex_date=ex, pay_date=pay, cash_amount=amount))


def _refresh_dividends_together(db: Session, tickers: List[str], budget: _Budget) -> None:
    """One call for every stock's dividends. One the answer doesn't have is
    left to its own check, which can ask Tiingo (a mutual fund, say)."""
    def due_now() -> List[str]:
        checks = _checks(db, DividendCheck, tickers)
        return [
            t for t in tickers if not _asked_together(t)
            and ((c := checks.get(t)) is None or _naive_now() - c.checked_at >= TOGETHER_RECHECK)
        ]

    if len(due_now()) < 2:
        return
    with _ticker_lock("dividends", "*"):
        due = due_now()
        found = _fetch_together("dividends", due, budget) if len(due) > 1 else None
        if found is None:
            return
        _dividends_asked.update(dict.fromkeys(due, _now()))
        for ticker in due:
            rows = found.get(ticker)
            if not rows and tiingo_client.is_configured():
                continue
            with _ticker_lock("dividends", ticker):
                _save_dividends(db, ticker, rows or [])
                _mark_checked(db, DividendCheck, ticker, True)
                db.commit()


def ensure_dividends(db: Session, tickers: List[str], budget: _Budget) -> int:
    """Ask the provider for stocks' dividend histories, together in one call
    if it can, else a call each, within budget. Returns how many have never
    been asked about yet."""
    _refresh_dividends_together(db, tickers, budget)
    checks = {c.ticker: c for c in db.query(DividendCheck).filter(DividendCheck.ticker.in_(tickers))}
    for ticker in tickers:
        if not _dividend_check_due(checks.get(ticker)):
            continue
        with _ticker_lock("dividends", ticker):
            # The background worker (or another request) may have refreshed
            # this ticker while this one waited for the lock.
            check = _fresh(db, DividendCheck, ticker)
            if check is not None:
                checks[ticker] = check
            if not _dividend_check_due(check):
                continue
            if not budget.spend():
                break
            try:
                found = _fetch_dividends(ticker)
            except PolygonRateLimited:
                _rate_limited()
                break
            except Exception as exc:  # noqa: BLE001 - recorded dividends still count
                logger.warning("[%s] dividends unavailable: %s", ticker, type(exc).__name__)
                found = None
            if found is not None:
                _save_dividends(db, ticker, found)
            if check is None:
                check = DividendCheck(ticker=ticker, checked_at=_naive_now(), found=found is not None)
                db.add(check)
                checks[ticker] = check
            else:
                check.checked_at = _naive_now()
                check.found = found is not None
            db.commit()
    unasked = [t for t in tickers if t not in checks]
    due = [t for t in tickers if _dividend_check_due(checks.get(t))]
    if due and not stock_data_client._use_mock():
        _queue_dividends(due)
    return len(unasked)


_dividend_queue: List[str] = []
_dividend_queue_lock = threading.Lock()
_dividend_worker: Optional[threading.Thread] = None


def _queue_dividends(tickers: List[str]) -> None:
    """Fetch these stocks' histories in the background, spaced out."""
    global _dividend_worker
    with _dividend_queue_lock:
        for t in tickers:
            if t not in _dividend_queue:
                _dividend_queue.append(t)
        if _dividend_worker is None or not _dividend_worker.is_alive():
            _dividend_worker = threading.Thread(target=_drain_dividends, name="dividend-histories", daemon=True)
            _dividend_worker.start()


def _drain_dividends() -> None:
    import time

    from app.database import SessionLocal

    while True:
        time.sleep(DIVIDEND_FETCH_SPACING)
        if _rate_limited_until and _rate_limited_until > _now():
            continue
        with _dividend_queue_lock:
            if not _dividend_queue:
                return
            ticker = _dividend_queue.pop(0)
        db = SessionLocal()
        try:
            ensure_dividends(db, [ticker], _Budget(1))
        except Exception as exc:  # noqa: BLE001 - keep the worker alive
            logger.warning("[%s] background dividends failed: %s", ticker, exc)
        finally:
            db.close()


def dividend_history(db: Session, tickers: List[str]) -> Dict[str, List[Tuple[date, Optional[date], float]]]:
    out: Dict[str, List[Tuple[date, Optional[date], float]]] = {}
    if not tickers:
        return out
    for row in db.query(StockDividend).filter(StockDividend.ticker.in_(tickers)).order_by(StockDividend.ex_date):
        out.setdefault(row.ticker, []).append((row.ex_date, row.pay_date, row.cash_amount))
    return out


def estimate_dividends(
    holdings: List[Any], transactions: List[Any], recorded: List[Any],
    splits: Dict[str, List[Tuple[date, float]]], history: Dict[str, List[Tuple[date, Optional[date], float]]],
    today: date,
) -> List[Any]:
    """Payments the public record says were made on shares held, that the
    file doesn't have. Holdings and trades are in today's shares."""
    as_of = holdings[0].as_of if holdings else None
    snapshot = {h.ticker: h.shares for h in holdings}
    trades: Dict[str, List[Any]] = {}
    for tx in transactions:
        trades.setdefault(tx.ticker, []).append(tx)
    have: Dict[str, List[date]] = {}
    for d in recorded:
        have.setdefault(d.ticker, []).append(d.trade_date)

    def signed(tx: Any) -> float:
        return tx.shares if tx.side == "buy" else -tx.shares

    out = []
    for ticker, rows in history.items():
        txs = trades.get(ticker, [])
        firsts = [t.trade_date for t in txs]
        if as_of and ticker in snapshot:
            # As the value history does: a snapshot's shares are taken to
            # have been held a year before its date, less later trades.
            firsts.append(as_of - timedelta(days=365))
        if not firsts:
            continue
        known_from = min(firsts)
        for ex, pay, cash in rows:
            paid = pay or ex
            if ex <= known_from or paid > today:
                continue
            # Held at the close the day before the ex-date.
            if as_of:
                if ex > as_of:
                    shares = snapshot.get(ticker, 0.0) + sum(signed(t) for t in txs if as_of < t.trade_date < ex)
                else:
                    shares = snapshot.get(ticker, 0.0) - sum(signed(t) for t in txs if ex <= t.trade_date <= as_of)
            else:
                shares = sum(signed(t) for t in txs if t.trade_date < ex)
            if shares <= EPSILON:
                continue
            amount = shares / _split_factor(splits.get(ticker, []), ex) * cash
            if amount < 0.005:
                continue
            if any(ex - RECORDED_BEFORE <= day <= paid + RECORDED_AFTER for day in have.get(ticker, [])):
                continue
            out.append(SimpleNamespace(
                id=None, ticker=ticker, asset="stock", side="dividend", trade_date=paid, shares=None, price=None,
                fees=0.0, account=None, source=None, notes=None, amount=round(amount, 2), realized_reported=None,
                label=ticker, estimated=True, per_share=amount / shares,
            ))
    return out


def _split_factor(splits: List[Tuple[date, float]], day: date) -> float:
    # A split takes effect from the open on its execution date, so a trade
    # on that day is already in the new shares.
    factor = 1.0
    for execution_date, ratio in splits:
        if execution_date > day:
            factor *= ratio
    return factor


def _already_adjusted(price: float, factor: float, close: Optional[float]) -> bool:
    """True when the trade's price sits nearer the split-adjusted close than
    the unadjusted one would: the source has adjusted it already."""
    if not close or price <= 0:
        return False
    ratio = price / close
    return abs(math.log(ratio)) < abs(math.log(ratio / factor))


# ── duplicates across sources ───────────────────────────────────────────────
#
# A history merged from several feeds often has one trade twice: once from a
# brokerage feed and once from an older export of the same account. The two
# copies rarely match exactly (a price a cent apart, a settlement date a day
# or three after the trade date), so an exact-match dedupe lets them through
# and the shares count double. When reading, two rows from different
# sources or accounts with the same security, side and quantity, prices
# within a cent or two and dates a few days apart are treated as one trade:
# the earlier is counted and the other is marked as its duplicate. Rows from
# the same source and account are never paired, since a repeated buy there is
# real. Nothing stored is changed.

DUPLICATE_DAYS = 4


def _same_amount(a: float, b: float) -> bool:
    return abs(a - b) <= max(1e-6, 1e-6 * max(abs(a), abs(b)))


def _same_price(a: float, b: float) -> bool:
    return abs(a - b) <= max(0.02, 0.002 * max(a, b))


def find_duplicates(transactions: List[Any], across_labels: bool = False) -> Dict[int, Any]:
    """Map each duplicate trade's id to the trade it duplicates. With
    `across_labels`, trades pair whatever security they're filed under."""
    groups: Dict[Tuple[str, str], List[Any]] = {}
    for tx in transactions:
        groups.setdefault(("*" if across_labels else tx.ticker, tx.side), []).append(tx)
    duplicates: Dict[int, Any] = {}
    paired = set()
    for group in groups.values():
        group.sort(key=lambda t: (t.trade_date, t.id))
        for i, first in enumerate(group):
            if first.id in paired:
                continue
            origin = (first.source or "", first.account or "")
            for second in group[i + 1:]:
                if (second.trade_date - first.trade_date).days > DUPLICATE_DAYS:
                    break
                if second.id in paired or (second.source or "", second.account or "") == origin:
                    continue
                # A dividend has no shares or price; its amount is what matches.
                if first.side == "dividend":
                    same = _same_price(first.amount or 0.0, second.amount or 0.0)
                else:
                    same = _same_amount(first.shares, second.shares) and _same_price(first.price, second.price)
                if same:
                    paired.update({first.id, second.id})
                    duplicates[second.id] = first
                    break
    return duplicates


def find_aliases(transactions: List[Any]) -> Dict[str, str]:
    """Names that are really tickers: {"Twenty One Capital": "XXI"}.

    One feed can label a security by name where another export gives its
    ticker, so the same buys show up under both and neither label holds the
    whole position. A name is taken to be a ticker when at least two of its
    trades repeat that ticker's trades from another source (same side and
    quantity, prices within a cent or two, dates a few days apart), and those
    repeats are at least half of the smaller side's trades.
    """
    named: Dict[str, List[Any]] = {}
    tickers: Dict[str, List[Any]] = {}
    for tx in transactions:
        (named if tx.asset == "other" else tickers).setdefault(tx.ticker, []).append(tx)
    if not named:
        return {}
    # Only a ticker with two trades of the same size is worth comparing.
    sizes: Dict[str, List[Tuple[float, str]]] = {}
    for ticker, theirs in tickers.items():
        for tx in theirs:
            sizes.setdefault(tx.side, []).append((tx.shares, ticker))
    for side in sizes.values():
        side.sort()
    aliases: Dict[str, str] = {}
    for name, own in named.items():
        near: Counter = Counter()
        for tx in own:
            same_side, give = sizes.get(tx.side, []), max(2e-6, 2e-6 * tx.shares)
            first = bisect_left(same_side, (tx.shares - give, ""))
            for shares, ticker in same_side[first:]:
                if shares > tx.shares + give:
                    break
                near[ticker] += 1
        best, best_pairs = None, 0
        for ticker, theirs in tickers.items():
            if near[ticker] < 2:
                continue
            # Only pairs with one trade under each label say they're the same
            # security; a ticker's own repeats across feeds say nothing.
            pairs = sum(
                1 for dup_id, kept in find_duplicates(own + theirs, across_labels=True).items()
                if (kept.ticker == name) != (dup_id in {t.id for t in own})
            )
            if pairs > best_pairs:
                best, best_pairs = ticker, pairs
        if best and best_pairs >= 2 and best_pairs * 2 >= min(len(own), len(tickers[best])):
            aliases[name] = best
    return aliases


def load_adjusted(db: Session, username: str, budget: Optional[_Budget] = None) -> Tuple[list, list, Dict[str, Any]]:
    """Holdings and trades in today's shares, without cross-source duplicates,
    plus what was adjusted and what was left out."""
    holdings, rows = _load(db, username)
    # Plain copies: the stored rows are never changed by what follows.
    stored = [
        SimpleNamespace(
            id=t.id, ticker=t.ticker, asset=t.asset or "stock", side=t.side, trade_date=t.trade_date,
            shares=t.shares, price=t.price, fees=t.fees or 0.0, account=t.account, source=t.source,
            notes=t.notes, amount=t.amount, realized_reported=t.realized_reported, label=t.ticker,
        )
        for t in rows
    ]
    for tx in stored:
        # An option is quoted per share and sold by the hundred: the amount
        # paid says when a contract's price was given that way.
        if tx.asset == "other" and tx.side != "dividend" and tx.amount and tx.shares * tx.price > 0 and (
            97 <= tx.amount / (tx.shares * tx.price) <= 103
        ):
            tx.price *= 100
    aliases = find_aliases(stored)
    for tx in stored:
        if tx.ticker in aliases:
            tx.ticker, tx.asset = aliases[tx.ticker], "stock"
    # Dividends are cash, not shares: kept apart from the trades. The same
    # payment from two feeds is paired like a trade (by its amount).
    by_id = {t.id: t for t in stored}
    duplicates = find_duplicates(stored)
    dividends = [t for t in stored if t.side == "dividend" and t.id not in duplicates]
    transactions = [t for t in stored if t.side != "dividend" and t.id not in duplicates]
    stocks = sorted(
        {t.ticker for t in transactions if (t.asset or "stock") == "stock"}
        | {h.ticker for h in holdings if holding_asset(h.ticker) == "stock"}
    )
    if budget is not None and stocks:
        ensure_splits(db, stocks, budget)
    splits = splits_for(db, stocks)
    settle_splits(db, splits)
    unasked = 0
    if budget is not None and stocks:
        unasked = ensure_dividends(db, stocks, _Budget(DIVIDEND_CALLS_PER_REQUEST))
        unasked = max(unasked, _awaiting_backfill(db, transactions, stocks))

    # Closes near each pre-split trade, to spot trades already adjusted.
    affected = {t.ticker for t in transactions if t.ticker in splits and _split_factor(splits[t.ticker], t.trade_date) != 1.0}
    closes: Dict[str, Tuple[List[date], List[float]]] = {}
    if affected and not stock_data_client._use_mock():
        last_split = max(day for t in affected for day, _ in splits[t])
        for ticker, day, close in (
            db.query(PriceClose.ticker, PriceClose.day, PriceClose.close)
            .filter(PriceClose.ticker.in_(list(affected)), PriceClose.day <= last_split).order_by(PriceClose.day)
        ):
            days, values = closes.setdefault(ticker, ([], []))
            days.append(day)
            values.append(close)

    def close_near(ticker: str, day: date) -> Optional[float]:
        days, values = closes.get(ticker, ([], []))
        i = bisect_right(days, day) - 1
        return values[i] if i >= 0 and (day - days[i]).days <= STALE_AFTER_DAYS else None

    # The other feed's name for a trade's account, where one was left out.
    copies: Dict[int, List[Optional[str]]] = {}
    for dup_id, kept in duplicates.items():
        copies.setdefault(kept.id, []).append(by_id[dup_id].account)

    adjusted_trades = []
    applied: Dict[Tuple[str, date], Dict[str, Any]] = {}
    already = 0
    for tx in transactions:
        factor = _split_factor(splits.get(tx.ticker, []), tx.trade_date) if (tx.asset or "stock") == "stock" else 1.0
        if factor != 1.0 and _already_adjusted(tx.price, factor, close_near(tx.ticker, tx.trade_date)):
            factor, already = 1.0, already + 1
        view = SimpleNamespace(
            id=tx.id, ticker=tx.ticker, asset=tx.asset or "stock", side=tx.side, trade_date=tx.trade_date,
            shares=tx.shares * factor, price=tx.price / factor, fees=tx.fees or 0.0,
            account=tx.account, source=tx.source, notes=tx.notes, amount=tx.amount,
            realized_reported=tx.realized_reported, split_factor=factor,
            original_shares=tx.shares, original_price=tx.price, also_accounts=copies.get(tx.id, []),
        )
        adjusted_trades.append(view)
        if factor != 1.0:
            for execution_date, ratio in splits[tx.ticker]:
                if execution_date > tx.trade_date:
                    entry = applied.setdefault((tx.ticker, execution_date), {
                        "ticker": tx.ticker, "date": execution_date.isoformat(), "ratio": ratio, "trades": 0,
                    })
                    entry["trades"] += 1

    as_of = holdings[0].as_of if holdings else None
    adjusted_holdings = []
    for h in holdings:
        # A snapshot is in its own day's shares; later splits still apply.
        factor = 1.0
        for execution_date, ratio in splits.get(h.ticker, []):
            if as_of and execution_date > as_of:
                factor *= ratio
        adjusted_holdings.append(SimpleNamespace(
            ticker=h.ticker, shares=h.shares * factor, cost_basis=h.cost_basis, as_of=h.as_of,
            accounts=json.dumps([{**part, "shares": part["shares"] * factor} for part in _held_in(h)]),
        ))

    _order_same_day(adjusted_holdings, adjusted_trades)
    adjusted_trades.sort(key=_made_at)

    pair_counts: Dict[Tuple[str, str], int] = {}
    for dup_id, kept in duplicates.items():
        dup = by_id[dup_id]
        key = (_label(dup.source, "No source"), _label(kept.source, "No source"))
        pair_counts[key] = pair_counts.get(key, 0) + 1
    estimated = estimate_dividends(
        adjusted_holdings, adjusted_trades, dividends, splits, dividend_history(db, stocks), utc_today(),
    )
    info = {
        "dividends": sorted(dividends + estimated, key=lambda t: (t.trade_date, t.id or 0)),
        "dividendsUnasked": unasked,
        "applied": sorted(applied.values(), key=lambda a: a["date"], reverse=True),
        "tradesAdjusted": sum(1 for t in adjusted_trades if t.split_factor != 1.0),
        "alreadyAdjusted": already,
        "duplicates": {
            dup_id: {"id": kept.id, "source": kept.source, "account": kept.account, "date": kept.trade_date.isoformat()}
            for dup_id, kept in duplicates.items()
        },
        "aliases": [{"name": name, "ticker": ticker} for name, ticker in sorted(aliases.items())],
        "duplicatePairs": [
            {"duplicateSource": a, "keptSource": b, "count": n}
            for (a, b), n in sorted(pair_counts.items(), key=lambda kv: -kv[1])
        ],
    }
    return adjusted_holdings, adjusted_trades, info


# ── the breakdown ───────────────────────────────────────────────────────────


def _price(value: float) -> float:
    """A price to four decimals, or six figures for one under a dollar."""
    return round(value, 4) if abs(value) >= 1 else float(f"{value:.6g}")


def _ratio(numerator: Optional[float], denominator: Optional[float]) -> Optional[float]:
    if numerator is None or not denominator:
        return None
    return numerator / denominator


def _label(value: Optional[str], fallback: str) -> str:
    return (value or "").strip() or fallback


def _activity_summary(transactions: List[PortfolioTransaction], field: str, fallback: str) -> List[Dict[str, Any]]:
    groups: Dict[str, Dict[str, Any]] = {}
    for tx in transactions:
        name = _label(getattr(tx, field), fallback)
        entry = groups.setdefault(name, {
            "name": name, "trades": 0, "buys": 0, "sells": 0, "bought": 0.0, "sold": 0.0, "fees": 0.0,
            "first": tx.trade_date, "last": tx.trade_date, "securities": set(), "realizedReported": None,
        })
        entry["trades"] += 1
        value = tx.shares * tx.price
        if tx.side == "buy":
            entry["buys"] += 1
            entry["bought"] += value
        else:
            entry["sells"] += 1
            entry["sold"] += value
        entry["fees"] += tx.fees or 0.0
        entry["first"] = min(entry["first"], tx.trade_date)
        entry["last"] = max(entry["last"], tx.trade_date)
        entry["securities"].add(tx.ticker)
        if tx.realized_reported is not None:
            entry["realizedReported"] = (entry["realizedReported"] or 0.0) + tx.realized_reported
    rows = []
    for entry in groups.values():
        rows.append({
            **entry, "securities": len(entry["securities"]), "net": entry["bought"] - entry["sold"],
            "first": entry["first"].isoformat(), "last": entry["last"].isoformat(),
        })
    return sorted(rows, key=lambda r: -r["trades"])


def _day_change(shares: float, price: float, prev_close: float, trades: List[Any]) -> Tuple[float, float]:
    """(change, base) for a position over its latest day: what it's worth at
    the end and brought in from sales, less what it was worth at the start and
    cost in purchases. The base is what the change is a percent of."""
    bought = sum(tx.shares * tx.price for tx in trades if tx.side == "buy")
    sold = sum(tx.shares * tx.price for tx in trades if tx.side == "sell")
    traded = sum(tx.shares if tx.side == "buy" else -tx.shares for tx in trades)
    opening = max(shares - traded, 0.0) * prev_close
    return shares * price + sold - opening - bought, opening + bought


def _days_move(shares: float, price: float, prev_close: float, trades: List[Any], day: date) -> Tuple[float, float]:
    """`_day_change` on `day`, for shares held now: a stock's day is its
    newest close's, and trades made since then had no part in it."""
    later = sum((tx.shares if tx.side == "buy" else -tx.shares) for tx in trades if tx.trade_date > day)
    return _day_change(max(shares - later, 0.0), price, prev_close, [tx for tx in trades if tx.trade_date == day])


# Tax lots: brokers sell the oldest shares first unless told otherwise, so the
# lots are first-in, first-out, beside the average cost the rest of the page
# uses. A lot held more than a year is long-term.
def long_term_from(bought: date) -> date:
    """The first day a lot bought on `bought` is long-term: the day after its
    one-year anniversary (a Feb 29 purchase's anniversary is Feb 28)."""
    try:
        anniversary = bought.replace(year=bought.year + 1)
    except ValueError:
        anniversary = bought.replace(year=bought.year + 1, day=28)
    return anniversary + timedelta(days=1)


def lot_term(bought: Optional[date], on: date) -> str:
    if bought is None:
        return "unknown"
    return "long" if on >= long_term_from(bought) else "short"


def match_lots(holdings: List[Any], transactions: List[Any]) -> Tuple[Dict[str, List[Dict[str, Any]]], List[Dict[str, Any]]]:
    """Each open position's remaining lots, oldest first: shares, the day
    bought (None for a snapshot, which gives no dates) and cost a share. And
    each sell's gain by term: {"year", "short", "long", "unknown"}.

    Shares sold with no lot or no cost on record have no gain, as in
    `build_positions`; a sell made only of those is left out."""
    sales: List[Dict[str, Any]] = []
    as_of = holdings[0].as_of if holdings else None
    lots: Dict[str, List[Dict[str, Any]]] = {}
    for h in holdings:
        lots[h.ticker] = [{
            "shares": h.shares, "date": None,
            "cost": (h.cost_basis / h.shares) if h.cost_basis is not None and h.shares else None,
        }]
    for tx in sorted(transactions, key=_made_at):
        if as_of and tx.trade_date <= as_of:
            continue
        queue = lots.setdefault(tx.ticker, [])
        if tx.side == "buy":
            queue.append({"shares": tx.shares, "date": tx.trade_date, "cost": tx.price + (tx.fees or 0.0) / tx.shares})
            continue
        left = tx.shares
        covered = min(tx.shares, sum(lot["shares"] for lot in queue))
        gains: Dict[str, float] = {}
        while left > EPSILON and queue:
            lot = queue[0]
            take = min(left, lot["shares"])
            if lot["cost"] is not None:
                term = lot_term(lot["date"], tx.trade_date)
                fee = (tx.fees or 0.0) * take / covered
                gains[term] = gains.get(term, 0.0) + take * (tx.price - lot["cost"]) - fee
            lot["shares"] -= take
            left -= take
            if lot["shares"] < DUST_SHARES:
                queue.pop(0)
        if gains:
            sales.append({"year": tx.trade_date.year, "short": 0.0, "long": 0.0, "unknown": 0.0, **gains})
    return {t: q for t, q in lots.items() if q}, sales


def _gains_by_year(sales: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Capital gains a calendar year, newest first, split by holding period."""
    years: Dict[int, Dict[str, Any]] = {}
    for sale in sales:
        row = years.setdefault(sale["year"], {"year": sale["year"], "short": 0.0, "long": 0.0, "unknown": 0.0, "total": 0.0, "sales": 0})
        row["sales"] += 1
        for term in ("short", "long", "unknown"):
            row[term] += sale[term]
            row["total"] += sale[term]
    return [years[y] for y in sorted(years, reverse=True)]


def _tax_summary(lots: Dict[str, List[Dict[str, Any]]], prices: Dict[str, Optional[float]], today: date) -> Dict[str, Any]:
    rows = []
    totals = {"short": 0.0, "long": 0.0, "unknown": 0.0}
    for ticker, queue in lots.items():
        price = prices.get(ticker)
        if price is None:
            continue
        for lot in queue:
            if lot["cost"] is None:
                continue
            gain = lot["shares"] * (price - lot["cost"])
            term = lot_term(lot["date"], today)
            long_on = long_term_from(lot["date"]) if lot["date"] else None
            totals[term] += gain
            rows.append({
                "ticker": ticker, "shares": lot["shares"], "date": lot["date"].isoformat() if lot["date"] else None,
                "cost": lot["cost"], "price": price, "value": lot["shares"] * price, "gain": gain,
                "gainPct": _ratio(price - lot["cost"], lot["cost"]), "term": term,
                "longTermOn": long_on.isoformat() if long_on and term == "short" else None,
            })
    rows.sort(key=lambda r: (r["ticker"], r["date"] or ""))
    return {"lots": rows, **totals}


def _dividend_summary(dividends: List[Any], total_value: float, today: date) -> Dict[str, Any]:
    year_ago = today - timedelta(days=365)
    trailing = sum(d.amount or 0.0 for d in dividends if d.trade_date > year_ago)
    by_ticker: Dict[str, float] = {}
    by_year: Dict[int, float] = {}
    for d in dividends:
        by_ticker[d.ticker] = by_ticker.get(d.ticker, 0.0) + (d.amount or 0.0)
        by_year[d.trade_date.year] = by_year.get(d.trade_date.year, 0.0) + (d.amount or 0.0)
    return {
        "total": sum(by_ticker.values()),
        "trailing12m": trailing,
        "yield": _ratio(trailing, total_value),
        "count": len(dividends),
        "estimatedCount": sum(1 for d in dividends if getattr(d, "estimated", False)),
        "byTicker": sorted(({"ticker": t, "amount": a} for t, a in by_ticker.items()), key=lambda r: -r["amount"]),
        "byYear": {str(y): a for y, a in by_year.items()},
        "recent": [
            {"ticker": d.ticker, "date": d.trade_date.isoformat(), "amount": d.amount, "estimated": getattr(d, "estimated", False)}
            for d in sorted(dividends, key=lambda d: d.trade_date, reverse=True)[:12]
        ],
    }


def _month_key(day: date, ahead: int = 0) -> str:
    index = day.year * 12 + day.month - 1 + ahead
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _income_calendar(dividends: List[Any], transactions: List[Any], shares_now: Dict[str, float], today: date) -> Dict[str, Any]:
    """Dividends received in each of the last twelve months, and the next
    twelve months projected: each payment of the past year again a year on,
    per share, on the shares held now. A year from today lands part-way
    through a month, so the projection runs from this month to the same month
    next year: a payment already received this month is due again in that
    last one."""
    received = {_month_key(today, -i): 0.0 for i in range(11, -1, -1)}
    for d in dividends:
        key = _month_key(d.trade_date)
        if key in received:
            received[key] += d.amount or 0.0
    projected = {_month_key(today, i): 0.0 for i in range(0, 13)}
    trades: Dict[str, List[Any]] = {}
    for t in transactions:
        trades.setdefault(t.ticker, []).append(t)
    year_ago = today - timedelta(days=365)
    for d in dividends:
        held = shares_now.get(d.ticker, 0.0)
        if d.trade_date <= year_ago or held <= EPSILON or not d.amount:
            continue
        key = _month_key(d.trade_date, 12)
        if key not in projected:
            continue
        per_share = getattr(d, "per_share", None)
        if per_share is None:
            # Recorded payments don't say: shares on the payment's day are
            # today's, less what's been bought since.
            then = held - sum(
                (t.shares if t.side == "buy" else -t.shares)
                for t in trades.get(d.ticker, []) if t.trade_date > d.trade_date
            )
            if then <= EPSILON:
                continue
            per_share = d.amount / then
        projected[key] += per_share * held
    return {
        "received": [{"month": k, "amount": round(v, 2)} for k, v in received.items()],
        "projected": [{"month": k, "amount": round(v, 2)} for k, v in projected.items()],
        "projectedTotal": round(sum(projected.values()), 2),
    }


SPARK_DAYS = 30


def _stored_closes(db: Session, symbols: Dict[str, str]) -> Dict[str, List[Tuple[date, float]]]:
    """Each ticker's stored closes over the last month, oldest first; no
    provider calls."""
    if not symbols:
        return {}
    since = utc_today() - timedelta(days=SPARK_DAYS)
    by_symbol: Dict[str, List[Tuple[date, float]]] = {}
    for symbol, day, close in (
        db.query(PriceClose.ticker, PriceClose.day, PriceClose.close)
        .filter(PriceClose.ticker.in_(list(set(symbols.values()))), PriceClose.day >= since)
        .order_by(PriceClose.ticker, PriceClose.day)
    ):
        by_symbol.setdefault(symbol, []).append((day, close))
    return {ticker: by_symbol.get(symbol, []) for ticker, symbol in symbols.items()}


def _sparklines(db: Session, symbols: Dict[str, str]) -> Dict[str, List[float]]:
    """Each position's closes over the last month, from what's stored: the
    tables' small lines cost no provider calls."""
    return {t: [_price(c) for _, c in rows] for t, rows in _stored_closes(db, symbols).items()}


@_again_after_a_split
def breakdown(db: Session, username: str) -> Dict[str, Any]:
    holdings, transactions, split_info = load_adjusted(db, username, _Budget(SPLIT_CALLS_PER_REQUEST))
    positions, meta = build_positions(holdings, transactions)
    open_positions = {t: p for t, p in positions.items() if p["shares"] > EPSILON}
    prices = quotes(db, open_positions)
    sparks = _sparklines(db, {t: s for t, p in open_positions.items() if (s := market_symbol(t, p["asset"]))})
    day_start = central_today()

    kinds = account_kinds(db, username)
    by_kind, crossed = split_by_kind(holdings, transactions, {a["name"]: a["retirement"] for a in kinds})

    def in_accounts(ticker: str, price: Optional[float], start: Optional[float], since: date) -> List[Dict[str, Any]]:
        """The position in retirement accounts and in the rest, each a row of its own."""
        parts = []
        for retirement, side in by_kind.get(ticker, {}).items():
            if side["shares"] <= EPSILON:
                continue
            value = side["shares"] * price if price is not None else None
            change = base = None
            if value is not None and start:
                change, base = _days_move(side["shares"], price, start, side["trades"], since)
            gain = value - side["cost"] if value is not None and side["cost"] is not None else None
            parts.append({
                "retirement": retirement, "shares": side["shares"], "marketValue": value,
                "dayChange": change, "dayChangePct": _ratio(change, base),
                "costBasis": side["cost"], "avgCost": _ratio(side["cost"], side["shares"]),
                "gain": gain, "gainPct": _ratio(gain, side["cost"]), "weight": None,
            })
        return parts

    trades_of: Dict[str, List[Any]] = {}
    for t in transactions:
        trades_of.setdefault(t.ticker, []).append(t)

    rows: List[Dict[str, Any]] = []
    day_bases: Dict[str, float] = {}
    stock_days: List[date] = []
    for ticker, position in open_positions.items():
        quote = prices[ticker]
        value = position["shares"] * quote["price"] if quote["price"] is not None else None
        since = _trading_day(market_symbol(ticker, position["asset"]), quote["day"] or day_start, day_start)
        day_change = day_change_pct = None
        if value is not None and quote["dayStart"]:
            day_change, base = _days_move(
                position["shares"], quote["price"], quote["dayStart"], trades_of.get(ticker, []), since,
            )
            day_change_pct = _ratio(day_change, base)
            day_bases[ticker] = base
            if position["asset"] != "crypto":
                stock_days.append(since)
        cost = position["cost"]
        gain = value - cost if value is not None and cost is not None else None
        rows.append({
            "ticker": ticker,
            "asset": position["asset"],
            "name": quote["name"],
            "sector": quote["sector"] if quote["sector"] not in (None, "", "-") else None,
            "shares": position["shares"],
            "price": quote["price"],
            "priceStatus": quote["status"],
            "priceAsOf": quote["asOf"],
            "marketValue": value,
            "dayStartPrice": quote["dayStart"],
            "dayChange": day_change,
            "dayChangePct": day_change_pct,
            "costBasis": cost,
            "avgCost": _ratio(cost, position["shares"]),
            "gain": gain,
            "gainPct": _ratio(gain, cost),
            "realizedGain": position["realized"] if position["realizedCounted"] else None,
            "firstTrade": position["first"].isoformat() if position["first"] else None,
            "trades": position["trades"],
            "weight": None,
            "spark": sparks.get(ticker, []),
            "byKind": in_accounts(ticker, quote["price"], quote["dayStart"], since),
        })

    total_value = sum(r["marketValue"] for r in rows if r["marketValue"] is not None)
    for row in rows:
        row["weight"] = _ratio(row["marketValue"], total_value)
        for part in row["byKind"]:
            part["weight"] = _ratio(part["marketValue"], total_value)
    rows.sort(key=lambda r: (r["marketValue"] is None, -(r["marketValue"] or 0), r["ticker"]))

    shut = {t: p for t, p in positions.items() if p["shares"] <= EPSILON and p["trades"]}
    names = closed_names(db, shut, all(q["status"] != "pending" for q in prices.values()))
    closed = sorted((
        {
            "ticker": ticker, "name": names[ticker], "asset": p["asset"], "trades": p["trades"],
            "bought": p["bought"], "sold": p["sold"],
            "realizedGain": p["realized"] if p["realizedCounted"] else None,
            "first": p["first"].isoformat() if p["first"] else None,
            "last": p["last"].isoformat() if p["last"] else None,
        }
        for ticker, p in shut.items()
    ), key=lambda r: r["last"] or "", reverse=True)

    # Gain only over positions that have both a price and a known basis, so a
    # missing price never reads as a loss.
    comparable = [r for r in rows if r["gain"] is not None]
    cost_total = sum(r["costBasis"] for r in comparable)
    gain_total = sum(r["gain"] for r in comparable)
    realized_total = sum(meta["realized_by_tx"].values())

    sectors: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        if row["marketValue"] is None:
            continue
        entry = sectors.setdefault(row["sector"] or UNCLASSIFIED, {"marketValue": 0.0, "count": 0})
        entry["marketValue"] += row["marketValue"]
        entry["count"] += 1
    sector_rows = sorted(
        ({"sector": name, **entry, "weight": _ratio(entry["marketValue"], total_value)} for name, entry in sectors.items()),
        key=lambda s: -s["marketValue"],
    )

    reported = [t for t in transactions if t.realized_reported is not None]
    today = utc_today()
    dividends = _dividend_summary(split_info["dividends"], total_value, today)
    dividends.update(_income_calendar(
        split_info["dividends"], transactions, {t: p["shares"] for t, p in open_positions.items()}, today,
    ))
    years = [
        {"year": year, **stats, "net": stats["bought"] - stats["sold"], "dividends": dividends["byYear"].get(str(year), 0.0)}
        for year, stats in sorted(meta["by_year"].items(), reverse=True)
    ]
    dividend_by_ticker = {d["ticker"]: d["amount"] for d in dividends["byTicker"]}
    for row in rows:
        row["dividends"] = dividend_by_ticker.get(row["ticker"])
    open_lots, sales = match_lots(holdings, transactions)
    taxes = _tax_summary(open_lots, {r["ticker"]: r["price"] for r in rows}, today)
    taxes["byYear"] = _gains_by_year(sales)
    day_rows = [r for r in rows if r["dayChange"] is not None]
    day_total = sum(r["dayChange"] for r in day_rows)
    day_base = sum(day_bases.get(r["ticker"], 0.0) for r in day_rows)
    realized_by_ticker = sorted(
        ({"ticker": t, "realizedGain": p["realized"], "sold": p["sold"]} for t, p in positions.items() if p["realizedCounted"]),
        key=lambda r: -abs(r["realizedGain"] or 0),
    )

    as_of = meta["as_of"]
    return {
        "totals": {
            "marketValue": total_value,
            "costBasis": cost_total,
            "gain": gain_total if comparable else None,
            "gainPct": _ratio(gain_total, cost_total) if comparable else None,
            # None, not $0, until a counted sell has realized something.
            "realizedGain": realized_total if meta["realized_by_tx"] else None,
            "positions": len(rows),
            "pricedPositions": sum(1 for r in rows if r["marketValue"] is not None),
            "pendingPrices": sum(1 for r in rows if r["priceStatus"] == "pending"),
            "estimatedPositions": sum(1 for r in rows if r["priceStatus"] == "trade"),
            "closedPositions": len(closed),
            "invested": sum(t.shares * t.price for t in transactions if t.side == "buy"),
            "withdrawn": sum(t.shares * t.price for t in transactions if t.side == "sell"),
            "fees": sum(t.fees or 0.0 for t in transactions),
            "dayChange": day_total if day_rows else None,
            "dayChangePct": _ratio(day_total, day_base) if day_rows else None,
            "dayStart": day_start.isoformat(),
            # The trading day the stocks' change covers: before dayStart until
            # today's closes are in, and through a weekend or holiday.
            "stockDay": max(stock_days).isoformat() if stock_days else None,
            # Whether something that trades every day (bitcoin) moved today too.
            "cryptoToday": any(r["asset"] == "crypto" and r["dayChange"] is not None for r in rows),
        },
        "dividends": dividends,
        "taxes": taxes,
        "retryAfter": retry_after_seconds(),
        "positions": rows,
        "closedPositions": closed,
        "sectors": sector_rows,
        "holdings": {"count": len(holdings), "asOf": as_of.isoformat() if as_of else None},
        "transactionCount": len(transactions),
        # Changes whenever the trades do; the page reloads the chart on it.
        "transactionVersion": f"{len(transactions)}:{max((t.id for t in transactions), default=0)}",
        "firstTrade": transactions[0].trade_date.isoformat() if transactions else None,
        "lastTrade": transactions[-1].trade_date.isoformat() if transactions else None,
        "transactionsIgnored": meta["ignored"],
        "oversold": meta["oversold"],
        "accounts": _activity_summary(transactions, "account", NO_ACCOUNT),
        "accountKinds": kinds,
        # Sold from one kind of account but only ever bought in the other.
        "crossedKinds": [t for t in crossed if t in open_positions],
        "sources": _activity_summary(transactions, "source", "No source"),
        "years": years,
        "realizedByTicker": realized_by_ticker,
        "reportedRealized": {
            "count": len(reported),
            "reported": sum(t.realized_reported for t in reported) if reported else None,
            # The page's own figure for the same sells, to set beside it.
            "computed": sum(meta["realized_by_tx"].get(t.id, 0.0) for t in reported) if reported else None,
        },
        "splits": {k: v for k, v in split_info.items() if k not in ("duplicates", "duplicatePairs", "aliases", "dividends", "dividendsUnasked")},
        # Stocks whose public dividend history hasn't been fetched yet.
        "pendingDividends": split_info["dividendsUnasked"],
        "aliases": split_info["aliases"],
        "duplicates": {"count": len(split_info["duplicates"]), "pairs": split_info["duplicatePairs"]},
        "facets": {
            "accounts": sorted({_label(t.account, "No account") for t in transactions}),
            "sources": sorted({_label(t.source, "No source") for t in transactions}),
            "years": sorted({t.trade_date.year for t in transactions}, reverse=True),
            "assets": sorted({t.asset or "stock" for t in transactions}),
        },
        "sampleData": stock_data_client._use_mock(),
    }


# ── the trade list ──────────────────────────────────────────────────────────

TRADE_PAGE_MAX = 200


def _tickers_named(db: Session, username: str, text: str) -> List[str]:
    """The member's tickers whose everyday name contains `text`, from names
    already on file: searching never asks a provider."""
    mine = db.query(PortfolioTransaction.ticker, PortfolioTransaction.asset).filter(
        PortfolioTransaction.username == username).distinct().all()
    tickers = [t for t, _ in mine]
    names: Dict[str, Optional[str]] = {}
    for table in (SecurityName, StockSummary):
        names.update({t: n for t, n in db.query(table.ticker, table.name).filter(table.ticker.in_(tickers)) if n})
    needle = text.casefold()
    return [
        t for t, asset in mine
        if needle in ((CRYPTO_NAMES.get(t) if asset == "crypto" else common_name(t, names.get(t))) or "").casefold()
    ]


def list_transactions(
    db: Session, username: str, *, offset: int = 0, limit: int = 50, q: str = "", side: str = "",
    account: str = "", source: str = "", year: Optional[int] = None, asset: str = "",
) -> Dict[str, Any]:
    """One page of trades, newest first, filtered. Each row carries the
    page's realized gain for a sell beside the one the source reported."""
    holdings, transactions, info = load_adjusted(db, username)
    _, meta = build_positions(holdings, transactions)
    as_of = meta["as_of"]
    adjusted = {t.id: t for t in transactions}
    duplicates = info["duplicates"]

    query = db.query(PortfolioTransaction).filter(PortfolioTransaction.username == username)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(
            PortfolioTransaction.ticker.ilike(like), PortfolioTransaction.notes.ilike(like),
            PortfolioTransaction.ticker.in_(_tickers_named(db, username, q.strip())),
        ))
    if side in ("buy", "sell", "dividend"):
        query = query.filter(PortfolioTransaction.side == side)
    for field, value, fallback in (("account", account, "No account"), ("source", source, "No source")):
        if value:
            column = getattr(PortfolioTransaction, field)
            query = query.filter(or_(column.is_(None), column == "") if value == fallback else column == value)
    if asset:
        query = query.filter(PortfolioTransaction.asset == asset)
    if year:
        query = query.filter(PortfolioTransaction.trade_date >= date(year, 1, 1), PortfolioTransaction.trade_date <= date(year, 12, 31))

    total = query.count()
    page = (
        query.order_by(PortfolioTransaction.trade_date.desc(), PortfolioTransaction.id.desc())
        .offset(offset).limit(min(limit, TRADE_PAGE_MAX)).all()
    )
    return {
        "total": total,
        "offset": offset,
        "rows": [
            {
                "id": tx.id, "ticker": tx.ticker, "asset": tx.asset or "stock", "side": tx.side,
                "shares": tx.shares, "price": tx.price, "fees": tx.fees or 0.0,
                "amount": tx.amount if tx.amount is not None else tx.shares * tx.price,
                "tradeDate": tx.trade_date.isoformat(), "account": tx.account, "source": tx.source,
                "notes": tx.notes, "realizedReported": tx.realized_reported,
                "realized": meta["realized_by_tx"].get(tx.id),
                "counted": tx.id not in duplicates and not (as_of and tx.trade_date <= as_of),
                # The trade this one repeats from another source, if it does.
                "duplicateOf": duplicates.get(tx.id),
                # The ticker a named security was matched to, if it was.
                "aliasOf": adjusted[tx.id].ticker if tx.id in adjusted and adjusted[tx.id].ticker != tx.ticker else None,
                # In today's shares, when a later split changed them.
                "splitFactor": adjusted[tx.id].split_factor if tx.id in adjusted else 1.0,
                "adjustedShares": adjusted[tx.id].shares if tx.id in adjusted else tx.shares,
                "adjustedPrice": adjusted[tx.id].price if tx.id in adjusted else tx.price,
            }
            for tx in page
        ],
    }


# ── one holding ─────────────────────────────────────────────────────────────

# What the detail view shows from the stock pages' cached summary.
COMPANY_FACTS = (
    "market_cap", "pe_ratio", "beta", "profit_margin", "revenue_growth", "next_earnings_date",
)


def _company_facts(db: Session, ticker: str) -> Optional[Dict[str, Any]]:
    """The research page's summary of a stock, if it has one: only what's
    cached (or mock data), never a provider call, since a full summary costs
    a burst of calls the plan can't spare. Opening the research page fills it."""
    if stock_data_client._use_mock():
        data = stock_data_client.mock.get_stock_data(ticker)
        if not data:
            return None
    else:
        row = db.query(StockSummary).filter(StockSummary.ticker == ticker).first()
        if not row:
            return None
        data = stock_data_client._format_response(ticker, row, [])
    summary = data.get("summary") or {}
    return {
        "name": data.get("name"), "description": data.get("description"),
        "sector": data.get("sector"), "industry": data.get("industry"),
        "website": data.get("website"), "headquarters": data.get("headquarters"),
        "employees": data.get("employees"),
        **{key: summary.get(key) for key in COMPANY_FACTS},
    }


@_again_after_a_split
def holding_detail(db: Session, username: str, ticker: str) -> Dict[str, Any]:
    """One security the caller holds or has held: its daily closes back past
    the first trade, the trades on it, the position, and what the stock
    pages know about the company."""
    holdings, transactions, info = load_adjusted(db, username, _Budget(SPLIT_CALLS_PER_REQUEST))
    positions, meta = build_positions(holdings, transactions)
    # A security with no market symbol keeps the label it was filed under
    # ("IBIT call $100"), so it's matched as given before uppercasing.
    ticker = ticker.strip()
    if ticker not in positions:
        ticker = ticker.upper()
    position = positions.get(ticker)
    if position is None:
        raise HTTPException(status_code=404, detail="Not in your portfolio.")

    today = utc_today()
    symbol = market_symbol(ticker, position["asset"])
    # A week past a year, so "1 year" has a close on or before its start.
    start = min(position["first"] or today, today - timedelta(days=372))
    status, backfilling = "ready", []
    if symbol:
        status = ensure_closes(db, {symbol: (start, today)}, _Budget(CALLS_PER_REQUEST)).get(symbol, "ready")
        if status == "ready":
            backfilling = backfill_closes(db, {symbol: (start, today)}, 1)
    closes = [
        {"date": day.isoformat(), "close": _price(close)}
        for day, close in (
            db.query(PriceClose.day, PriceClose.close)
            .filter(PriceClose.ticker == symbol, PriceClose.day >= start)
            .order_by(PriceClose.day)
        )
    ] if symbol else []

    is_open = position["shares"] > EPSILON
    quote = quotes(db, {ticker: position})[ticker] if is_open else None
    price = quote["price"] if quote else (closes[-1]["close"] if closes else None)
    value = position["shares"] * price if is_open and price is not None else None
    cost = position["cost"] if is_open else None
    gain = value - cost if value is not None and cost is not None else None
    def since(days: Optional[int]) -> Optional[float]:
        """The price change since `days` ago (None: since Jan 1)."""
        if not closes:
            return None
        cutoff = (date(today.year, 1, 1) if days is None else today - timedelta(days=days)).isoformat()
        before = [c for c in closes if c["date"] <= cutoff]
        return _ratio(closes[-1]["close"] - before[-1]["close"], before[-1]["close"]) if before else None

    year = [c["close"] for c in closes if c["date"] >= (today - timedelta(days=365)).isoformat()]
    trades = sorted((t for t in transactions if t.ticker == ticker), key=_made_at)
    facts = _company_facts(db, ticker) if position["asset"] == "stock" else None
    if is_open:
        name = quote["name"]
    else:
        name = closed_names(db, {ticker: position}, False)[ticker]
    if not name and facts:
        name = common_name(ticker, facts["name"])
    return {
        "ticker": ticker,
        "asset": position["asset"],
        "name": name,
        "open": is_open,
        "price": price,
        "priceStatus": quote["status"] if quote else ("closed" if closes else "unavailable"),
        "priceAsOf": quote["asOf"] if quote else (closes[-1]["date"] if closes else None),
        "position": {
            "shares": position["shares"] if is_open else 0.0,
            "marketValue": value,
            "costBasis": cost,
            "avgCost": _ratio(cost, position["shares"]) if is_open else None,
            "gain": gain,
            "gainPct": _ratio(gain, cost),
            "realizedGain": position["realized"] if position["realizedCounted"] else None,
            "bought": position["bought"],
            "sold": position["sold"],
            "trades": position["trades"],
            "firstTrade": position["first"].isoformat() if position["first"] else None,
            "lastTrade": position["last"].isoformat() if position["last"] else None,
        },
        "performance": {
            "1M": since(31), "YTD": since(None), "1Y": since(365),
            "high52w": max(year) if year else None, "low52w": min(year) if year else None,
        },
        "closes": closes,
        "trades": [
            {
                "id": t.id, "date": t.trade_date.isoformat(), "side": t.side, "shares": t.shares,
                "price": t.price, "fees": t.fees or 0.0, "account": t.account, "source": t.source,
                "realized": meta["realized_by_tx"].get(t.id),
            }
            for t in trades
        ],
        "company": facts,
        "dividends": [
            {"date": d.trade_date.isoformat(), "amount": d.amount, "estimated": getattr(d, "estimated", False)}
            for d in reversed(info["dividends"]) if d.ticker == ticker
        ],
        "lots": _tax_summary(
            {ticker: match_lots(holdings, transactions)[0].get(ticker, [])}, {ticker: price}, today,
        )["lots"] if is_open else [],
        "pending": status == "pending" or bool(backfilling),
        "retryAfter": retry_after_seconds() if status == "pending" else (min(backfill_retry_after() or 2, 120) if backfilling else None),
        "sampleData": stock_data_client._use_mock(),
    }


# ── older history ───────────────────────────────────────────────────────────
#
# The main provider's plan reaches back about two years; a trade history can
# reach back ten. For the chart, each symbol's days before its earliest
# stored close are asked of Tiingo once (one call, from the first day wanted
# through today so every later split is in it) and stored with the rest.
# Only the days before the main provider's own closes are kept, so the two
# sources never overlap. Tiingo's free tier allows a limited number of calls
# an hour: a few per request, and a pause when it says the allowance is spent.

BACKFILL_CALLS_PER_REQUEST = 3
BACKFILL_COOLDOWN = timedelta(minutes=10)
# A symbol Tiingo had nothing for is asked again after this long.
BACKFILL_RETRY = timedelta(hours=24)
_backfill_paused_until: Optional[datetime] = None
_actions_retry: Dict[str, datetime] = {}


def backfill_configured() -> bool:
    return not stock_data_client._use_mock() and tiingo_client.is_configured()


def _fetch_old_history(symbol: str, start: date) -> Tuple[list, list, list]:
    """(closes, splits, dividends) from `start` on."""
    if symbol.startswith("X:"):
        return tiingo_client.get_crypto_closes(symbol[2:], start), [], []
    return tiingo_client.get_daily_history(symbol, start)


def _keep_old_actions(db: Session, ticker: str, splits: list, dividends: list) -> bool:
    """Store splits and dividends not on record yet: the main provider's plan
    only goes back two years. True if a split was new."""
    def new(model: Any, column: Any, rows: list) -> list:
        have = [day for (day,) in db.query(column).filter(model.ticker == ticker)]
        return [row for row in rows if not any(abs((row[0] - day).days) <= SAME_ACTION_DAYS for day in have)]

    with _ticker_lock("splits", ticker):
        fresh = new(StockSplit, StockSplit.execution_date, splits)
        for day, split_from, split_to in fresh:
            db.add(StockSplit(ticker=ticker, execution_date=day, split_from=split_from, split_to=split_to))
        db.commit()
    with _ticker_lock("dividends", ticker):
        for ex, pay, amount in new(StockDividend, StockDividend.ex_date, dividends):
            db.add(StockDividend(ticker=ticker, ex_date=ex, pay_date=pay, cash_amount=amount))
        db.commit()
    known = {(t, day) for t, day, _, _ in KNOWN_SPLITS}
    return any((ticker, day) not in known for day, _, _ in fresh)


def _backfill_missing_extras(db: Session) -> None:
    """One symbol a minute, in the background, until every old backfill has
    its splits and dividends."""
    if not backfill_configured() or _paused(_backfill_paused_until):
        return
    for symbol, start in db.query(PriceBackfill.symbol, PriceBackfill.requested_from).filter(
        PriceBackfill.found.is_(True), PriceBackfill.actions.is_(False)
    ):
        if not symbol.startswith("X:") and not _paused(_actions_retry.get(symbol)):
            try:
                backfill_closes(db, {symbol: (start, utc_today())}, 1, extras=True)
            except _SplitFound:
                pass  # stored; the next page load reads it
            return


def _awaiting_backfill(db: Session, transactions: List[Any], stocks: List[str]) -> int:
    """How many stocks were first traded before the stored closes reach, with
    the long-history source, and so their old dividends, not asked yet."""
    if not backfill_configured() or not stocks:
        return 0
    asked = {symbol for (symbol,) in db.query(PriceBackfill.symbol).filter(PriceBackfill.symbol.in_(stocks))}
    first: Dict[str, date] = {}
    for tx in transactions:
        if tx.ticker not in asked and tx.asset == "stock":
            first[tx.ticker] = min(first.get(tx.ticker, tx.trade_date), tx.trade_date)
    if not first:
        return 0
    reach = dict(
        db.query(PriceClose.ticker, func.min(PriceClose.day))
        .filter(PriceClose.ticker.in_(list(first))).group_by(PriceClose.ticker).all()
    )
    return sum(1 for t, day in first.items() if t not in reach or (reach[t] - day).days > STALE_AFTER_DAYS)


def backfill_retry_after() -> Optional[int]:
    if _backfill_paused_until and _backfill_paused_until > _now():
        return int((_backfill_paused_until - _now()).total_seconds()) + 1
    return None


def backfill_closes(db: Session, wants: Dict[str, Tuple[date, date]], calls: int, extras: bool = False) -> List[str]:
    """Fill each symbol's days before its earliest stored close. Returns the
    symbols still waiting for a call. With `extras`, ask again for one filled
    before old splits and dividends were kept from the same answer."""
    global _backfill_paused_until
    if not wants or not backfill_configured():
        return []
    pending: List[str] = []
    new_split = False
    with _lock:
        earliest = dict(
            db.query(PriceClose.ticker, func.min(PriceClose.day))
            .filter(PriceClose.ticker.in_(list(wants))).group_by(PriceClose.ticker).all()
        )
        checks = {c.symbol: c for c in db.query(PriceBackfill).filter(PriceBackfill.symbol.in_(list(wants)))}
        for symbol, (start, _end) in wants.items():
            first = earliest.get(symbol)
            check = checks.get(symbol)
            again = extras and check is not None and not check.actions and not _paused(_actions_retry.get(symbol))
            if first is not None and (first - start).days <= STALE_AFTER_DAYS and not again:
                continue  # the main provider already covers it
            if check and not again and check.requested_from <= start + timedelta(days=STALE_AFTER_DAYS) and (
                check.found or _naive_now() - check.checked_at < BACKFILL_RETRY
            ):
                continue
            if (_backfill_paused_until and _backfill_paused_until > _now()) or calls <= 0:
                pending.append(symbol)
                continue
            calls -= 1
            try:
                rows, old_splits, old_dividends = _fetch_old_history(symbol, start)
            except TiingoRateLimited:
                _backfill_paused_until = _now() + BACKFILL_COOLDOWN
                logger.warning("Tiingo allowance spent; pausing portfolio backfill")
                pending.append(symbol)
                continue
            except Exception as exc:  # noqa: BLE001 - the chart keeps its estimates
                logger.warning("[%s] older closes unavailable: %s", symbol, type(exc).__name__)
                rows, old_splits, old_dividends = [], [], []
                if again:
                    # What's stored is fine; only the extras are missing.
                    _actions_retry[symbol] = _now() + timedelta(hours=1)
                    continue
            _store(db, symbol, [r for r in rows if first is None or r[0] < first])
            new_split = _keep_old_actions(db, symbol, old_splits, old_dividends) or new_split
            if check is None:
                check = PriceBackfill(symbol=symbol, requested_from=start, checked_at=_naive_now(), found=bool(rows))
                db.add(check)
            else:
                check.requested_from, check.checked_at = min(check.requested_from, start), _naive_now()
                check.found = again or bool(rows)
            check.actions = again or bool(rows)
            db.commit()
    if new_split:
        raise _SplitFound()
    return pending


# ── value over time ─────────────────────────────────────────────────────────
#
# The value on a day is the shares held that day times that day's price. A
# day's price is the symbol's close if there is one within a few days, else
# the position's own most recent trade price (an estimate, flagged per point).
# Shares come from the same two sources as the breakdown: with a holdings
# snapshot, the window starts from the snapshot less the trades between the
# window's start and it, then replays forward; with no snapshot, it starts at
# the first trade. "Invested" is the cost basis of what's held that day.

HISTORY_MAX_POINTS = 4_000
# A point is an estimate when more than this share of its value came from
# trade prices rather than closes.
ESTIMATE_SHARE = 0.02


# The benchmark the chart compares against: the S&P 500, through its ETF.
BENCHMARK = "SPY"


@_again_after_a_split
def value_history(db: Session, username: str) -> Dict[str, Any]:
    holdings, transactions, info = load_adjusted(db, username)
    today = utc_today()
    as_of = holdings[0].as_of if holdings else None
    first_trade = transactions[0].trade_date if transactions else None
    if as_of:
        start = min(first_trade or as_of, as_of - timedelta(days=365))
    else:
        start = first_trade or today
    start = max(start, today - timedelta(days=HISTORY_MAX_POINTS * 7 // 5))

    base = {
        "points": [], "start": start.isoformat(), "asOf": as_of.isoformat() if as_of else None,
        "pending": [], "missing": [], "complete": True, "retryAfter": None,
        "sampleData": stock_data_client._use_mock(),
    }
    if not holdings and not transactions:
        return base

    assets = {h.ticker: holding_asset(h.ticker) for h in holdings}
    held: Dict[str, List[date]] = {}
    for tx in transactions:
        assets[tx.ticker] = tx.asset or "stock"
        held.setdefault(tx.ticker, []).append(tx.trade_date)
    # Each symbol's closes are wanted from its first trade (or the window's
    # start) to its last, or today if it's still held.
    positions, _ = build_positions(holdings, transactions)
    wants: Dict[str, Tuple[date, date]] = {}
    for ticker, asset in assets.items():
        symbol = market_symbol(ticker, asset)
        if not symbol:
            continue
        dates = held.get(ticker, [])
        begin = max(start, min(dates)) if dates and ticker not in {h.ticker for h in holdings} else start
        end = today if positions.get(ticker, {}).get("shares", 0) > EPSILON else (max(dates) if dates else today)
        wants[symbol] = (begin, end)
    # Recently held symbols first, so the recent end of the chart fills first;
    # the benchmark last, so it never holds up the portfolio's own prices.
    wants = dict(sorted(wants.items(), key=lambda kv: kv[1][1], reverse=True))
    # Over the whole chart, even where it's also a holding bought later or since sold.
    wants.pop(BENCHMARK, None)
    wants[BENCHMARK] = (start, today)
    status = ensure_closes(db, wants, _Budget(CALLS_PER_REQUEST))
    pending = [s for s, state in status.items() if state == "pending"]
    # Older days only once the main provider has said what it has.
    backfilling = backfill_closes(
        db, {s: w for s, w in wants.items() if status.get(s) == "ready"}, BACKFILL_CALLS_PER_REQUEST,
    )

    closes: Dict[str, List[Tuple[date, float]]] = {}
    for symbol, day, close in (
        db.query(PriceClose.ticker, PriceClose.day, PriceClose.close)
        .filter(or_(*(
            and_(
                PriceClose.ticker == s, PriceClose.day >= begin - timedelta(days=STALE_AFTER_DAYS + 2),
                PriceClose.day <= end,
            ) for s, (begin, end) in wants.items()
        )))
        .order_by(PriceClose.ticker, PriceClose.day)
    ):
        closes.setdefault(symbol, []).append((day, close))
    for symbol, price in live_prices(s for s, (_, end) in wants.items() if end >= today).items():
        if closes.get(symbol) and closes[symbol][-1][0] < today:
            closes[symbol].append((today, price))
    base["missing"] = sorted(t for t, a in assets.items() if (s := market_symbol(t, a)) and s not in pending and not closes.get(s))
    benchmark = closes.get(BENCHMARK, [])
    if BENCHMARK not in {market_symbol(t, a) for t, a in assets.items()}:
        closes.pop(BENCHMARK, None)
    pending = [s for s in pending if s != BENCHMARK]
    dividends = [d for d in info["dividends"] if d.trade_date >= start]
    d_index = b_index = 0
    bench_close: Optional[float] = None

    # Replay state: shares, cost (None = unknown) and last trade price.
    shares: Dict[str, float] = {}
    cost: Dict[str, Optional[float]] = {}
    last_trade: Dict[str, float] = {}
    last_traded: Dict[str, date] = {}
    if as_of:
        for h in holdings:
            shares[h.ticker] = h.shares
            last_trade[h.ticker] = (h.cost_basis / h.shares) if h.cost_basis and h.shares else 0.0
        for tx in transactions:
            if start < tx.trade_date <= as_of:
                shares[tx.ticker] = shares.get(tx.ticker, 0.0) - (tx.shares if tx.side == "buy" else -tx.shares)
        for ticker in shares:
            cost[ticker] = None
    trades = [tx for tx in transactions if tx.trade_date > start or (not as_of and tx.trade_date >= start)]
    snapshot_cost = {h.ticker: h.cost_basis for h in holdings}
    snapshot_shares = {h.ticker: h.shares for h in holdings}

    symbol_of = {t: market_symbol(t, a) for t, a in assets.items()}
    cursor = {symbol: 0 for symbol in closes}
    current: Dict[str, Tuple[date, float]] = {}
    # Each holding's share of the gain over the standard ranges: its value
    # and the money put into it, marked where each range starts.
    # The same day counts as the page's range buttons, so a range's
    # contributions add up to the gain the chart shows for it.
    range_starts = {
        "1M": today - timedelta(days=31), "3M": today - timedelta(days=92),
        "YTD": date(today.year, 1, 1), "1Y": today - timedelta(days=366),
    }
    tick_flow: Dict[str, float] = {}
    tick_value: Dict[str, float] = {}
    marks: Dict[str, Tuple[Dict[str, float], Dict[str, float]]] = {}
    points = []

    def apply_trade(tx: Any) -> float:
        """Put one trade through, as `build_positions` does. Returns the money
        it moved in (bought) or out (sold)."""
        fees = tx.fees or 0.0
        held_now = shares.get(tx.ticker, 0.0)
        basis = cost.get(tx.ticker, 0.0)
        if tx.side == "buy":
            moved = tx.shares * tx.price + fees
            shares[tx.ticker] = held_now + tx.shares
            cost[tx.ticker] = None if basis is None else basis + moved
        else:
            # A sell takes only the shares on record, and only their money:
            # an oversold one can't leave a negative count that the next buys
            # then fill back in, or read as a gain out of nothing.
            sold = min(tx.shares, max(held_now, 0.0))
            moved = -(sold * tx.price - fees) if sold > EPSILON else 0.0
            if basis is not None and held_now > EPSILON:
                cost[tx.ticker] = basis - basis / held_now * sold
            shares[tx.ticker] = held_now - sold
            if shares[tx.ticker] < DUST_SHARES:
                shares[tx.ticker] = 0.0
                if cost.get(tx.ticker) is not None:
                    cost[tx.ticker] = 0.0
        last_trade[tx.ticker], last_traded[tx.ticker] = tx.price, tx.trade_date
        return moved

    if not as_of:
        # Trades from before the longest chart: what they left is held at its start.
        for tx in transactions:
            if tx.trade_date < start:
                apply_trade(tx)
    held_before = any(shares.values())

    def apply_snapshot() -> bool:
        # The snapshot's day is where its shares and cost basis are known:
        # after that day's trades, which it already includes. Anything not in
        # it is held at nothing from here, as in the breakdown, so a later buy
        # starts from a known cost of zero.
        for ticker in shares:
            shares[ticker], cost[ticker] = 0.0, 0.0
        shares.update(snapshot_shares)
        cost.update(snapshot_cost)
        return True

    snapshot_applied = False
    t_index = 0
    day = start
    crypto = {t for t, a in assets.items() if a == "crypto"}
    while day <= today:
        # Weekends too while something that trades through them is held.
        weekend_moves = any(shares.get(t, 0.0) >= DUST_SHARES for t in crypto) or (
            t_index < len(trades) and trades[t_index].trade_date == day and trades[t_index].ticker in crypto
        )
        if day.weekday() < 5 or day == today or weekend_moves:
            # Money put in (bought) or taken out (sold) since the last point,
            # so the page can tell a gain from a deposit.
            flow = 0.0
            while t_index < len(trades) and trades[t_index].trade_date <= day:
                tx = trades[t_index]
                t_index += 1
                # A weekend snapshot is applied before the next trading
                # day's trades, not after them.
                if as_of and not snapshot_applied and tx.trade_date > as_of:
                    snapshot_applied = apply_snapshot()
                moved = apply_trade(tx)
                flow += moved
                tick_flow[tx.ticker] = tick_flow.get(tx.ticker, 0.0) + moved
            # A dividend is money paid out: a gain, then a withdrawal.
            while d_index < len(dividends) and dividends[d_index].trade_date <= day:
                paid = dividends[d_index].amount or 0.0
                flow -= paid
                tick_flow[dividends[d_index].ticker] = tick_flow.get(dividends[d_index].ticker, 0.0) - paid
                d_index += 1
            while b_index < len(benchmark) and benchmark[b_index][0] <= day:
                bench_close = benchmark[b_index][1]
                b_index += 1
            if as_of and day >= as_of and not snapshot_applied:
                snapshot_applied = apply_snapshot()
            for symbol, series in closes.items():
                i = cursor[symbol]
                while i < len(series) and series[i][0] <= day:
                    current[symbol] = series[i]
                    i += 1
                cursor[symbol] = i

            value = estimated = 0.0
            invested: Optional[float] = 0.0
            tick_value = {}
            for ticker, count in shares.items():
                if count < DUST_SHARES:
                    continue
                close = current.get(symbol_of.get(ticker))
                if close and (day - close[0]).days <= STALE_AFTER_DAYS + 2:
                    worth = count * close[1]
                else:
                    # No close lately: the last one there was or the last
                    # trade, whichever is newer, as the positions table does.
                    newer = close and close[0] >= last_traded.get(ticker, start)
                    worth = count * (close[1] if newer else last_trade.get(ticker, 0.0))
                    estimated += worth
                value += worth
                tick_value[ticker] = worth
                basis = cost.get(ticker)
                invested = None if invested is None or basis is None else invested + basis
            if value > 0 and not points:
                # Ranges reaching back past the first point count from it, or
                # from nothing when every trade is known.
                baseline = (dict(tick_value), dict(tick_flow)) if as_of or held_before else ({}, {})
                marks["ALL"] = baseline
                for key, begin in range_starts.items():
                    if begin <= day:
                        marks[key] = baseline
            elif points:
                for key, begin in range_starts.items():
                    if key not in marks and begin <= day:
                        marks[key] = (dict(tick_value), dict(tick_flow))
            if value > 0 or points:
                points.append({
                    "date": day.isoformat(),
                    "value": round(value, 2),
                    "invested": round(invested, 2) if invested is not None else None,
                    "estimated": value > 0 and estimated / value > ESTIMATE_SHARE,
                    "flow": round(flow, 2),
                    "benchmark": round(bench_close, 4) if bench_close is not None else None,
                })
        day += timedelta(days=1)

    attribution = {}
    for key, (start_value, start_flow) in marks.items():
        rows = []
        for ticker in set(tick_value) | set(start_value) | set(tick_flow):
            gain = tick_value.get(ticker, 0.0) - start_value.get(ticker, 0.0) - (tick_flow.get(ticker, 0.0) - start_flow.get(ticker, 0.0))
            if abs(gain) >= 0.005:
                rows.append({"ticker": ticker, "gain": round(gain, 2)})
        rows.sort(key=lambda r: -r["gain"])
        net_in = sum(tick_flow.values()) - sum(start_flow.values())
        attribution[key] = {"capital": round(sum(start_value.values()) + max(net_in, 0.0), 2), "rows": rows}

    backfilling = [s for s in backfilling if s != BENCHMARK]
    waiting = pending + backfilling
    retry = None
    if waiting:
        # A paused backfill is worth asking about every minute or two, not
        # every couple of seconds.
        retry = max(retry_after_seconds() if pending else 2, min(backfill_retry_after() or 2, 120) if backfilling else 2)
    return {
        **base, "points": points, "pending": waiting, "backfilling": backfilling,
        "complete": not waiting, "retryAfter": retry, "attribution": attribution,
        # The 3-month T-bill rate by month, for the Sharpe ratio.
        "riskFree": treasury.rates_since(points[0]["date"]) if points else [],
    }


def position_brief(db: Session, username: str) -> Dict[str, Any]:
    """Open positions' shares and average cost, with no price lookups: what
    the research page needs to show your position in the stock on screen."""
    holdings, transactions, _ = load_adjusted(db, username)
    positions, _ = build_positions(holdings, transactions)
    open_positions = {t: p for t, p in positions.items() if p["shares"] > EPSILON}
    symbols = {t: s for t, p in open_positions.items() if (s := market_symbol(t, p["asset"]))}
    stored = _stored_closes(db, symbols)
    starts = day_start_prices(db, [s for t, s in symbols.items() if stored.get(t)], central_today())
    brief = {}
    for ticker, p in open_positions.items():
        closes = stored.get(ticker) or []
        price = closes[-1][1] if closes else None
        prev = starts.get(symbols.get(ticker))
        brief[ticker] = {
            "shares": p["shares"], "avgCost": _ratio(p["cost"], p["shares"]),
            # The tracker's own latest close, so research shows the same value.
            "price": price, "priceAsOf": closes[-1][0].isoformat() if closes else None,
            "dayChangePct": _ratio(price - prev, prev) if price is not None and prev else None,
            "spark": [_price(c) for _, c in closes],
        }
    return {"positions": brief}


# ── upcoming events ─────────────────────────────────────────────────────────

UPCOMING_DAYS = 45
# A dividend is usually paid two to four weeks after it goes ex, so the
# calendar looks this far back for ones gone ex but not yet paid.
PAY_LAG_DAYS = 45
_calendar_cache: Dict[Any, Tuple[datetime, Dict[str, List[Dict[str, Any]]]]] = {}


def _calendar(key: Any, fetch) -> Dict[str, List[Dict[str, Any]]]:
    """A market-wide calendar by ticker, kept for half a day: it is the same
    for every account and changes slowly. A failed fetch is retried in an
    hour rather than on every page load."""
    now = _naive_now()
    hit = _calendar_cache.get(key)
    if hit and hit[0] > now:
        return hit[1]
    try:
        data, keep = fetch(), timedelta(hours=12)
    except Exception as exc:  # noqa: BLE001 - events are extras
        logger.warning("Calendar %s unavailable: %s", key[0], exc)
        data, keep = {}, timedelta(hours=1)
    for old in [k for k, (until, _) in list(_calendar_cache.items()) if until <= now]:
        _calendar_cache.pop(old, None)
    _calendar_cache[key] = (now + keep, data)
    return data


def _earnings_by_ticker(start: date, end: date) -> Dict[str, List[Dict[str, Any]]]:
    finnhub = stock_data_client.finnhub
    if not finnhub.is_configured():
        return {}
    out: Dict[str, List[Dict[str, Any]]] = {}
    for row in finnhub.get_earnings_calendar(start, end):
        if row.get("symbol") and row.get("date"):
            out.setdefault(row["symbol"].upper(), []).append({"date": row["date"], "hour": row.get("hour") or None})
    return out


def _declared_dividends(db: Session, tickers: Iterable[str], start: date, end: date) -> Dict[str, List[Dict[str, Any]]]:
    """Dividends going ex in [start, end], from the histories kept for each
    stock: declared ones are in them before they're paid."""
    out: Dict[str, List[Dict[str, Any]]] = {}
    for ticker, rows in dividend_history(db, list(tickers)).items():
        out[ticker] = [
            {"date": ex.isoformat(), "payDate": pay.isoformat() if pay else None, "amount": cash}
            for ex, pay, cash in rows if start <= ex <= end
        ]
    return out


def _mock_events(tickers: List[str], today: date) -> List[Dict[str, Any]]:
    """Sample events for sample data: an earnings date for some holdings and
    an ex-dividend date for others, the same on every load."""
    events = []
    for ticker in tickers:
        seed = sum(map(ord, ticker))
        if seed % 3:
            events.append({"ticker": ticker, "kind": "earnings", "date": (today + timedelta(days=seed % 40 + 2)).isoformat(), "hour": "amc" if seed % 2 else "bmo"})
        if seed % 2 == 0:
            ex = today + timedelta(days=seed % 30 - 8)
            events.append({
                "ticker": ticker, "kind": "dividend", "date": ex.isoformat(),
                "payDate": (ex + timedelta(days=14 + seed % 10)).isoformat(), "amount": round(0.2 + seed % 7 * 0.11, 2),
            })
    return events


def upcoming(db: Session, username: str) -> Dict[str, Any]:
    """Open stock positions' earnings reports and dividends over the next few
    weeks, soonest first: a dividend from its ex-date until it's paid."""
    holdings, transactions, _ = load_adjusted(db, username)
    positions, _ = build_positions(holdings, transactions)
    held = {
        t: p for t, p in positions.items()
        if p["shares"] > EPSILON and (s := market_symbol(t, p["asset"])) and not s.startswith("X:")
    }
    today = utc_today()
    end = today + timedelta(days=UPCOMING_DAYS)
    if not held:
        return {"events": []}
    if stock_data_client._use_mock():
        events = _mock_events(sorted(held), today)
    else:
        earnings = _calendar(("earnings", today), lambda: _earnings_by_ticker(today, end))
        dividends = _declared_dividends(db, held, today - timedelta(days=PAY_LAG_DAYS), end)
        events = []
        for ticker in held:
            events += [{"ticker": ticker, "kind": "earnings", **e} for e in earnings.get(ticker, [])]
            events += [{"ticker": ticker, "kind": "dividend", **d} for d in dividends.get(ticker, [])]
    for e in events:
        if e["kind"] == "dividend" and e.get("amount") is not None:
            e["total"] = round(e["amount"] * held[e["ticker"]]["shares"], 2)
    events.sort(key=lambda e: (e["date"], e["ticker"], e["kind"]))
    first, last = today.isoformat(), end.isoformat()

    # A dividend counts while it's still to go ex or still to be paid.
    def ahead(e: Dict[str, Any]) -> bool:
        if first <= e["date"] <= last:
            return True
        return e["kind"] == "dividend" and e["date"] < first and first <= (e.get("payDate") or "") <= last
    return {"events": [e for e in events if ahead(e)]}


# ── watchlist ───────────────────────────────────────────────────────────────

MAX_WATCHED = 50


def _watch_rows(db: Session, username: str) -> List[PortfolioWatch]:
    return db.query(PortfolioWatch).filter(PortfolioWatch.username == username).order_by(PortfolioWatch.ticker).all()


@_again_after_a_split
def watchlist(db: Session, username: str) -> Dict[str, Any]:
    """Watched tickers with their latest close, day change and any alert
    the price has crossed."""
    rows = _watch_rows(db, username)
    today = utc_today()
    positions = {
        r.ticker: {"asset": "stock", "first": today - timedelta(days=30), "lastPrice": None, "lastTradeDate": None}
        for r in rows
    }
    prices = quotes(db, positions) if positions else {}
    sparks = _sparklines(db, {r.ticker: r.ticker for r in rows})
    items = []
    for r in rows:
        q = prices.get(r.ticker, {})
        price, prev = q.get("price"), q.get("dayStart")
        triggered = None
        if price is not None and r.alert_above is not None and price >= r.alert_above:
            triggered = "above"
        elif price is not None and r.alert_below is not None and price <= r.alert_below:
            triggered = "below"
        items.append({
            "ticker": r.ticker, "name": q.get("name"), "price": price, "priceStatus": q.get("status"),
            "priceAsOf": q.get("asOf"),
            "dayChangePct": _ratio(price - prev, prev) if price is not None and prev else None,
            "alertAbove": r.alert_above, "alertBelow": r.alert_below, "triggered": triggered,
            "spark": sparks.get(r.ticker, []),
        })
    return {"items": items, "retryAfter": retry_after_seconds()}


def watch(db: Session, username: str, ticker: str, above: Optional[float], below: Optional[float]) -> Dict[str, Any]:
    symbol, reason = clean_ticker(ticker)
    if not symbol:
        raise HTTPException(status_code=422, detail=f"Ticker: {reason}.")
    row = db.query(PortfolioWatch).filter(PortfolioWatch.username == username, PortfolioWatch.ticker == symbol).first()
    if row is None:
        if db.query(PortfolioWatch).filter(PortfolioWatch.username == username).count() >= MAX_WATCHED:
            raise HTTPException(status_code=422, detail=f"A watchlist holds up to {MAX_WATCHED} tickers.")
        row = PortfolioWatch(username=username, ticker=symbol)
        db.add(row)
    row.alert_above, row.alert_below = above, below
    db.commit()
    return watchlist(db, username)


def unwatch(db: Session, username: str, ticker: str) -> Dict[str, Any]:
    deleted = (
        db.query(PortfolioWatch)
        .filter(PortfolioWatch.username == username, PortfolioWatch.ticker == ticker.strip().upper())
        .delete()
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Not on your watchlist.")
    db.commit()
    return watchlist(db, username)


# ── export ──────────────────────────────────────────────────────────────────


def export_csv(db: Session, username: str, kind: str) -> str:
    """Positions (with their tax lots' terms) or realized gains, as CSV."""
    out = io.StringIO()
    writer = csv.writer(out)
    if kind == "positions":
        data = breakdown(db, username)
        writer.writerow(["Symbol", "Name", "Shares", "Price", "Market value", "Cost basis", "Average cost",
                         "Unrealized gain", "Unrealized %", "Weight", "Sector", "Dividends received"])
        for p in data["positions"]:
            writer.writerow([
                p["ticker"], p["name"] or "", _csv_number(p["shares"], 6), _csv_price(p["price"]),
                _csv_number(p["marketValue"]), _csv_number(p["costBasis"]), _csv_number(p["avgCost"]),
                _csv_number(p["gain"]), _csv_number(p["gainPct"] * 100 if p["gainPct"] is not None else None),
                _csv_number(p["weight"] * 100 if p["weight"] is not None else None), p["sector"] or "",
                _csv_number(p.get("dividends")),
            ])
        return out.getvalue()

    holdings, transactions, _ = load_adjusted(db, username)
    _, meta = build_positions(holdings, transactions)
    lots: Dict[str, List[List[Any]]] = {}
    as_of = meta["as_of"]
    writer.writerow(["Date sold", "Symbol", "Shares", "Sale price", "Proceeds", "Fees", "Realized gain",
                     "Term", "Account"])
    # The snapshot's positions are the first lots, as on the Taxes tab, with
    # no acquired date, so a sale from them has an unknown term.
    for h in holdings:
        lots[h.ticker] = [[h.shares, None]]
    for tx in sorted(transactions, key=_made_at):
        if as_of and tx.trade_date <= as_of:
            continue
        queue = lots.setdefault(tx.ticker, [])
        if tx.side == "buy":
            queue.append([tx.shares, tx.trade_date])
            continue
        # Terms of the lots the sale used, first-in, first-out.
        left, terms = tx.shares, set()
        while left > EPSILON and queue:
            take = min(left, queue[0][0])
            bought = queue[0][1]
            terms.add(
                "Unknown" if bought is None else "Long" if tx.trade_date >= long_term_from(bought) else "Short"
            )
            queue[0][0] -= take
            left -= take
            if queue[0][0] < DUST_SHARES:
                queue.pop(0)
        term = "Mixed" if len(terms) > 1 else next(iter(terms), "")
        writer.writerow([
            tx.trade_date.isoformat(), tx.ticker, _csv_number(tx.shares, 6), _csv_price(tx.price),
            _csv_number(tx.shares * tx.price), _csv_number(tx.fees or 0.0),
            _csv_number(meta["realized_by_tx"].get(tx.id)), term, tx.account or "",
        ])
    return out.getvalue()


def _csv_number(value: Optional[float], digits: int = 2) -> str:
    return "" if value is None else f"{value:.{digits}f}"


def _csv_price(value: Optional[float]) -> str:
    """Cents, or enough digits to mean something for a price under a dollar."""
    if value is None or abs(value) >= 1 or value == 0:
        return _csv_number(value)
    return f"{value:.12f}".rstrip("0") if abs(value) < 0.01 else _csv_number(value, 4)
