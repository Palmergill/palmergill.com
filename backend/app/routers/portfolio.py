"""Personal portfolio API: a member's own holdings and trades.

Lives under /api/stocks so it inherits that prefix's edge and origin handling
(anonymous callers get through to the router instead of a Basic-auth
challenge), but nothing here is demo data: every route is gated with
``accounts.require_member_identity``, a JSON 403 the page turns into its
sign-in panel. ``services/portfolio.py`` filters every query on the caller.

Must be included BEFORE the stocks router: its ``GET /api/stocks/{ticker}``
would otherwise answer ``GET /api/stocks/portfolio``.
"""
from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import accounts
from app.database import get_db
from app.services import portfolio

router = APIRouter(prefix="/api/stocks/portfolio", tags=["portfolio"])


def require_member(request: Request) -> Dict[str, Any]:
    return accounts.require_member_identity(request, "Sign in to see your portfolio.")


def caller(identity: Dict[str, Any] = Depends(require_member)) -> str:
    return portfolio.username_for(identity)


class ImportRequest(BaseModel):
    csv: str = Field(..., min_length=1, max_length=portfolio.MAX_CSV_CHARS)
    kind: str = Field("auto", pattern="^(auto|holdings|transactions)$")
    # The holdings snapshot's date; today when omitted.
    as_of: Optional[date] = None
    # Transactions only: replace the stored history instead of adding to it.
    replace: bool = False


class TransactionRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=60)
    side: str = Field(..., pattern="^(buy|sell)$")
    shares: float = Field(..., gt=0, le=1e9)
    price: float = Field(..., ge=0, le=1e7)
    fees: float = Field(0.0, ge=0, le=1e7)
    trade_date: date
    account: Optional[str] = Field(None, max_length=120)


class RestoreRequest(BaseModel):
    """A trade as deleting it returned it. Wider than a hand-entered one: a
    dividend has no shares or price, and a file's own fields come back too."""
    ticker: str = Field(..., min_length=1, max_length=200)
    asset: str = Field("stock", pattern="^(stock|crypto|other)$")
    side: str = Field(..., pattern="^(buy|sell|dividend)$")
    shares: float = Field(..., ge=0, allow_inf_nan=False)
    price: float = Field(..., ge=0, allow_inf_nan=False)
    fees: float = Field(0.0, allow_inf_nan=False)
    trade_date: date
    account: Optional[str] = Field(None, max_length=1000)
    source: Optional[str] = Field(None, max_length=1000)
    notes: Optional[str] = Field(None, max_length=10000)
    amount: Optional[float] = Field(None, allow_inf_nan=False)
    realized_reported: Optional[float] = Field(None, allow_inf_nan=False)


# Every plain `def`: the price lookups are synchronous provider calls, which
# FastAPI runs in its threadpool rather than on the event loop.


