"""NFL analytics API: public reads over the documents fantasy_nfl_build makes.

With nothing collected yet, /overview answers with an empty season list so the
page can say so; every other route is a 404.
"""
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import fantasy_nfl_data as nfl

router = APIRouter(prefix="/api/fantasy/nfl", tags=["fantasy-nfl"])

WINDOW = Query("season", pattern=f"^({'|'.join(nfl.WINDOWS)})$")
SCORING = Query("half", pattern=f"^({'|'.join(nfl.SCORING)})$")
GROUP = Query("WR", pattern=f"^({'|'.join(nfl.GROUPS)})$")


def stored_season(season: Optional[int] = None, db: Session = Depends(get_db)) -> int:
    found = nfl.resolve_season(db, season)
    if found is None:
        raise HTTPException(status_code=404, detail="No NFL stats for that season")
    return found


def _or_404(payload: Optional[Dict[str, Any]], what: str) -> Dict[str, Any]:
    if payload is None:
        raise HTTPException(status_code=404, detail=f"{what} not found")
    return payload


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    return nfl.get_overview(db)


@router.get("/teams")
def teams(season: int = Depends(stored_season), window: str = WINDOW, db: Session = Depends(get_db)):
    return nfl.get_teams(db, season, window)


@router.get("/teams/{abbr}")
def team(abbr: str, season: int = Depends(stored_season), scoring: str = SCORING, db: Session = Depends(get_db)):
    return _or_404(nfl.get_team(db, season, abbr.upper(), scoring), "Team")


@router.get("/players")
def players(
    season: int = Depends(stored_season), group: str = GROUP, window: str = WINDOW,
    scoring: str = SCORING, db: Session = Depends(get_db),
):
    return nfl.get_players(db, season, group, window, scoring)


@router.get("/players/search")
def search(q: str = Query("", max_length=60), season: int = Depends(stored_season), db: Session = Depends(get_db)):
    return {"players": nfl.search_players(db, season, q)}


@router.get("/players/{player_id}")
def player(player_id: str, season: int = Depends(stored_season), scoring: str = SCORING, db: Session = Depends(get_db)):
    return _or_404(nfl.get_player(db, season, player_id, scoring), "Player")


@router.get("/matchups")
def matchups(
    season: int = Depends(stored_season), window: str = WINDOW, scoring: str = SCORING, db: Session = Depends(get_db),
):
    return nfl.get_matchups(db, season, window, scoring)


@router.get("/games")
def games(season: int = Depends(stored_season), week: Optional[int] = Query(None, ge=1, le=22), db: Session = Depends(get_db)):
    return nfl.get_games(db, season, week)


@router.get("/games/{game_id}")
def game(game_id: str, scoring: str = SCORING, db: Session = Depends(get_db)):
    return _or_404(nfl.get_game(db, game_id, scoring), "Game")


@router.get("/injuries")
def injuries(season: int = Depends(stored_season), db: Session = Depends(get_db)):
    return nfl.get_injuries(db, season)
