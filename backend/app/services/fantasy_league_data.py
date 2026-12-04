"""Read helpers for the ESPN league hub (spec 17).

Plain DB reads, mirroring ``fantasy_data``. Nothing here fetches: the
collector owns every external call, so a page load can never trigger a
network round trip or move a rate limit.

Standings and matchup results are read straight from their upsert tables.
Roster and power-ranking reads resolve "latest" through the run log
(``latest_successful_run``), which is what makes the roster digest's
zero-row skip invisible to callers.
"""
import json
import logging
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import (
    FantasyCollectionRun,
    FantasyLeagueAccountTeam,
    FantasyLeagueMatchup,
    FantasyLeaguePowerRanking,
    FantasyLeagueRosterEntry,
    FantasyLeagueRosterPower,
    FantasyLeagueSeason,
    FantasyLeagueTeam,
    FantasyPlayer,
    FantasyPlayerStat,
    FantasyRanking,
    FantasyTrendingSnapshot,
    iso_utc,
    utc_now,
)
from app.services import fantasy_data
from app.services import fantasy_league_advanced
from app.services import fantasy_league_moves
from app.services import fantasy_league_roster_power as roster_power
from app.services.fantasy_collector import latest_successful_run
from app.services.fantasy_league_espn import ESPN_LINEUP_SLOTS, configured_league_id
from app.services.fantasy_league_rankings import ALGORITHMS, build_team_metrics
from app.services.fantasy_common import SCORING_POINTS_FIELD, normalize_scoring

logger = logging.getLogger(__name__)

DEFAULT_ALGORITHM = "composite"
LEAGUE_SCORING = "half"

# Starters render above the fold in this order; bench and IR sink below it.
SLOT_ORDER = {
    "QB": 0,
    "RB": 1,
    "WR": 2,
    "TE": 3,
    "FLEX": 4,
    "RB/WR": 4,
    "WR/TE": 4,
    "OP": 5,
    "DST": 6,
    "K": 7,
    "BENCH": 90,
    "IR": 95,
}
BENCH_SLOTS = ("BENCH", "IR")


class UnknownSeasonError(Exception):
    """Raised when a caller asks for a season the league has no data for."""


class UnknownTeamError(Exception):
    """Raised when a caller asks for a team id not in the requested season."""


def _season_rows(db: Session) -> List[FantasyLeagueSeason]:
    return (
        db.query(FantasyLeagueSeason)
        .filter(FantasyLeagueSeason.espn_league_id == configured_league_id())
        .order_by(FantasyLeagueSeason.season.desc())
        .all()
    )


def _iso(value) -> Optional[str]:
    # Stored timestamps are naive UTC; iso_utc marks them so the browser does
    # not read them as local time.
    return iso_utc(value) if value else None


def _season_champion(db: Session, season: int) -> Optional[Dict[str, Any]]:
    """Who won the season, from the last decided winners-bracket game.

    ESPN gives the bracket as ordinary matchups tagged WINNERS_BRACKET, so
    the final is simply the latest one with a winner. Returns None whenever
    that is not unambiguous — a season still in progress, a league whose
    playoff matchups were never collected, or a final that somehow tied.
    A season list that silently promotes a semi-final winner to champion
    would be worse than one that says nothing.
    """
    bracket = (
        db.query(FantasyLeagueMatchup)
        .filter(
            FantasyLeagueMatchup.season == season,
            FantasyLeagueMatchup.playoff_tier == "WINNERS_BRACKET",
        )
        .all()
    )
    # A bracket game still to be decided means the season isn't over: the
    # newest decided game is then a semi-final, and its winner isn't the
    # champion. Byes are schedule rows ESPN never decides, so they don't count.
    if not bracket or any(not row.is_complete and not row.is_bye for row in bracket):
        return None
    last_period = max(row.matchup_period or 0 for row in bracket)
    finals = [
        row for row in bracket
        if (row.matchup_period or 0) == last_period and not row.is_bye
    ]
    if len(finals) != 1 or finals[0].winner not in ("HOME", "AWAY"):
        return None
    final = finals[0]

    won_home = final.winner == "HOME"
    winner_id = final.home_team_id if won_home else final.away_team_id
    runner_up_id = final.away_team_id if won_home else final.home_team_id
    if winner_id is None:
        return None

    by_id = {row.espn_team_id: row for row in _team_rows(db, season)}
    champion = by_id.get(winner_id)
    if not champion:
        return None
    runner_up = by_id.get(runner_up_id)

    return {
        "espn_team_id": champion.espn_team_id,
        "name": champion.name,
        "owner_name": champion.owner_name,
        "logo_url": champion.logo_url,
        "wins": champion.wins or 0,
        "losses": champion.losses or 0,
        "ties": champion.ties or 0,
        "points_for": champion.points_for,
        "runner_up": runner_up.name if runner_up else None,
        "final_score": {
            "winner": final.home_points if won_home else final.away_points,
            "runner_up": final.away_points if won_home else final.home_points,
        },
    }


def list_seasons(db: Session) -> Dict[str, Any]:
    """Every season we know about, including the ones we cannot read.

    A private season is reported with status 'unauthorized' rather than
    omitted, so the UI can label the gap instead of silently skipping a year.

    Finished seasons carry their champion. A year in this league's history is
    worth a row because of who won it; without that it is only a number to
    click, which is what the season chips already were.
    """
    rows = _season_rows(db)
    seasons = []
    for row in rows:
        entry = {
            "season": row.season,
            "name": row.name,
            "size": row.size,
            "status": row.status,
            "available": row.status == "ok",
            "updated_at": _iso(row.updated_at),
            "champion": None,
        }
        if row.status == "ok":
            entry["champion"] = _season_champion(db, row.season)
        seasons.append(entry)
    return {"seasons": seasons, "league_id": configured_league_id()}


def _completed_matchup_count(db: Session, season: int) -> int:
    return (
        db.query(FantasyLeagueMatchup)
        .filter(
            FantasyLeagueMatchup.season == season,
            FantasyLeagueMatchup.is_complete.is_(True),
            FantasyLeagueMatchup.playoff_tier == "NONE",
        )
        .count()
    )


def resolve_default_season(db: Session) -> Dict[str, Any]:
    """Pick the season to land on, and whether it is preseason or live.

    Derived from the data rather than configured, so the page flips itself
    when week 1 scores land instead of needing a manual switch at kickoff:

      * newest readable season with no completed games -> that season, in
        "preseason" mode (rosters are drafted and interesting; standings are
        all zeroes and are not)
      * once any game is complete -> the same season, in "live" mode
      * nothing readable at all -> the newest season that has any data
    """
    rows = [row for row in _season_rows(db) if row.status == "ok"]
    if not rows:
        return {"season": None, "mode": "empty"}

    newest = rows[0]
    if _completed_matchup_count(db, newest.season) > 0:
        return {"season": newest.season, "mode": "live"}

    has_teams = (
        db.query(FantasyLeagueTeam).filter(FantasyLeagueTeam.season == newest.season).count()
    )
    if has_teams:
        return {"season": newest.season, "mode": "preseason"}

    for row in rows[1:]:
        if _completed_matchup_count(db, row.season) > 0:
            return {"season": row.season, "mode": "live"}
    return {"season": newest.season, "mode": "preseason"}


def resolve_played_season(db: Session) -> Optional[int]:
    """Newest readable season that has actually been played.

    The hub deliberately lands on the current season even in the preseason,
    because drafted rosters are worth looking at. Chat has the opposite need:
    "what are the power rankings?" during the preseason should answer from the
    most recent season that has any, not report that none exist while several
    thousand rows sit in the table for last year.
    """
    for row in _season_rows(db):
        if row.status != "ok":
            continue
        if _completed_matchup_count(db, row.season) > 0:
            return row.season
    return None


def _require_season(db: Session, season: Optional[int]) -> int:
    if season is None:
        resolved = resolve_default_season(db)["season"]
        if resolved is None:
            raise UnknownSeasonError("No league data has been collected yet")
        return resolved
    row = (
        db.query(FantasyLeagueSeason)
        .filter(
            FantasyLeagueSeason.espn_league_id == configured_league_id(),
            FantasyLeagueSeason.season == season,
        )
        .first()
    )
    if row is None or row.status != "ok":
        raise UnknownSeasonError(f"No readable data for season {season}")
    return season


def _team_rows(db: Session, season: int) -> List[FantasyLeagueTeam]:
    return (
        db.query(FantasyLeagueTeam)
        .filter(FantasyLeagueTeam.season == season)
        .order_by(FantasyLeagueTeam.espn_team_id)
        .all()
    )


def _team_payload(row: FantasyLeagueTeam) -> Dict[str, Any]:
    games = (row.wins or 0) + (row.losses or 0) + (row.ties or 0)
    return {
        "espn_team_id": row.espn_team_id,
        "name": row.name,
        "abbrev": row.abbrev,
        "logo_url": row.logo_url,
        "division_id": row.division_id,
        "division_name": row.division_name,
        "owner_name": row.owner_name,
        "playoff_seed": row.playoff_seed,
        "waiver_rank": row.waiver_rank,
        "wins": row.wins or 0,
        "losses": row.losses or 0,
        "ties": row.ties or 0,
        "points_for": row.points_for or 0.0,
        "points_against": row.points_against or 0.0,
        "point_differential": (row.points_for or 0.0) - (row.points_against or 0.0),
        "points_per_game": ((row.points_for or 0.0) / games) if games else None,
        "win_pct": row.win_pct or 0.0,
        "streak_length": row.streak_length,
        "streak_type": row.streak_type,
        "games_back": row.games_back,
        "games_played": games,
    }


