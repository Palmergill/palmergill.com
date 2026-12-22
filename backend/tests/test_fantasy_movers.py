"""Value Movers' baseline: a week back means a week back, even when a provider
has been down (runs marked partial) since long before then."""
from datetime import datetime, timedelta

from app.database import FantasyCollectionRun, FantasySeasonPropSnapshot, SessionLocal
from app.services import fantasy_data

SEASON = 2199


def test_the_baseline_accepts_partial_runs_that_left_a_board():
    now = datetime(2199, 12, 21, 12)
    db = SessionLocal()
    try:
        runs = {}
        for name, status, days, player in [
            ("last full", "success", 40, "p1"),
            ("week old", "partial", 8, "p1"),
            ("no board", "partial", 7.5, None),
            ("recent", "partial", 1, "p1"),
        ]:
            run = FantasyCollectionRun(job="season_props", season=SEASON, status=status, finished_at=now - timedelta(days=days))
            db.add(run)
            db.flush()
            db.add(FantasySeasonPropSnapshot(run_id=run.id, season=SEASON, player_id=player, market="season_rec_yds"))
            runs[name] = run.id
        db.flush()
        found = fantasy_data._season_prop_run_at_or_before(db, SEASON, now - timedelta(days=7))
        assert found.id == runs["week old"]
    finally:
        db.rollback()
        db.close()
