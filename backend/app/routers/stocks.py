from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session
from app.database import get_db
from app.services.stock_data_client import stock_data_client
from app.services.stock_data import search_stocks

# Every route here is a plain `def`: the Polygon/Finnhub clients and the cache
# are synchronous, and inside a coroutine they would stall the event loop for
# the whole process. FastAPI runs sync routes in its threadpool.
router = APIRouter(prefix="/api/stocks", tags=["stocks"])
DEMO_STOCK_WARNING = (
    "Public demo mode uses generated sample stock data and does not call live market data providers."
)


def is_demo_request(request: Request) -> bool:
    return bool(getattr(request.state, "demo_mode", False))


def mark_demo(data):
    if isinstance(data, dict):
        data["_demo"] = True
        data.setdefault("_warning", DEMO_STOCK_WARNING)
    return data


def stock_error_status(error: Exception) -> int:
    message = str(error)
    if "POLYGON_API_KEY" in message or message.startswith("Real "):
        return 503
    return 404


@router.get("/search")
def search_stocks_endpoint(
    request: Request,
    q: str = Query(..., min_length=1),
    limit: int = Query(10, ge=1, le=25),
):
    """Search stocks by ticker or company name"""
    try:
        if is_demo_request(request) or stock_data_client._use_mock():
            results = stock_data_client.mock.search_stocks(q, limit)
        else:
            stock_data_client._require_real_data_configured()
            try:
                results = stock_data_client.search_stocks(q, limit)
            except Exception as exc:
                raise RuntimeError(f"Real stock search unavailable: {exc}") from exc
            if not results:
                results = search_stocks(q, limit)
        response = {"results": results, "query": q}
        if is_demo_request(request):
            response["demo"] = True
            response["warning"] = DEMO_STOCK_WARNING
        return response
    except Exception as e:
        status = stock_error_status(e)
        detail = (
            "Stock data temporarily unavailable"
            if status == 503
            else f"No results found for '{q}'"
        )
        raise HTTPException(status_code=status, detail=detail)


@router.get("/{ticker}/earnings")
def get_earnings(request: Request, ticker: str, db: Session = Depends(get_db)):
    """Get earnings data for a ticker"""
    try:
        data = (
            stock_data_client.mock.get_stock_data(ticker)
            if is_demo_request(request)
            else stock_data_client.get_stock_data(ticker, db)
        )
        if is_demo_request(request):
            mark_demo(data)
        return {"ticker": ticker, "earnings": data["earnings"]}
    except Exception as e:
        status = stock_error_status(e)
        detail = (
            "Stock data temporarily unavailable"
            if status == 503
            else f"Earnings data not found for '{ticker}'"
        )
        raise HTTPException(status_code=status, detail=detail)


@router.get("/{ticker}/prices")
def get_price_history(
    request: Request,
    ticker: str,
    days: int = Query(365, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    """Get daily price history for a ticker"""
    try:
        price_history = (
            stock_data_client.mock.get_price_history(ticker, days=days)
            if is_demo_request(request)
            else stock_data_client.get_price_history(ticker, days=days, db=db)
        )
        response = {
            "ticker": ticker.upper(),
            "days": days,
            "count": len(price_history),
            "prices": price_history
        }
        if is_demo_request(request):
            response["demo"] = True
            response["warning"] = DEMO_STOCK_WARNING
        return response
    except Exception as e:
        status = stock_error_status(e)
        detail = (
            "Stock data temporarily unavailable"
            if status == 503
            else f"Price history not found for '{ticker}'"
        )
        raise HTTPException(status_code=status, detail=detail)


@router.get("/{ticker}")
def get_stock(request: Request, ticker: str, refresh: bool = False, db: Session = Depends(get_db)):
    """Get stock data including earnings and summary"""
    try:
        data = (
            stock_data_client.mock.get_stock_data(ticker)
            if is_demo_request(request)
            else stock_data_client.get_stock_data(ticker, db, force_refresh=refresh)
        )
        if is_demo_request(request):
            mark_demo(data)
        return data
    except Exception as e:
        status = stock_error_status(e)
        # Never echo the exception: provider errors include the request URL,
        # and that URL includes the Polygon API key.
        detail = (
            "Stock data temporarily unavailable"
            if status == 503
            else f"Could not fetch data for '{ticker}'"
        )
        raise HTTPException(status_code=status, detail=detail)