def get_league_overview(db: Session, season: Optional[int] = None) -> Dict[str, Any]:
    """Header data: which season, what mode, how fresh, what else exists."""
    default = resolve_default_season(db)
    if season is None:
        season = default["season"]
        mode = default["mode"]
    else:
        season = _require_season(db, season)
        mode = "live" if _completed_matchup_count(db, season) else "preseason"

    row = None
    if season is not None:
        row = (
            db.query(FantasyLeagueSeason)
            .filter(
                FantasyLeagueSeason.espn_league_id == configured_league_id(),
                FantasyLeagueSeason.season == season,
            )
            .first()
        )

    sync_run = latest_successful_run(db, "league_sync", season) if season else None
    roster_run = latest_successful_run(db, "league_rosters", season) if season else None

    divisions = []
    if row and row.divisions_json:
        try:
            divisions = json.loads(row.divisions_json) or []
        except json.JSONDecodeError:
            divisions = []

    weeks = sorted(
        {
            value
            for (value,) in db.query(FantasyLeaguePowerRanking.week)
            .filter(FantasyLeaguePowerRanking.season == season)
            .distinct()
            .all()
            if value is not None
        }
    )

    return {
        "season": season,
        "mode": mode,
        # The page's import form compares a pasted ID against this, so it can
        # tell "that is the league you are already looking at" apart from
        # "this site does not serve that league".
        "league_id": configured_league_id(),
        "name": row.name if row else None,
        "size": row.size if row else None,
        "current_matchup_period": row.current_matchup_period if row else None,
        "current_scoring_period": row.current_scoring_period if row else None,
        "playoff_team_count": row.playoff_team_count if row else None,
        "divisions": divisions,
        "completed_weeks": weeks,
        "latest_week": weeks[-1] if weeks else None,
        "algorithms": list(ALGORITHMS),
        "seasons": list_seasons(db)["seasons"],
        "freshness": {
            "league_sync": _iso(sync_run.finished_at) if sync_run else None,
            "league_rosters": _iso(roster_run.finished_at) if roster_run else None,
        },
    }


def get_standings(db: Session, season: Optional[int] = None) -> Dict[str, Any]:
    """Teams grouped by division, ordered the way ESPN seeds them."""
    season = _require_season(db, season)
    teams = [_team_payload(row) for row in _team_rows(db, season)]

    # Seed 0 means "not seeded yet" in the preseason, so fall back to record.
    def sort_key(team):
        seed = team["playoff_seed"] or 0
        return (
            0 if seed else 1,
            seed,
            -team["win_pct"],
            -team["points_for"],
            team["espn_team_id"],
        )

    teams.sort(key=sort_key)

    divisions: Dict[Any, Dict[str, Any]] = {}
    for team in teams:
        key = team["division_id"]
        divisions.setdefault(
            key,
            {"division_id": key, "division_name": team["division_name"], "teams": []},
        )["teams"].append(team)

    return {
        "season": season,
        "teams": teams,
        "divisions": sorted(
            divisions.values(), key=lambda d: (d["division_id"] is None, d["division_id"])
        ),
    }


def get_power_rankings(
    db: Session,
    season: Optional[int] = None,
    week: Optional[int] = None,
    algorithm: str = DEFAULT_ALGORITHM,
) -> Dict[str, Any]:
    season = _require_season(db, season)
    if algorithm not in ALGORITHMS:
        algorithm = DEFAULT_ALGORITHM

    run = latest_successful_run(db, "league_rankings", season)
    if run is None:
        return {
            "season": season,
            "week": None,
            "algorithm": algorithm,
            "available_weeks": [],
            "rankings": [],
        }

    weeks = sorted(
        {
            value
            for (value,) in db.query(FantasyLeaguePowerRanking.week)
            .filter(
                FantasyLeaguePowerRanking.run_id == run.id,
                FantasyLeaguePowerRanking.season == season,
            )
            .distinct()
            .all()
            if value is not None
        }
    )
    if not weeks:
        return {
            "season": season,
            "week": None,
            "algorithm": algorithm,
            "available_weeks": [],
            "rankings": [],
        }

    target = week if week in weeks else weeks[-1]
    rows = (
        db.query(FantasyLeaguePowerRanking)
        .filter(
            FantasyLeaguePowerRanking.run_id == run.id,
            FantasyLeaguePowerRanking.season == season,
            FantasyLeaguePowerRanking.week == target,
            FantasyLeaguePowerRanking.algorithm == algorithm,
        )
        .order_by(FantasyLeaguePowerRanking.rank)
        .all()
    )

    teams = {row.espn_team_id: _team_payload(row) for row in _team_rows(db, season)}
    history = _power_history(db, run.id, season, algorithm)

    rankings = []
    for row in rows:
        team = teams.get(row.espn_team_id, {})
        rankings.append(
            {
                "rank": row.rank,
                "score": row.score,
                "previous_rank": row.previous_rank,
                "rank_delta": row.rank_delta,
                "espn_team_id": row.espn_team_id,
                "name": team.get("name"),
                "abbrev": team.get("abbrev"),
                "owner_name": team.get("owner_name"),
                "logo_url": team.get("logo_url"),
                "wins": team.get("wins"),
                "losses": team.get("losses"),
                "ties": team.get("ties"),
                "points_for": team.get("points_for"),
                "history": history.get(row.espn_team_id, []),
            }
        )

    return {
        "season": season,
        "week": target,
        "algorithm": algorithm,
        "available_weeks": weeks,
        "rankings": rankings,
    }


def _power_history(
    db: Session, run_id: int, season: int, algorithm: str
) -> Dict[int, List[Dict[str, Any]]]:
    """Per-team rank by week, for the movement sparkline."""
    rows = (
        db.query(FantasyLeaguePowerRanking)
        .filter(
            FantasyLeaguePowerRanking.run_id == run_id,
            FantasyLeaguePowerRanking.season == season,
            FantasyLeaguePowerRanking.algorithm == algorithm,
        )
        .order_by(FantasyLeaguePowerRanking.week)
        .all()
    )
    history: Dict[int, List[Dict[str, Any]]] = {}
    for row in rows:
        history.setdefault(row.espn_team_id, []).append(
            {"week": row.week, "rank": row.rank, "score": row.score}
        )
    return history


def get_scoreboard(
    db: Session, season: Optional[int] = None, week: Optional[int] = None
) -> Dict[str, Any]:
    season = _require_season(db, season)
    teams = {row.espn_team_id: _team_payload(row) for row in _team_rows(db, season)}

    all_weeks = sorted(
        {
            value
            for (value,) in db.query(FantasyLeagueMatchup.matchup_period)
            .filter(FantasyLeagueMatchup.season == season)
            .distinct()
            .all()
            if value is not None
        }
    )
    if not all_weeks:
        return {"season": season, "week": None, "available_weeks": [], "matchups": []}

    if week not in all_weeks:
        # Default to the newest week that has actually been played, so the
        # scoreboard opens on results rather than an empty future slate.
        played = [
            value
            for (value,) in db.query(FantasyLeagueMatchup.matchup_period)
            .filter(
                FantasyLeagueMatchup.season == season,
                FantasyLeagueMatchup.is_complete.is_(True),
            )
            .distinct()
            .all()
            if value is not None
        ]
        week = max(played) if played else all_weeks[0]

    rows = (
        db.query(FantasyLeagueMatchup)
        .filter(
            FantasyLeagueMatchup.season == season,
            FantasyLeagueMatchup.matchup_period == week,
        )
        .order_by(FantasyLeagueMatchup.espn_matchup_id)
        .all()
    )

    matchups = []
    for row in rows:
        home = teams.get(row.home_team_id, {})
        away = teams.get(row.away_team_id, {}) if row.away_team_id else None
        matchups.append(
            {
                "espn_matchup_id": row.espn_matchup_id,
                "matchup_period": row.matchup_period,
                "playoff_tier": row.playoff_tier,
                "winner": row.winner,
                "is_bye": bool(row.is_bye),
                "is_complete": bool(row.is_complete),
                "home": {
                    "espn_team_id": row.home_team_id,
                    "name": home.get("name"),
                    "abbrev": home.get("abbrev"),
                    "owner_name": home.get("owner_name"),
                    "logo_url": home.get("logo_url"),
                    "points": row.home_points,
                },
                "away": (
                    {
                        "espn_team_id": row.away_team_id,
                        "name": away.get("name") if away else None,
                        "abbrev": away.get("abbrev") if away else None,
                        "owner_name": away.get("owner_name") if away else None,
                        "logo_url": away.get("logo_url") if away else None,
                        "points": row.away_points,
                    }
                    if row.away_team_id
                    else None
                ),
            }
        )

    return {
        "season": season,
        "week": week,
        "available_weeks": all_weeks,
        "matchups": matchups,
    }


def _require_team(db: Session, season: int, team_id: int) -> FantasyLeagueTeam:
    row = (
        db.query(FantasyLeagueTeam)
        .filter(
            FantasyLeagueTeam.season == season,
            FantasyLeagueTeam.espn_team_id == team_id,
        )
        .first()
    )
    if row is None:
        raise UnknownTeamError(f"No team {team_id} in season {season}")
    return row


def get_team_detail(
    db: Session, season: Optional[int], team_id: int
) -> Dict[str, Any]:
    """One team: record, every result, and its power-rank history."""
    season = _require_season(db, season)
    row = _require_team(db, season, team_id)
    teams = {t.espn_team_id: _team_payload(t) for t in _team_rows(db, season)}

    matchups = (
        db.query(FantasyLeagueMatchup)
        .filter(
            FantasyLeagueMatchup.season == season,
            (FantasyLeagueMatchup.home_team_id == team_id)
            | (FantasyLeagueMatchup.away_team_id == team_id),
        )
        .order_by(FantasyLeagueMatchup.matchup_period)
        .all()
    )

    results = []
    for matchup in matchups:
        is_home = matchup.home_team_id == team_id
        points = matchup.home_points if is_home else matchup.away_points
        opponent_id = matchup.away_team_id if is_home else matchup.home_team_id
        opponent_points = matchup.away_points if is_home else matchup.home_points
        outcome = None
        if matchup.is_complete and not matchup.is_bye:
            if matchup.winner == "TIE":
                outcome = "T"
            else:
                won = (matchup.winner == "HOME") == is_home
                outcome = "W" if won else "L"
        results.append(
            {
                "week": matchup.matchup_period,
                "playoff_tier": matchup.playoff_tier,
                "is_bye": bool(matchup.is_bye),
                "is_complete": bool(matchup.is_complete),
                "outcome": outcome,
                "points": points,
                "opponent_points": opponent_points,
                "margin": (
                    (points - opponent_points)
                    if points is not None and opponent_points is not None
                    else None
                ),
                # The opponent's record rides along because `teams` above
                # already holds every team's payload: a week reads very
                # differently once you can see who it was against.
                "opponent": (
                    {
                        "espn_team_id": opponent_id,
                        "name": teams.get(opponent_id, {}).get("name"),
                        "abbrev": teams.get(opponent_id, {}).get("abbrev"),
                        "wins": teams.get(opponent_id, {}).get("wins"),
                        "losses": teams.get(opponent_id, {}).get("losses"),
                        "ties": teams.get(opponent_id, {}).get("ties"),
                    }
                    if opponent_id
                    else None
                ),
            }
        )

    run = latest_successful_run(db, "league_rankings", season)
    history = []
    if run is not None:
        history = _power_history(db, run.id, season, DEFAULT_ALGORITHM).get(team_id, [])

    payload = _team_payload(row)
    payload.update({"season": season, "results": results, "power_history": history})
    return payload


