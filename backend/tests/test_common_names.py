import pytest

from app.database import SecurityName, SessionLocal
from app.services import portfolio
from app.services.common_names import common_name


@pytest.mark.parametrize("ticker,registered,expected", [
    ("GOOGL", "Alphabet Inc. Class A Common Stock", "Google"),
    ("BRK.B", None, "Berkshire Hathaway"),
    ("ZZA", "Toast, Inc. Class A Common Stock", "Toast"),
    ("ZZB", "Sprouts Farmers Market, Inc.", "Sprouts Farmers Market"),
    ("ZZC", "The Clorox Company", "Clorox"),
    ("ZZD", "Grab Holdings Limited Class A Ordinary Shares", "Grab"),
    ("ZZE", "Brown & Co.", "Brown"),
    ("ZZF", "ROCKET PHARMA INC", "Rocket Pharma"),
    ("ZZG", "Unilever PLC American Depositary Shares", "Unilever"),
    ("ZZH", "Global X Uranium ETF", "Global X Uranium"),
    ("ZZI", "Costamare Inc", "Costamare"),
    ("ZZJ", "ZZJ", None),
    ("ZZK", None, None),
])
def test_everyday_names(ticker, registered, expected):
    assert common_name(ticker, registered) == expected


def test_a_looked_up_name_survives_a_restart(monkeypatch):
    monkeypatch.setattr(portfolio, "_rate_limited_until", None)
    monkeypatch.setattr(portfolio, "_meta", {})
    monkeypatch.setattr(portfolio, "_meta_retry", {})
    monkeypatch.setattr(portfolio, "_fetch_meta", lambda t: {"name": "Zed Holdings Inc.", "sector": "Technology"})
    db = SessionLocal()
    try:
        closed = {"ZZNAME": {"asset": "stock"}}
        assert portfolio.closed_names(db, closed, False) == {"ZZNAME": None}
        assert portfolio.closed_names(db, closed, True) == {"ZZNAME": "Zed"}
        portfolio._meta.clear()
        monkeypatch.setattr(portfolio, "_fetch_meta", lambda t: pytest.fail("asked again"))
        assert portfolio.closed_names(db, closed, True) == {"ZZNAME": "Zed"}
    finally:
        db.query(SecurityName).filter(SecurityName.ticker == "ZZNAME").delete()
        db.commit()
        db.close()