@router.get("")
def read_portfolio(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return portfolio.breakdown(db, username)


@router.get("/history")
def read_value_history(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Daily portfolio value and cost basis since the first trade. Separate
    from the breakdown so a slow price history never holds up the numbers
    the page shows first."""
    return portfolio.value_history(db, username)


@router.get("/holding")
def read_holding(
    ticker: str = Query(..., min_length=1, max_length=60),
    username: str = Depends(caller),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """One security's price history, trades and position, for its page. A
    query parameter, since a named security (an option) can contain a slash."""
    return portfolio.holding_detail(db, username, ticker)


@router.get("/transactions")
def read_transactions(
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=portfolio.TRADE_PAGE_MAX),
    q: str = Query("", max_length=60),
    side: str = Query("", pattern="^(|buy|sell|dividend)$"),
    account: str = Query("", max_length=120),
    source: str = Query("", max_length=120),
    year: Optional[int] = Query(None, ge=1900, le=2200),
    asset: str = Query("", pattern="^(|stock|crypto|other)$"),
    username: str = Depends(caller),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    return portfolio.list_transactions(
        db, username, offset=offset, limit=limit, q=q, side=side, account=account,
        source=source, year=year, asset=asset,
    )


@router.post("/import")
def import_csv(body: ImportRequest, username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    parsed = portfolio.parse_csv(body.csv, body.kind)
    result = {"added": 0, "duplicates": 0, "removedSample": 0}
    if parsed["kind"] == "holdings":
        if parsed["rows"]:  # Don't wipe a good snapshot with an empty one.
            result["added"] = portfolio.replace_holdings(db, username, parsed["rows"], body.as_of or portfolio.utc_today())
    else:
        result = portfolio.add_transactions(db, username, parsed["rows"], replace=body.replace)
    return {
        "imported": {"kind": parsed["kind"], "count": result["added"], **result},
        "skipped": parsed["skipped"],
        "portfolio": portfolio.breakdown(db, username),
    }


@router.post("/transactions", status_code=201)
def add_transaction(body: TransactionRequest, username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    ticker, asset, reason = portfolio.classify_security(body.ticker, body.account or "")
    if not ticker:
        raise HTTPException(status_code=422, detail=f"Ticker: {reason}.")
    if not portfolio.plausible_trade_date(body.trade_date):
        raise HTTPException(status_code=422, detail="That trade date is in the future or too long ago.")
    # By hand, a second identical trade is meant: no duplicate check.
    portfolio.add_transactions(db, username, [{
        "ticker": ticker, "asset": asset, "side": body.side, "shares": body.shares, "price": body.price,
        "fees": body.fees, "trade_date": body.trade_date, "account": body.account, "source": "Added by hand",
    }], upload=False)
    return portfolio.breakdown(db, username)


@router.delete("/transactions/{transaction_id}")
def delete_transaction(
    transaction_id: int = Path(..., ge=1),
    username: str = Depends(caller),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    removed = portfolio.delete_transaction(db, username, transaction_id)
    return {**portfolio.breakdown(db, username), "removed": removed}


@router.post("/transactions/restore", status_code=201)
def restore_transaction(body: RestoreRequest, username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Undo a delete: the same trade again, under a new id."""
    portfolio.add_transactions(db, username, [body.model_dump()], upload=False)
    return portfolio.breakdown(db, username)


@router.delete("/holdings")
def clear_holdings(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    portfolio.clear(db, username, transactions=False)
    return portfolio.breakdown(db, username)


@router.delete("")
def clear_portfolio(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    portfolio.clear(db, username)
    return portfolio.breakdown(db, username)


class AccountRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    retirement: bool


@router.put("/accounts")
def set_account(body: AccountRequest, username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Mark one of the caller's accounts as for retirement, or not."""
    portfolio.set_account_kind(db, username, body.name, body.retirement)
    return portfolio.breakdown(db, username)


class WatchRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=12)
    alert_above: Optional[float] = Field(None, gt=0, le=1e7)
    alert_below: Optional[float] = Field(None, gt=0, le=1e7)


@router.get("/positions")
def read_positions(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return portfolio.position_brief(db, username)


@router.get("/upcoming")
def read_upcoming(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return portfolio.upcoming(db, username)


@router.get("/watchlist")
def read_watchlist(username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return portfolio.watchlist(db, username)


@router.post("/watchlist")
def add_watch(body: WatchRequest, username: str = Depends(caller), db: Session = Depends(get_db)) -> Dict[str, Any]:
    return portfolio.watch(db, username, body.ticker, body.alert_above, body.alert_below)


@router.delete("/watchlist/{ticker}")
def remove_watch(
    ticker: str = Path(..., min_length=1, max_length=12),
    username: str = Depends(caller),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    return portfolio.unwatch(db, username, ticker)


@router.get("/export")
def export(
    kind: str = Query(..., pattern="^(positions|realized)$"),
    username: str = Depends(caller),
    db: Session = Depends(get_db),
) -> Response:
    name = "portfolio-positions.csv" if kind == "positions" else "portfolio-realized-gains.csv"
    return Response(
        portfolio.export_csv(db, username, kind), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"},
    )