def get_team_roster(
    db: Session, season: Optional[int], team_id: int
) -> Dict[str, Any]:
    """A team's latest roster, joined to the site's own player data.

    This is the join the whole feature exists for: the roster arrives from
    ESPN, but the projections, rankings, injury status and recent actuals
    attached to each player are the ones the dashboard already collects.
    Entries whose player could not be crosswalked still render, from their
    raw ESPN name.
    """
    season = _require_season(db, season)
    _require_team(db, season, team_id)

    run = latest_successful_run(db, "league_rosters", season)
    if run is None:
        return {"season": season, "espn_team_id": team_id, "as_of": None, "entries": []}

    rows = (
        db.query(FantasyLeagueRosterEntry)
        .filter(
            FantasyLeagueRosterEntry.run_id == run.id,
            FantasyLeagueRosterEntry.espn_team_id == team_id,
        )
        .all()
    )

    player_ids = [row.player_id for row in rows if row.player_id]
    players = {}
    if player_ids:
        players = {
            player.player_id: player
            for player in db.query(FantasyPlayer)
            .filter(FantasyPlayer.player_id.in_(player_ids))
            .all()
        }

    # League seasons and the dashboard's current projection season are
    # intentionally independent. A 2024 league roster is still useful with
    # the newest 2026 projections, rankings, props and actuals attached.
    context = fantasy_data.default_context(db)
    projection_map, projection_as_of = fantasy_data._consensus_projection_map(
        db, context.get("season"), context.get("week")
    )

    ranking_run = latest_successful_run(
        db, "rankings", context.get("season"), context.get("week")
    ) or latest_successful_run(db, "rankings")
    ranking_by_player: Dict[str, FantasyRanking] = {}
    if ranking_run is not None and player_ids:
        ranking_rows = (
            db.query(FantasyRanking)
            .filter(
                FantasyRanking.run_id == ranking_run.id,
                FantasyRanking.player_id.in_(player_ids),
                FantasyRanking.scoring == LEAGUE_SCORING,
            )
            .order_by(FantasyRanking.rank.asc())
            .all()
        )
        for ranking in ranking_rows:
            player = players.get(ranking.player_id)
            expected_position = "DEF" if player and player.position in ("DEF", "DST") else (
                player.position if player else None
            )
            current = ranking_by_player.get(ranking.player_id)
            if current is None or ranking.position == expected_position:
                ranking_by_player[ranking.player_id] = ranking

    actuals_by_player: Dict[str, List[Dict[str, Any]]] = {}
    if player_ids:
        # Only the newest few weeks per player are shown, so bound the scan by
        # season instead of pulling every stat line ever recorded and throwing
        # most of them away in Python. Two seasons covers "last 3 games" even
        # across an offseason boundary.
        newest_stat_season = (
            db.query(FantasyPlayerStat.season)
            .order_by(FantasyPlayerStat.season.desc())
            .limit(1)
            .scalar()
        )
        stat_query = db.query(FantasyPlayerStat).filter(
            FantasyPlayerStat.player_id.in_(player_ids)
        )
        if newest_stat_season is not None:
            stat_query = stat_query.filter(
                FantasyPlayerStat.season >= newest_stat_season - 1
            )
        stat_rows = stat_query.order_by(
            FantasyPlayerStat.player_id,
            FantasyPlayerStat.season.desc(),
            FantasyPlayerStat.week.desc(),
        ).all()
        for stat in stat_rows:
            recent = actuals_by_player.setdefault(stat.player_id, [])
            if len(recent) < 3:
                recent.append(
                    {
                        "season": stat.season,
                        "week": stat.week,
                        "opponent": stat.opponent,
                        "fantasy_points_ppr": stat.fantasy_points_ppr,
                        "fantasy_points_half": stat.fantasy_points_half,
                        "fantasy_points_std": stat.fantasy_points_std,
                    }
                )

    entries = []
    for row in rows:
        player = players.get(row.player_id) if row.player_id else None
        ranking = ranking_by_player.get(row.player_id) if row.player_id else None
        entries.append(
            {
                "player_id": row.player_id,
                "name": (player.full_name if player else None) or row.player_name_raw,
                "matched": player is not None,
                "position": row.position,
                "lineup_slot": row.lineup_slot,
                "lineup_slot_id": row.lineup_slot_id,
                "is_starter": row.lineup_slot not in BENCH_SLOTS,
                "pro_team": row.pro_team or (player.team if player else None),
                "injury_status": row.injury_status
                or (player.injury_status if player else None),
                "acquisition_type": row.acquisition_type,
                "projection": projection_map.get(row.player_id) if row.player_id else None,
                "ranking": (
                    {
                        "rank": ranking.rank,
                        "position": ranking.position,
                        "scoring": ranking.scoring,
                        "source": ranking_run.source,
                        "season": ranking.season,
                        "week": ranking.week,
                        "tier": ranking.tier,
                        "ecr": ranking.ecr,
                    }
                    if ranking is not None
                    else None
                ),
                "props": fantasy_data._player_props(db, row.player_id)
                if player is not None
                else [],
                "recent_actuals": actuals_by_player.get(row.player_id, [])
                if row.player_id
                else [],
            }
        )

    entries.sort(
        key=lambda entry: (
            SLOT_ORDER.get(entry["lineup_slot"], 50),
            entry["lineup_slot_id"] if entry["lineup_slot_id"] is not None else 99,
            entry["name"] or "",
        )
    )

    return {
        "season": season,
        "espn_team_id": team_id,
        "as_of": _iso(run.finished_at),
        "player_data": {
            "season": context.get("season"),
            "week": context.get("week"),
            "projection_as_of": _iso(projection_as_of),
            "ranking_as_of": _iso(ranking_run.finished_at) if ranking_run else None,
        },
        "entries": entries,
        "unmatched": sum(1 for entry in entries if not entry["matched"]),
    }


# Which positions may occupy each starting slot. RB/WR and WR/TE partially
# overlap, so this is a general assignment problem rather than a greedy one.
SLOT_ELIGIBILITY = {
    "QB": frozenset({"QB"}),
    "TQB": frozenset({"QB"}),
    "RB": frozenset({"RB"}),
    "WR": frozenset({"WR"}),
    "TE": frozenset({"TE"}),
    "K": frozenset({"K"}),
    "DST": frozenset({"DEF", "DST", "D/ST"}),
    "RB/WR": frozenset({"RB", "WR"}),
    "WR/TE": frozenset({"WR", "TE"}),
    "FLEX": frozenset({"RB", "WR", "TE"}),
    "OP": frozenset({"QB", "RB", "WR", "TE"}),
}
# A player on IR cannot be started at all, whatever he is projected for.
INELIGIBLE_SLOTS = frozenset({"IR"})
# nflverse's weekly feed is keyed by individual GSIS players. Team defenses
# have no GSIS player row, so their aggregate ESPN score is not present in
# FantasyPlayerStat. Grade the positions the feed can score instead of letting
# the required D/ST starter invalidate every week in a normal league.
UNSCORED_ACTUAL_POSITIONS = frozenset({"DEF", "DST", "D/ST"})


def _starting_slots(season_row: Optional[FantasyLeagueSeason]) -> List[str]:
    """The league's starting lineup, slot by slot, from ESPN's slot counts.

    ESPN keys ``lineupSlotCounts`` by slot id, so 3 QB slots arrive as
    {"0": 3}; this expands them into one entry per seat, which is what the
    assignment actually fills.
    """
    if season_row is None or not season_row.lineup_slot_counts_json:
        return []
    try:
        counts = json.loads(season_row.lineup_slot_counts_json)
    except (TypeError, ValueError):
        return []
    if not isinstance(counts, dict):
        return []

    slots: List[str] = []
    for raw_id, count in counts.items():
        try:
            slot = ESPN_LINEUP_SLOTS.get(int(raw_id))
            seats = int(count)
        except (TypeError, ValueError):
            continue
        # Bench and IR are storage, not a lineup; an unknown slot id is a
        # league setting this code has never seen and should not guess at.
        if not slot or slot in BENCH_SLOTS or slot not in SLOT_ELIGIBILITY:
            continue
        slots.extend([slot] * max(0, seats))
    slots.sort(key=lambda slot: (SLOT_ORDER.get(slot, 50), slot))
    return slots


def _lineup_points(entry: Dict[str, Any], scoring_field: str) -> Optional[float]:
    projection = entry.get("projection") or {}
    value = projection.get(scoring_field)
    return None if value is None else float(value)


def _optimal_lineup(
    slots: List[str], candidates: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Return the maximum-point legal assignment.

    The state mask records which seats have been filled after considering each
    player once. A fantasy lineup has only a handful of seats, so this exact
    dynamic program stays tiny while correctly handling partially overlapping
    slots such as RB/WR and WR/TE.
    """
    ordered = sorted(slots, key=lambda slot: (SLOT_ORDER.get(slot, 50), slot))
    players = sorted(
        candidates,
        key=lambda entry: (
            -entry["_points"],
            str(entry.get("player_id") or entry.get("name") or ""),
        ),
    )
    # mask -> (points, ((slot index, player index), ...))
    states = {0: (0.0, tuple())}
    for player_index, entry in enumerate(players):
        for mask, (points, assignments) in list(states.items()):
            for slot_index, slot in enumerate(ordered):
                bit = 1 << slot_index
                if mask & bit or entry["_position"] not in SLOT_ELIGIBILITY[slot]:
                    continue
                next_mask = mask | bit
                proposal = (
                    points + entry["_points"],
                    assignments + ((slot_index, player_index),),
                )
                current = states.get(next_mask)
                if current is None or proposal[0] > current[0]:
                    states[next_mask] = proposal

    _mask, (_points, assignments) = max(
        states.items(),
        key=lambda item: (item[1][0], bin(item[0]).count("1")),
    )
    filled = [
        {**players[player_index], "slot": ordered[slot_index]}
        for slot_index, player_index in assignments
    ]
    filled.sort(key=lambda entry: (SLOT_ORDER.get(entry["slot"], 50), -entry["_points"]))
    return filled


def _lineup_player(entry: Dict[str, Any], slot: Optional[str] = None) -> Dict[str, Any]:
    return {
        "player_id": entry.get("player_id"),
        "name": entry.get("name"),
        "position": entry.get("position"),
        "pro_team": entry.get("pro_team"),
        "injury_status": entry.get("injury_status"),
        "slot": slot if slot is not None else entry.get("lineup_slot"),
        "projected_points": entry.get("_points"),
    }


def get_team_lineup(
    db: Session,
    season: Optional[int],
    team_id: int,
    scoring: str = LEAGUE_SCORING,
) -> Dict[str, Any]:
    """This week's lineup against the best one the roster could field.

    The roster read already joins every spot to the week's consensus
    projection, so this is arithmetic on a payload the hub was fetching
    anyway — no new collection, no second source of truth about who is on
    the team.

    Only projected players are assigned. A starter the projection feed does
    not cover is reported rather than silently benched: the answer "start
    someone else" is worth nothing if the reason is a missing number.
    """
    scoring = normalize_scoring(scoring)
    scoring_field = SCORING_POINTS_FIELD[scoring]
    roster = get_team_roster(db, season, team_id)
    season = roster["season"]
    player_data = roster.get("player_data") or {}
    season_row = next(
        (row for row in _season_rows(db) if row.season == season), None
    )
    slots = _starting_slots(season_row)

    # Roster enrichment deliberately uses the dashboard's newest projections,
    # even while somebody is browsing an older league season. That is useful in
    # the roster view, but it cannot become start/sit advice for a past team.
    unavailable_reason = None
    if player_data.get("season") != season:
        unavailable_reason = "projection_season_mismatch"
    elif not slots:
        unavailable_reason = "missing_lineup_settings"
    if unavailable_reason:
        return {
            "available": False,
            "unavailable_reason": unavailable_reason,
            "season": season,
            "espn_team_id": team_id,
            "scoring": scoring,
            "as_of": roster.get("as_of"),
            "week": player_data.get("week"),
            "projection_as_of": player_data.get("projection_as_of"),
            "slots": slots,
            "current": {"total": None, "entries": []},
            "optimal": {"total": None, "entries": []},
            "gain": None,
            "starts": [],
            "sits": [],
            "unprojected_starters": 0,
            "unfilled_slots": len(slots),
        }

    entries = []
    for entry in roster["entries"]:
        points = _lineup_points(entry, scoring_field)
        position = (entry.get("position") or "").upper()
        entries.append({**entry, "_points": points, "_position": position})

    current = [entry for entry in entries if entry["is_starter"]]
    candidates = [
        entry
        for entry in entries
        if entry["_points"] is not None
        and entry["lineup_slot"] not in INELIGIBLE_SLOTS
        and any(entry["_position"] in SLOT_ELIGIBILITY[slot] for slot in slots)
    ]
    optimal = _optimal_lineup(slots, candidates)

    unprojected_starters = sum(
        1 for entry in current if entry["_points"] is None
    )
    current_total = (
        None
        if unprojected_starters
        else sum(entry["_points"] for entry in current)
    )
    optimal_total = sum(entry["_points"] for entry in optimal)
    optimal_ids = {entry["player_id"] for entry in optimal}
    current_ids = {entry["player_id"] for entry in current}

    # These are sets, not one-for-one swaps. Retained players may move between
    # narrow and flex seats, so arbitrarily pairing an incoming WR with an
    # outgoing RB can describe an illegal individual transaction even though
    # applying the complete set produces the optimum.
    bench_in = sorted(
        (entry for entry in optimal if entry["player_id"] not in current_ids),
        key=lambda entry: entry["_points"],
        reverse=True,
    )
    bench_out = sorted(
        (entry for entry in current if entry["player_id"] not in optimal_ids),
        key=lambda entry: (entry["_points"] is not None, entry["_points"] or 0.0),
    )
    return {
        "available": True,
        "unavailable_reason": None,
        "season": season,
        "espn_team_id": team_id,
        "scoring": scoring,
        "as_of": roster["as_of"],
        "week": player_data.get("week"),
        "projection_as_of": player_data.get("projection_as_of"),
        "slots": slots,
        "current": {
            "total": round(current_total, 1) if current_total is not None else None,
            "entries": [_lineup_player(entry) for entry in current],
        },
        "optimal": {
            "total": round(optimal_total, 1),
            "entries": [_lineup_player(entry, entry["slot"]) for entry in optimal],
        },
        "gain": (
            round(optimal_total - current_total, 1)
            if current_total is not None
            else None
        ),
        "starts": [_lineup_player(entry, entry["slot"]) for entry in bench_in],
        "sits": [_lineup_player(entry) for entry in bench_out],
        # Named so the card can say why it may be wrong rather than looking
        # confidently wrong.
        "unprojected_starters": unprojected_starters,
        "unfilled_slots": max(0, len(slots) - len(optimal)),
    }


def _season_production(
    db: Session, season: int, player_ids: List[str]
) -> Dict[str, Dict[str, float]]:
    """player_id -> games played and points scored, season to date.

    One grouped read. ``season``, ``week`` and ``player_id`` are each indexed
    on the stats table, so a whole league's rosters cost a single round trip
    rather than the bounded per-player slices the roster view takes.
    """
    if not player_ids:
        return {}
    rows = (
        db.query(
            FantasyPlayerStat.player_id,
            func.count(FantasyPlayerStat.week),
            func.sum(FantasyPlayerStat.fantasy_points_half),
        )
        .filter(
            FantasyPlayerStat.season == season,
            FantasyPlayerStat.player_id.in_(player_ids),
        )
        .group_by(FantasyPlayerStat.player_id)
        .all()
    )
    return {
        player_id: {"games": int(games or 0), "points": float(points or 0.0)}
        for player_id, games, points in rows
    }


def get_team_rooms(
    db: Session, season: Optional[int], team_id: int
) -> Dict[str, Any]:
    """One team's position rooms, measured against the rest of the league.

    Deliberately season-to-date for the roster as it stands *now*: a player
    picked up in week 12 brings his whole season into the room that holds
    him. Walking the weekly snapshots instead would attribute every point to
    whoever owned it at the time, which is a truer number and a much more
    expensive one. The page says which of the two it is showing.
    """
    season = _require_season(db, season)
    _require_team(db, season, team_id)

    run = latest_successful_run(db, "league_rosters", season)
    if run is None:
        return {
            "available": False,
            "unavailable_reason": "no_roster_snapshots",
            "season": season,
            "espn_team_id": team_id,
            "as_of": None,
            "rooms": [],
        }

    entries = (
        db.query(FantasyLeagueRosterEntry)
        .filter(FantasyLeagueRosterEntry.run_id == run.id)
        .all()
    )
    rosters: Dict[int, List[Dict[str, Any]]] = {}
    for entry in entries:
        rosters.setdefault(entry.espn_team_id, []).append(
            {"player_id": entry.player_id, "position": entry.position}
        )

    production = _season_production(
        db, season, sorted({entry.player_id for entry in entries if entry.player_id})
    )
    rooms = fantasy_league_advanced.position_rooms(rosters, production)

    return {
        "available": True,
        "season": season,
        "espn_team_id": team_id,
        "as_of": _iso(run.finished_at),
        "scoring": LEAGUE_SCORING,
        "rooms": rooms.get(team_id, []),
    }


# A waiver list is only worth reading if it is deep enough to reach past the
# rostered players; the pool is filtered after the rankings are read, so the
# read has to be wider than the page it serves.
FREE_AGENT_SCAN = 600


def get_free_agents(
    db: Session,
    season: Optional[int] = None,
    scoring: str = LEAGUE_SCORING,
    limit: int = 40,
) -> Dict[str, Any]:
    """Ranked players nobody in this league has rostered.

    This is the one board here that a public fantasy site structurally cannot
    show: "available" is a fact about twelve specific rosters, and the hub
    stores all twelve. Trending adds come from Sleeper's whole user base and
    say what the market is doing; the exclusion says what is actually claimable
    where it matters.

    Freshness is the honest caveat and it is reported, not hidden: the roster
    snapshot is as recent as the last league sync, so a player claimed since
    then still reads as free. A season whose rosters and rankings come from
    different years answers nothing and says so instead.
    """
    season = _require_season(db, season)
    scoring = normalize_scoring(scoring)

    roster_run = latest_successful_run(db, "league_rosters", season)
    rostered: set = set()
    unmatched_roster_entries = 0
    if roster_run is not None:
        roster_rows = (
            db.query(FantasyLeagueRosterEntry.player_id)
            .filter(FantasyLeagueRosterEntry.run_id == roster_run.id)
            .all()
        )
        rostered = {row.player_id for row in roster_rows if row.player_id}
        unmatched_roster_entries = sum(1 for row in roster_rows if not row.player_id)

    context = fantasy_data.default_context(db)
    ranking_run = latest_successful_run(
        db, "rankings", context.get("season"), context.get("week")
    ) or latest_successful_run(db, "rankings")

    # Same boundary the lineup advice draws: the roster view may enrich a 2024
    # team with today's player data, but "available in your league" is a claim
    # about one season and cannot be assembled from two.
    # Ordered by how fundamental the gap is: with no rankings at all there is
    # no pool to subtract from, and reporting a season mismatch instead would
    # send someone looking for the wrong problem.
    unavailable_reason = None
    if ranking_run is None:
        unavailable_reason = "missing_rankings"
    elif context.get("season") != season:
        unavailable_reason = "projection_season_mismatch"
    elif unmatched_roster_entries:
        # One unresolved roster name is enough to make the subtraction unsafe:
        # that player could otherwise be advertised as claimable.
        unavailable_reason = "incomplete_roster_snapshot"
    elif not rostered:
        # Without a roster snapshot every ranked player would read as
        # available, which is the opposite of what the board is for.
        unavailable_reason = "missing_roster_snapshot"
    if unavailable_reason:
        return {
            "available": False,
            "unavailable_reason": unavailable_reason,
            "season": season,
            "week": context.get("week"),
            "scoring": scoring,
            "entries": [],
            "rostered": len(rostered),
            "unmatched": unmatched_roster_entries,
            "roster_as_of": _iso(roster_run.finished_at) if roster_run else None,
            "as_of": _iso(ranking_run.finished_at) if ranking_run else None,
        }

    rows = (
        db.query(FantasyRanking)
        .filter(
            FantasyRanking.run_id == ranking_run.id,
            FantasyRanking.scoring == scoring,
            FantasyRanking.position == "ALL",
        )
        .order_by(FantasyRanking.rank.asc())
        .limit(FREE_AGENT_SCAN)
        .all()
    )
    available = [row for row in rows if row.player_id not in rostered][:limit]

    players = {
        player.player_id: player
        for player in db.query(FantasyPlayer)
        .filter(FantasyPlayer.player_id.in_([row.player_id for row in available]))
        .all()
    } if available else {}

    trending = {}
    trending_run = latest_successful_run(db, "trending")
    if trending_run is not None and available:
        trending = {
            row.player_id: row.count
            for row in db.query(FantasyTrendingSnapshot)
            .filter(
                FantasyTrendingSnapshot.run_id == trending_run.id,
                FantasyTrendingSnapshot.kind == "add",
            )
            .all()
        }

    entries = []
    for row in available:
        player = players.get(row.player_id)
        entry = fantasy_data._player_public(player)
        entry.update(
            {
                "rank": row.rank,
                "projected_points": row.ecr,
                # Sleeper adds across every league it hosts. Not a
                # recommendation — a note on how contested the pickup is.
                "trending_adds": trending.get(row.player_id),
            }
        )
        entries.append(entry)

    return {
        "available": True,
        "unavailable_reason": None,
        "season": season,
        "week": context.get("week"),
        "scoring": scoring,
        "entries": entries,
        "rostered": len(rostered),
        "unmatched": 0,
        "roster_as_of": _iso(roster_run.finished_at) if roster_run else None,
        "as_of": _iso(ranking_run.finished_at),
    }


# Games in an NFL regular season, for turning a season-long projection into
# points per game.
SEASON_GAMES = 17


# Injury designations that take a player away for weeks or the season: injured
# reserve, the PUP and NFI lists, suspension. Sleeper and ESPN spell them
# differently, so both spellings are here, compared upper-cased.
LONG_ABSENCE_STATUSES = frozenset(
    {"IR", "INJURY_RESERVE", "PUP", "NFI", "SUS", "SUSPENSION", "DNR"}
)
# Out for this game only.
SHORT_ABSENCE_STATUSES = frozenset({"OUT"})


def _absence(*statuses: Optional[str]) -> Optional[str]:
    """"long", "out" or None, the most serious across every feed's status.

    ESPN reports "NORMAL" for a healthy player, which must not mask a real
    designation from Sleeper, so every status is read rather than the first.
    """
    found = {str(status).strip().upper() for status in statuses if status}
    if found & LONG_ABSENCE_STATUSES:
        return "long"
    if found & SHORT_ABSENCE_STATUSES:
        return "out"
    return None


# Actual scoring this season earns weight game by game: a player's own points
# per game count for games / (games + ACTUAL_PRIOR_GAMES) of his value, the
# current projection for the rest. Two games is a third, six is 60%, twelve 75%.
ACTUAL_PRIOR_GAMES = 4
# How far back a bye week (or a missing row) may borrow a weekly projection.
PROJECTION_LOOKBACK_WEEKS = 3
# The weekly stats feed does not score kickers or team defenses.
ACTUAL_SCORED_POSITIONS = frozenset({"QB", "RB", "WR", "TE"})
ACTUAL_POINTS_FIELD = {
    "ppr": "fantasy_points_ppr",
    "half": "fantasy_points_half",
    "std": "fantasy_points_std",
}


def _player_value(
    projection: Optional[float],
    projection_week: Optional[int],
    actual_points: Optional[float],
    games: int,
    absence: Optional[str] = None,
    on_ir: bool = False,
    out_this_week: bool = False,
) -> Dict[str, Any]:
    """Points a week this player is worth from here, on current information.

    Two inputs, both live: the latest weekly projection (Sleeper and ESPN
    blended) and what he has actually scored per game this season, weighted
    up as games accumulate. Preseason projections play no part once the
    season has weekly numbers.

    Injuries come first. Injured reserve (the designation, or a manager's IR
    slot), the PUP list or a suspension counts for nothing. Out this week
    counts at a discount, since the feeds cannot say for how long.
    """
    actual_ppg = actual_points / games if games and actual_points is not None else None
    weight = games / (games + ACTUAL_PRIOR_GAMES) if actual_ppg is not None else 0.0
    detail = {
        "projection": projection,
        "projection_week": projection_week,
        "actual_ppg": actual_ppg,
        "games": games or 0,
        "actual_weight": weight,
    }
    if on_ir or absence == "long":
        return {**detail, "ppg": 0.0, "out": True, "absence": "long", "projected": True}

    if projection is not None and actual_ppg is not None:
        base = weight * actual_ppg + (1 - weight) * projection
    elif projection is not None:
        base = projection
    elif actual_ppg is not None:
        base = actual_ppg
    else:
        return {**detail, "ppg": 0.0, "out": out_this_week, "absence": "out" if out_this_week else None, "projected": False}

    out = out_this_week or absence == "out"
    ppg = roster_power.OUT_DISCOUNT * base if out else base
    return {**detail, "ppg": ppg, "out": out, "absence": "out" if out else None, "projected": True}


def _actual_production(
    db: Session, season: int, before_week: Optional[int], field: str
) -> Dict[str, Tuple[int, float]]:
    """player_id -> (games, points) this season, before ``before_week``."""
    query = db.query(
        FantasyPlayerStat.player_id,
        func.count(FantasyPlayerStat.week),
        func.sum(getattr(FantasyPlayerStat, field)),
    ).filter(
        FantasyPlayerStat.season == season,
        FantasyPlayerStat.week >= 1,
        FantasyPlayerStat.position.in_(list(ACTUAL_SCORED_POSITIONS)),
    )
    if before_week:
        query = query.filter(FantasyPlayerStat.week < before_week)
    rows = query.group_by(FantasyPlayerStat.player_id).all()
    return {pid: (int(games or 0), float(points or 0.0)) for pid, games, points in rows}


# ── power over time ─────────────────────────────────────────────────────
#
# Two different questions, plotted the same way. The résumé line ranks what a
# team has earned — it comes free, because the collector already writes one
# row per team per week per algorithm. The roster line ranks what a team
# holds, and that has to be stored as it happens: a value recomputed later
# from revised projections would quietly rewrite its own history.
#
# The roster line therefore starts in Sep 2026 and cannot reach back. Earlier
# seasons hold one end-of-year roster snapshot rather than one per week, and
# no weekly projections at all. The payload says so rather than drawing a
# line that trails off for reasons the reader cannot see.

ROSTER_POWER_METRIC = "roster"
RESUME_METRIC = "resume"
POWER_METRICS = (RESUME_METRIC, ROSTER_POWER_METRIC)


def playoff_start_week(db: Session, season: int) -> Optional[int]:
    """The first week that is no longer the regular season.

    ESPN tags playoff matchups with a tier, so a finished season answers this
    from its own schedule. A season whose bracket has not been drawn yet
    falls back to the stored count of regular-season periods.
    """
    tiered = (
        db.query(func.min(FantasyLeagueMatchup.matchup_period))
        .filter(
            FantasyLeagueMatchup.season == season,
            FantasyLeagueMatchup.playoff_tier.isnot(None),
            FantasyLeagueMatchup.playoff_tier != "NONE",
        )
        .scalar()
    )
    if tiered:
        return int(tiered)
    row = next((entry for entry in _season_rows(db) if entry.season == season), None)
    if row and row.matchup_period_count:
        return int(row.matchup_period_count) + 1
    return None


def _completed_weeks(db: Session, season: int) -> List[int]:
    rows = (
        db.query(FantasyLeagueMatchup.matchup_period)
        .filter(
            FantasyLeagueMatchup.season == season,
            FantasyLeagueMatchup.is_complete.is_(True),
            (FantasyLeagueMatchup.playoff_tier.is_(None))
            | (FantasyLeagueMatchup.playoff_tier == "NONE"),
        )
        .distinct()
        .all()
    )
    return sorted({period for (period,) in rows if period})


def store_roster_power(
    db: Session, season: int, week: int, scoring: str = LEAGUE_SCORING
) -> int:
    """Record what every roster was worth in one week. Returns rows written.

    Idempotent: re-running a week replaces its rows rather than stacking a
    second opinion on the same week.
    """
    payload = get_roster_power(db, season, scoring=scoring, week=week)
    if not payload.get("available") or not payload.get("teams"):
        return 0

    league_id = configured_league_id()
    existing = {
        row.espn_team_id: row
        for row in db.query(FantasyLeagueRosterPower).filter(
            FantasyLeagueRosterPower.espn_league_id == league_id,
            FantasyLeagueRosterPower.season == season,
            FantasyLeagueRosterPower.week == week,
        )
    }
    written = 0
    for team in payload["teams"]:
        row = existing.get(team["espn_team_id"])
        if row is None:
            row = FantasyLeagueRosterPower(
                espn_league_id=league_id,
                season=season,
                week=week,
                espn_team_id=team["espn_team_id"],
            )
            db.add(row)
        row.expected = team.get("expected")
        row.rank = team.get("rank")
        row.scoring = payload.get("scoring")
        row.computed_at = utc_now()
        written += 1
    db.commit()
    return written


def backfill_roster_power(
    db: Session, season: int, scoring: str = LEAGUE_SCORING
) -> Dict[int, int]:
    """Store every completed week that still has the inputs to be valued.

    Only weeks with their own projections qualify. Valuing week 6 against
    season-long numbers alone would put a point on the chart that means
    something different from the ones either side of it.
    """
    written: Dict[int, int] = {}
    for week in _completed_weeks(db, season):
        week_map, _ = fantasy_data._consensus_projection_map(db, season, week)
        if not week_map:
            continue
        count = store_roster_power(db, season, week, scoring)
        if count:
            written[week] = count
    return written


def _roster_power_history(db: Session, season: int) -> Dict[int, List[Dict[str, Any]]]:
    rows = (
        db.query(FantasyLeagueRosterPower)
        .filter(
            FantasyLeagueRosterPower.espn_league_id == configured_league_id(),
            FantasyLeagueRosterPower.season == season,
        )
        .order_by(FantasyLeagueRosterPower.week)
        .all()
    )
    history: Dict[int, List[Dict[str, Any]]] = {}
    for row in rows:
        history.setdefault(row.espn_team_id, []).append(
            {"week": row.week, "rank": row.rank, "value": row.expected}
        )
    return history


def get_power_history(
    db: Session,
    season: Optional[int] = None,
    metric: str = RESUME_METRIC,
    algorithm: str = DEFAULT_ALGORITHM,
) -> Dict[str, Any]:
    """One line per team, week by week, for whichever ranking is asked for."""
    season = _require_season(db, season)
    if metric not in POWER_METRICS:
        metric = RESUME_METRIC
    if algorithm not in ALGORITHMS:
        algorithm = DEFAULT_ALGORITHM

    playoffs = playoff_start_week(db, season)
    team_rows = {row.espn_team_id: row for row in _team_rows(db, season)}
    base = {
        "season": season,
        "metric": metric,
        "algorithm": algorithm if metric == RESUME_METRIC else None,
        "algorithms": list(ALGORITHMS),
        "playoff_start_week": playoffs,
        # The axis runs the whole regular season even before it is played, so
        # the chart does not rescale itself every week.
        "last_week": (playoffs - 1) if playoffs else None,
    }

    if metric == RESUME_METRIC:
        run = latest_successful_run(db, "league_rankings", season)
        history = _power_history(db, run.id, season, algorithm) if run else {}
        points = {
            team_id: [
                {"week": row["week"], "rank": row["rank"], "value": row["score"]}
                for row in rows
            ]
            for team_id, rows in history.items()
        }
    else:
        points = _roster_power_history(db, season)
        # The stored rows cover weeks that are over; the board above the
        # chart ranks the week in progress. End every line on the board's own
        # order, so the chart's right edge and the list agree.
        live = get_roster_power(db, season)
        if live.get("available") and live.get("week"):
            for team in live["teams"]:
                rows = [
                    row for row in points.get(team["espn_team_id"], [])
                    if row["week"] != live["week"]
                ]
                rows.append(
                    {"week": live["week"], "rank": team["rank"], "value": team["expected"]}
                )
                points[team["espn_team_id"]] = sorted(rows, key=lambda row: row["week"])

    teams = [
        {
            "espn_team_id": team_id,
            "name": (team_rows[team_id].name if team_id in team_rows else None),
            "abbrev": (team_rows[team_id].abbrev if team_id in team_rows else None),
            "logo_url": (team_rows[team_id].logo_url if team_id in team_rows else None),
            "points": rows,
        }
        for team_id, rows in sorted(points.items())
        if rows
    ]
    weeks = sorted({row["week"] for team in teams for row in team["points"]})

    if not teams:
        return {
            **base,
            "available": False,
            "unavailable_reason": (
                "roster_power_not_recorded"
                if metric == ROSTER_POWER_METRIC
                else "missing_rankings"
            ),
            "weeks": [],
            "teams": [],
        }

    return {**base, "available": True, "unavailable_reason": None,
            "weeks": weeks, "teams": teams}


def get_roster_power(
    db: Session,
    season: Optional[int] = None,
    scoring: str = LEAGUE_SCORING,
    week: Optional[int] = None,
) -> Dict[str, Any]:
    """Every team ranked by the players on it, not by its results.

    See ``fantasy_league_roster_power`` for the model. This function is the
    join: a roster snapshot, the league's own starting slots, and the
    dashboard's consensus projections — season-long and that week's.

    ``week`` defaults to the current NFL week and the newest snapshot, which
    is the board on the hub. Passing an earlier week values the roster as it
    stood *then*, against that week's projections — that is how the
    season-long line is built, one week at a time as the season runs.
    """
    season = _require_season(db, season)
    scoring = normalize_scoring(scoring)
    scoring_field = SCORING_POINTS_FIELD[scoring]
    context = fantasy_data.default_context(db)
    season_row = next((row for row in _season_rows(db) if row.season == season), None)
    slots = _starting_slots(season_row)

    if week is None:
        week = context.get("week")
        roster_run = latest_successful_run(db, "league_rosters", season)
        roster_run_id = roster_run.id if roster_run else None
        roster_as_of = _iso(roster_run.finished_at) if roster_run else None
    else:
        # The snapshot that was standing last in that week. Before week 1 the
        # collector writes a preseason snapshot and then skips identical
        # ones, so an early week correctly carries it forward.
        snapshots = _latest_roster_run_by_week(db, season)
        usable = [period for period in snapshots if period <= week]
        roster_run_id = snapshots[max(usable)] if usable else None
        run = db.get(FantasyCollectionRun, roster_run_id) if roster_run_id else None
        roster_as_of = _iso(run.finished_at) if run else None

    base = {
        "season": season,
        "scoring": scoring,
        "week": week,
        "slots": slots,
        "absence_rate": roster_power.ABSENCE_RATE,
        "out_discount": roster_power.OUT_DISCOUNT,
        "roster_as_of": roster_as_of,
    }
    # Same boundary the lineup and free-agent boards draw: projections are for
    # one season, and a 2024 roster valued with 2026 numbers answers nothing.
    unavailable_reason = None
    if context.get("season") != season:
        unavailable_reason = "projection_season_mismatch"
    elif not slots:
        unavailable_reason = "missing_lineup_settings"
    elif roster_run_id is None:
        unavailable_reason = "missing_roster_snapshot"
    # The latest weekly projection for each player: this week's, or for a
    # player on a bye (or missing a row) the most recent of the weeks before.
    week_map, week_as_of = fantasy_data._consensus_projection_map(db, season, week) if week else ({}, None)
    recent_maps = []
    for back in range(1, PROJECTION_LOOKBACK_WEEKS + 1):
        if week and week - back >= 1:
            prior, _ = fantasy_data._consensus_projection_map(db, season, week - back)
            if prior:
                recent_maps.append((week - back, prior))
    # Before week 1 there is nothing current to read, so the season-long
    # projection stands in, per game. Never once weekly numbers exist.
    season_map, season_as_of = {}, None
    if not week_map and not recent_maps:
        season_map, season_as_of = fantasy_data._consensus_projection_map(db, season, 0)
    if unavailable_reason is None and not season_map and not week_map and not recent_maps:
        unavailable_reason = "missing_projections"
    if unavailable_reason:
        return {**base, "available": False, "unavailable_reason": unavailable_reason, "teams": []}

    matchups = fantasy_data._week_matchups(db, season, week)

    production = _actual_production(db, season, week, ACTUAL_POINTS_FIELD[scoring])

    def value_for(player_id, pro_team, on_ir, *statuses):
        this_week = (week_map.get(player_id) or {}).get(scoring_field)
        on_bye = bool(matchups) and bool(pro_team) and pro_team not in matchups
        # Projected at zero, or left out of a week the providers did project,
        # while his team plays: he is not expected to suit up.
        out_this_week = not on_bye and bool(week_map) and (this_week is None or this_week <= 0)
        if this_week is not None and this_week > 0:
            projection, projection_week = this_week, week
        else:
            # A zero this week is the absence, not the player's level.
            projection, projection_week = None, None
            for prior_week, prior in recent_maps:
                points = (prior.get(player_id) or {}).get(scoring_field)
                if points is not None and points > 0:
                    projection, projection_week = points, prior_week
                    break
            if projection is None and season_map:
                points = (season_map.get(player_id) or {}).get(scoring_field)
                if points is not None:
                    projection, projection_week = points / SEASON_GAMES, 0
        games, points = production.get(player_id, (0, None))
        return _player_value(
            projection,
            projection_week,
            points,
            games,
            absence=_absence(*statuses),
            on_ir=on_ir,
            out_this_week=out_this_week,
        )

    roster_rows = (
        db.query(FantasyLeagueRosterEntry)
        .filter(FantasyLeagueRosterEntry.run_id == roster_run_id)
        .all()
    )
    rostered_ids = {row.player_id for row in roster_rows if row.player_id}
    pool_ids = set(season_map) | set(week_map) | rostered_ids
    for _prior_week, prior in recent_maps:
        pool_ids |= set(prior)
    players = {
        player.player_id: player
        for player in db.query(FantasyPlayer)
        .filter(FantasyPlayer.player_id.in_(list(pool_ids)))
        .all()
    } if pool_ids else {}

    rosters: Dict[int, List[Dict[str, Any]]] = {}
    unmatched = 0
    for row in roster_rows:
        player = players.get(row.player_id) if row.player_id else None
        if row.player_id is None:
            unmatched += 1
        pro_team = row.pro_team or (player.team if player else None)
        statuses = (row.injury_status, player.injury_status if player else None)
        value = (
            value_for(row.player_id, pro_team, row.lineup_slot == "IR", *statuses)
            if row.player_id
            else _player_value(None, None, None, 0, absence=_absence(*statuses), on_ir=row.lineup_slot == "IR")
        )
        rosters.setdefault(row.espn_team_id, []).append(
            {
                "key": row.player_id or f"raw:{row.espn_team_id}:{row.player_name_raw}",
                "player_id": row.player_id,
                "name": (player.full_name if player else None) or row.player_name_raw,
                "position": roster_power.normalize_position(
                    row.position or (player.position if player else None)
                ),
                "pro_team": pro_team,
                "injury_status": next(
                    (status for status in statuses if status and str(status).upper() not in ("NORMAL", "ACTIVE")),
                    None,
                ),
                **value,
            }
        )

    waiver_pool = []
    projected_ids = set(season_map) | set(week_map)
    for _prior_week, prior in recent_maps:
        projected_ids |= set(prior)
    for player_id in projected_ids - rostered_ids:
        player = players.get(player_id)
        if player is None:
            continue
        waiver_pool.append(
            {
                "key": player_id,
                "player_id": player_id,
                "name": player.full_name,
                "position": roster_power.normalize_position(player.position),
                "pro_team": player.team,
                **value_for(player_id, player.team, False, player.injury_status),
            }
        )
    replacements = roster_power.replacement_level(waiver_pool, rostered_ids)

    ranked = roster_power.rank_rosters(slots, rosters, replacements, SLOT_ELIGIBILITY)
    team_rows = {row.espn_team_id: row for row in _team_rows(db, season)}
    # ESPN's seed is the standings, tiebreakers included; the record is only a
    # fallback for a snapshot that has no seeds yet.
    standings_order = sorted(
        team_rows.values(),
        key=lambda row: (
            row.playoff_seed is None,
            row.playoff_seed or 0,
            -(row.win_pct or 0.0),
            -(row.points_for or 0.0),
        ),
    )
    standing_rank = {row.espn_team_id: index for index, row in enumerate(standings_order, 1)}

    def player_out(player: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "player_id": player.get("player_id"),
            "name": player.get("name"),
            "position": player["position"],
            "pro_team": player.get("pro_team"),
            "slot": player.get("slot"),
            "ppg": round(player["ppg"], 1),
            "projection": round(player["projection"], 1) if player.get("projection") is not None else None,
            "projection_week": player.get("projection_week"),
            "actual_ppg": round(player["actual_ppg"], 1) if player.get("actual_ppg") is not None else None,
            "games": player.get("games", 0),
            "actual_weight": round(player.get("actual_weight", 0.0), 2),
            "out": player.get("out", False),
            "absence": player.get("absence"),
            "injury_status": player.get("injury_status"),
            "projected": player.get("projected", True),
            "marginal": round(player["marginal"], 1) if "marginal" in player else None,
            "over_replacement": round(player["over_replacement"], 1)
            if "over_replacement" in player
            else None,
        }

    teams = []
    for team in ranked:
        row = team_rows.get(team["team_id"])
        payload = _team_payload(row) if row else {"espn_team_id": team["team_id"]}
        need = team["need"]
        payload.update(
            {
                "rank": team["rank"],
                "standings_rank": standing_rank.get(team["team_id"]),
                "expected": round(team["expected"], 1),
                "lineup_points": round(team["lineup_points"], 1),
                "absence_cost": round(team["absence_cost"], 1),
                "players": [player_out(player) for player in team["players"]],
                "empty_slots": team["empty_slots"],
                "surplus": [player_out(player) for player in team["surplus"]],
                "need": (
                    {
                        **need,
                        "ppg": round(need["ppg"], 1),
                        "league_average": round(need["league_average"], 1),
                        "gap": round(need["gap"], 1),
                    }
                    if need
                    else None
                ),
            }
        )
        teams.append(payload)

    as_of = max((value for value in (season_as_of, week_as_of) if value), default=None)
    return {
        **base,
        "available": True,
        "unavailable_reason": None,
        "projection_as_of": _iso(as_of),
        "unmatched": unmatched,
        "replacements": {
            position: {
                "player_id": player.get("player_id"),
                "name": player.get("name"),
                "position": player["position"],
                "pro_team": player.get("pro_team"),
                "ppg": round(player["ppg"], 1),
            }
            for position, player in sorted(replacements.items())
        },
        "teams": teams,
    }


def get_team_moves(
    db: Session, season: Optional[int], team_id: int, scoring: str = LEAGUE_SCORING
) -> Dict[str, Any]:
    """Suggested pickups and trade ideas for one team.

    Read off the roster-power board, so a move is priced in the same
    projected points per game as the power rankings. See
    ``fantasy_league_moves`` for what counts as worth suggesting.
    """
    season = _require_season(db, season)
    _require_team(db, season, team_id)
    board = get_roster_power(db, season=season, scoring=scoring)
    base = {
        "season": season,
        "espn_team_id": team_id,
        "week": board.get("week"),
        "projection_as_of": board.get("projection_as_of"),
        "roster_as_of": board.get("roster_as_of"),
    }
    if not board.get("available"):
        return {
            **base,
            "available": False,
            "unavailable_reason": board.get("unavailable_reason"),
            "need": None,
            "surplus": [],
            "pickups": [],
            "trades": [],
        }
    return {**base, **fantasy_league_moves.team_moves(team_id, board, SLOT_ELIGIBILITY)}


def _matchup_dicts(db: Session, season: int) -> List[Dict[str, Any]]:
    """Stored matchups in the plain shape the pure ranking/ledger math takes."""
    rows = (
        db.query(FantasyLeagueMatchup)
        .filter(FantasyLeagueMatchup.season == season)
        .order_by(FantasyLeagueMatchup.matchup_period, FantasyLeagueMatchup.espn_matchup_id)
        .all()
    )
    return [
        {
            "matchup_period": row.matchup_period,
            "playoff_tier": row.playoff_tier,
            "winner": row.winner,
            "home_team_id": row.home_team_id,
            "home_points": row.home_points,
            "away_team_id": row.away_team_id,
            "away_points": row.away_points,
            "is_bye": bool(row.is_bye),
            "is_complete": bool(row.is_complete),
        }
        for row in rows
    ]


def _remaining_schedule(matchups: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Regular-season games still to be played, for the playoff simulation."""
    return [
        row
        for row in matchups
        if not row["is_complete"]
        and not row["is_bye"]
        and row["away_team_id"] is not None
        and (row["playoff_tier"] or "NONE") == "NONE"
    ]


def _latest_roster_run_by_week(db: Session, season: int) -> Dict[int, int]:
    """The final stored snapshot for each week.

    A roster can be snapshotted more than once in a week — the digest only
    skips *unchanged* ones — and the lineup a manager is judged on is the one
    that was standing last, so take the newest run per scoring period.
    """
    rows = (
        db.query(
            FantasyLeagueRosterEntry.scoring_period,
            FantasyLeagueRosterEntry.run_id,
        )
        .filter(FantasyLeagueRosterEntry.season == season)
        .distinct()
        .all()
    )
    latest: Dict[int, int] = {}
    for period, run_id in rows:
        # Period 0 is the preseason snapshot. If nobody changes a roster or
        # lineup before week 1, the collector intentionally skips another
        # identical write, so this is the correct snapshot to carry forward.
        if period is None or run_id is None or period < 0:
            continue
        if period not in latest or run_id > latest[period]:
            latest[period] = run_id
    return latest


def _rating_weeks(db: Session, season: int) -> List[int]:
    """Completed regular-season fantasy weeks that can be manager-rated.

    Production has the full ESPN schedule, which keeps NFL weeks after the
    fantasy season out. The stat-week fallback keeps the pure DB unit tests
    and partially collected databases useful until a league sync arrives.
    """
    weeks = [
        week
        for (week,) in (
            db.query(FantasyLeagueMatchup.matchup_period)
            .filter(
                FantasyLeagueMatchup.season == season,
                FantasyLeagueMatchup.is_complete.is_(True),
                FantasyLeagueMatchup.is_bye.is_(False),
                FantasyLeagueMatchup.away_team_id.isnot(None),
                (FantasyLeagueMatchup.playoff_tier.is_(None))
                | (FantasyLeagueMatchup.playoff_tier == "NONE"),
            )
            .distinct()
            .all()
        )
        if week is not None and week > 0
    ]
    if weeks:
        return sorted(set(weeks))
    return sorted(
        {
            week
            for (week,) in (
                db.query(FantasyPlayerStat.week)
                .filter(FantasyPlayerStat.season == season)
                .distinct()
                .all()
            )
            if week is not None and week > 0
        }
    )


def _roster_runs_for_weeks(
    snapshots: Dict[int, int], weeks: List[int]
) -> Dict[int, int]:
    """Carry each stored roster forward until the next changed snapshot."""
    periods = sorted(snapshots)
    runs: Dict[int, int] = {}
    for week in weeks:
        applicable = [period for period in periods if period <= week]
        if applicable:
            runs[week] = snapshots[applicable[-1]]
    return runs


def _actual_points(db: Session, season: int, weeks: List[int]) -> Dict[tuple, float]:
    """(week, player_id) -> the points that player actually scored."""
    if not weeks:
        return {}
    rows = (
        db.query(
            FantasyPlayerStat.week,
            FantasyPlayerStat.player_id,
            FantasyPlayerStat.fantasy_points_half,
        )
        .filter(
            FantasyPlayerStat.season == season,
            FantasyPlayerStat.week.in_(weeks),
        )
        .all()
    )
    return {
        (week, player_id): points
        for week, player_id, points in rows
        if player_id and points is not None
    }


def _manager_ratings(db: Session, season: int) -> Dict[str, Any]:
    """Season-long lineup efficiency, measured against what actually happened.

    The optimiser from the start/sit card already knows how to fill this
    league's seats; pointing it at *actual* points rather than projections
    turns "who should you start" into "who should you have started", which is
    the only version of the question that can be scored.

    Two silences, both deliberate and both in the direction of claiming less:

      * A week in which any starter has no stat row is dropped entirely. No
        row could mean the player did not play or that the crosswalk never
        matched him, and those are indistinguishable here — so the week's
        actual total is unknown rather than quietly short.
      * A *bench* player with no stat row is not a candidate for the optimal
        lineup. It cannot be claimed he would have scored more than the
        starter when there is no record of him scoring at all. This nudges
        the reported efficiency up rather than inventing a benched hero.

    D/ST is different from a missing player: nflverse publishes individual
    GSIS player actuals, not aggregate team-defense fantasy scores. The D/ST
    seat and defense entries are therefore excluded from both sides of the
    ratio and disclosed in the response instead of invalidating every week.
    """
    season_row = (
        db.query(FantasyLeagueSeason)
        .filter(
            FantasyLeagueSeason.espn_league_id == configured_league_id(),
            FantasyLeagueSeason.season == season,
        )
        .first()
    )
    configured_slots = _starting_slots(season_row)
    if not configured_slots:
        return {"available": False, "reason": "no_lineup_settings", "teams": {}}

    excluded_slots = sorted(
        {slot for slot in configured_slots if slot in UNSCORED_ACTUAL_POSITIONS}
    )
    slots = [slot for slot in configured_slots if slot not in UNSCORED_ACTUAL_POSITIONS]
    if not slots:
        return {"available": False, "reason": "no_scorable_weeks", "teams": {}}

    snapshots = _latest_roster_run_by_week(db, season)
    if not snapshots:
        return {"available": False, "reason": "no_roster_snapshots", "teams": {}}

    weeks = _rating_weeks(db, season)
    points = _actual_points(db, season, weeks)
    if not points:
        return {"available": False, "reason": "no_actuals", "teams": {}}

    runs_by_week = _roster_runs_for_weeks(snapshots, weeks)
    if not runs_by_week:
        return {"available": False, "reason": "no_scorable_weeks", "teams": {}}

    entries = (
        db.query(FantasyLeagueRosterEntry)
        .filter(
            FantasyLeagueRosterEntry.season == season,
            FantasyLeagueRosterEntry.run_id.in_(list(runs_by_week.values())),
        )
        .all()
    )

    # (run, team) -> roster rows. A run may serve more than one week when the
    # collector skipped unchanged snapshots between scoring periods.
    rosters: Dict[tuple, List[FantasyLeagueRosterEntry]] = {}
    for entry in entries:
        rosters.setdefault((entry.run_id, entry.espn_team_id), []).append(entry)

    per_team: Dict[int, List[Dict[str, Any]]] = {}
    for week, run_id in runs_by_week.items():
        team_ids = {
            team_id for roster_run_id, team_id in rosters if roster_run_id == run_id
        }
        for team_id in team_ids:
            roster = rosters[(run_id, team_id)]
            started = 0.0
            starters_known = True
            candidates: List[Dict[str, Any]] = []

            for entry in roster:
                slot = entry.lineup_slot
                position = entry.position
                # D/ST is an aggregate team result and has no row in the
                # individual-player actuals feed. It and its lineup seat are
                # excluded transparently from this otherwise complete grade.
                if (
                    slot in UNSCORED_ACTUAL_POSITIONS
                    or position in UNSCORED_ACTUAL_POSITIONS
                ):
                    continue
                scored = points.get((week, entry.player_id)) if entry.player_id else None
                is_starter = bool(slot) and slot not in BENCH_SLOTS

                if is_starter:
                    if scored is None:
                        starters_known = False
                    else:
                        started += scored

                # IR is storage a manager cannot start from, whatever it scored.
                if slot in INELIGIBLE_SLOTS or scored is None or not position:
                    continue
                candidates.append(
                    {
                        "player_id": entry.player_id,
                        "name": entry.player_name_raw,
                        "_points": scored,
                        "_position": position,
                    }
                )

            if not starters_known or not candidates:
                continue
            optimal = sum(row["_points"] for row in _optimal_lineup(slots, candidates))
            per_team.setdefault(team_id, []).append(
                {"week": week, "started": started, "optimal": optimal}
            )

    teams = {
        team_id: fantasy_league_advanced.lineup_efficiency(weeks_for_team)
        for team_id, weeks_for_team in per_team.items()
    }
    if not any(row["efficiency"] is not None for row in teams.values()):
        return {"available": False, "reason": "no_scorable_weeks", "teams": {}}

    rated = [row["efficiency"] for row in teams.values() if row["efficiency"] is not None]
    return {
        "available": True,
        "reason": None,
        "league_average": sum(rated) / len(rated),
        "weeks": sorted({week["week"] for rows in per_team.values() for week in rows}),
        "excluded_slots": excluded_slots,
        "teams": teams,
    }


def _playoff_picture(
    rows: List[Dict[str, Any]],
    divisions: Dict[int, Any],
    playoff_team_count: int,
    has_remaining: bool,
) -> Optional[Dict[str, Any]]:
    """The playoff field two ways: as the season is projected to finish, and
    as it would be seeded if the regular season ended today.

    Projected seeding ranks on the simulation's average final wins, so it is
    the most likely finish rather than any one simulated season. Points for
    breaks ties in both, which is also what the simulation uses. Teams are
    returned by id; the page already holds every row in ``teams``.
    """
    if playoff_team_count <= 0 or not rows:
        return None
    if not any(row["games_played"] for row in rows):
        return None

    def current_wins(row: Dict[str, Any]) -> float:
        return row["wins"] + 0.5 * row["ties"]

    def projected_wins(row: Dict[str, Any]) -> float:
        value = (row.get("playoff") or {}).get("projected_wins")
        return current_wins(row) if value is None else value

    def bracket(wins_of) -> Dict[str, Any]:
        order = [
            row["espn_team_id"]
            for row in sorted(
                rows,
                key=lambda row: (-wins_of(row), -row["points_for"], row["espn_team_id"]),
            )
        ]
        field = fantasy_league_advanced.seed_playoffs(order, divisions, playoff_team_count)
        seeded = set(field["seeds"])
        return {
            "seeds": [
                {"seed": index + 1, "espn_team_id": team_id, "bye": index < field["byes"]}
                for index, team_id in enumerate(field["seeds"])
            ],
            "byes": field["byes"],
            "first_round": field["first_round"],
            # First two out, so the view can say who is chasing the last spot.
            "bubble": [team_id for team_id in order if team_id not in seeded][:2],
        }

    return {
        "projected": bracket(projected_wins) if has_remaining else None,
        "current": bracket(current_wins),
    }


def get_league_ledger(
    db: Session,
    season: Optional[int] = None,
    algorithm: str = DEFAULT_ALGORITHM,
) -> Dict[str, Any]:
    """One row per team carrying every measure the ledger table shows.

    The hub used to answer standings, power rankings and rosters as three
    separate lists of the same ten teams. This is those ten teams once, with
    the derived columns joined on, so the front end sorts and switches
    columns without a second round trip per measure.
    """
    season = _require_season(db, season)
    if algorithm not in ALGORITHMS:
        algorithm = DEFAULT_ALGORITHM

    team_rows = _team_rows(db, season)
    teams = [_team_payload(row) for row in team_rows]
    matchups = _matchup_dicts(db, season)

    metrics = build_team_metrics(teams, matchups)
    season_row = (
        db.query(FantasyLeagueSeason)
        .filter(
            FantasyLeagueSeason.espn_league_id == configured_league_id(),
            FantasyLeagueSeason.season == season,
        )
        .first()
    )
    playoff_team_count = (season_row.playoff_team_count if season_row else 0) or 0

    divisions = {team["espn_team_id"]: team["division_id"] for team in teams}
    remaining = _remaining_schedule(matchups)
    derived = fantasy_league_advanced.ledger_rows(
        metrics, remaining, playoff_team_count, divisions=divisions
    )
    ratings = _manager_ratings(db, season)
    power = get_power_rankings(db, season, algorithm=algorithm)
    power_by_team = {row["espn_team_id"]: row for row in power["rankings"]}

    rows = []
    for team in teams:
        team_id = team["espn_team_id"]
        extra = derived.get(team_id, {})
        rank_row = power_by_team.get(team_id, {})
        rating = ratings["teams"].get(team_id, {})
        rows.append(
            {
                **team,
                "median_record": extra.get("median_record"),
                "all_play": extra.get("all_play"),
                "expected_wins": extra.get("expected_wins"),
                "luck": extra.get("luck"),
                "scoring": extra.get("scoring"),
                "playoff": extra.get("playoff"),
                "weekly_scores": extra.get("weekly_scores", []),
                "power": {
                    "rank": rank_row.get("rank"),
                    "previous_rank": rank_row.get("previous_rank"),
                    "rank_delta": rank_row.get("rank_delta"),
                    "history": rank_row.get("history", []),
                },
                "lineup": {
                    "efficiency": rating.get("efficiency"),
                    "points_left": rating.get("points_left"),
                    "weeks": rating.get("weeks", 0),
                },
            }
        )

    # Standings order is the default the table opens on; every other column
    # sorts client-side from the same payload.
    rows.sort(
        key=lambda row: (
            -(row["win_pct"] or 0.0),
            -(row["points_for"] or 0.0),
            row["espn_team_id"],
        )
    )

    return {
        "season": season,
        "algorithm": algorithm,
        "algorithms": list(ALGORITHMS),
        "power_week": power.get("week"),
        "playoff_team_count": playoff_team_count,
        "playoff_picture": _playoff_picture(
            rows, divisions, playoff_team_count, bool(remaining)
        ),
        "manager_rating": {
            "available": ratings["available"],
            "reason": ratings["reason"],
            "league_average": ratings.get("league_average"),
            "weeks": ratings.get("weeks", []),
            "excluded_slots": ratings.get("excluded_slots", []),
        },
        "teams": rows,
    }


def get_member_snapshot(
    db: Session,
    username: str,
    season: Optional[int] = None,
    week: Optional[int] = None,
    scoring: str = LEAGUE_SCORING,
) -> Dict[str, Any]:
    """Team picker and the signed-in member's compact weekly snapshot."""
    season = _require_season(db, season)
    scoring = normalize_scoring(scoring)
    teams = [_team_payload(row) for row in _team_rows(db, season)]
    selection = (
        db.query(FantasyLeagueAccountTeam)
        .filter(
            FantasyLeagueAccountTeam.username == username,
            FantasyLeagueAccountTeam.season == season,
        )
        .first()
    )
    selected_id = selection.espn_team_id if selection else None
    if selected_id is None or not any(
        team["espn_team_id"] == selected_id for team in teams
    ):
        return {
            "season": season,
            "week": week,
            "scoring": scoring,
            "status": "unconfigured",
            "selected_team_id": None,
            "teams": teams,
            "snapshot": None,
        }

    detail = get_team_detail(db, season, selected_id)
    roster = get_team_roster(db, season, selected_id)
    available_weeks = [result["week"] for result in detail["results"]]
    if week not in available_weeks:
        incomplete = [
            result["week"] for result in detail["results"] if not result["is_complete"]
        ]
        week = min(incomplete) if incomplete else (max(available_weeks) if available_weeks else None)
    matchup = next((result for result in detail["results"] if result["week"] == week), None)

    scoring_field = SCORING_POINTS_FIELD[scoring]
    starter_values = [
        entry["projection"].get(scoring_field)
        for entry in roster["entries"]
        if entry["is_starter"] and entry.get("projection")
        and entry["projection"].get(scoring_field) is not None
    ]
    rankings = get_power_rankings(
        db, season=season, week=week, algorithm=DEFAULT_ALGORITHM
    ).get("rankings", [])
    rank = next(
        (entry["rank"] for entry in rankings if entry["espn_team_id"] == selected_id),
        None,
    )
    selected_team = next(team for team in teams if team["espn_team_id"] == selected_id)
    return {
        "season": season,
        "week": week,
        "scoring": scoring,
        "status": "configured",
        "selected_team_id": selected_id,
        "teams": teams,
        "snapshot": {
            "team": selected_team,
            "record": {
                "wins": detail["wins"],
                "losses": detail["losses"],
                "ties": detail["ties"],
            },
            "opponent": matchup.get("opponent") if matchup else None,
            "is_bye": matchup.get("is_bye") if matchup else False,
            "power_rank": rank,
            "waiver_rank": selected_team.get("waiver_rank"),
            "starter_projection": round(sum(starter_values), 1) if starter_values else None,
            "projection_as_of": roster.get("player_data", {}).get("projection_as_of"),
        },
    }


def select_member_team(
    db: Session,
    username: str,
    season: int,
    espn_team_id: int,
    scoring: str = LEAGUE_SCORING,
) -> Dict[str, Any]:
    """Persist one ESPN team per account and season, then return its snapshot."""
    season = _require_season(db, season)
    _require_team(db, season, espn_team_id)
    selection = (
        db.query(FantasyLeagueAccountTeam)
        .filter(
            FantasyLeagueAccountTeam.username == username,
            FantasyLeagueAccountTeam.season == season,
        )
        .first()
    )
    if selection is None:
        selection = FantasyLeagueAccountTeam(
            username=username, season=season, espn_team_id=espn_team_id
        )
        db.add(selection)
    else:
        selection.espn_team_id = espn_team_id
    db.commit()
    return get_member_snapshot(db, username, season=season, scoring=scoring)
