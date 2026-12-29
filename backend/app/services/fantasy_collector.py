"""Fantasy data collection: run-log bookkeeping, upserts, and scheduling.

Each public ``collect_*`` function runs one job end-to-end: it opens a
FantasyCollectionRun row, does its work against an injected source client
(so tests can pass fakes), writes rows, and closes the run with a status.
``run_scheduled`` is the cadence driver the lifespan loop calls; it reads the
cached NFL state and a per-job next-due timestamp stored in ``ff_meta``.

Snapshot jobs (projections, rankings, trending) always append a fresh set of
rows tagged with their run id — never an overwrite — so history accumulates.
Upsert jobs (players, schedule, weekly stats) hold the current best value.
"""
import json
import logging
import os
from datetime import datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.database import (
    FantasyAdpSnapshot,
    FantasyCollectionRun,
    FantasyFutureSnapshot,
    FantasyGame,
    FantasyMeta,
    FantasyNflDataset,
    FantasyOddsSnapshot,
    FantasyPlayer,
    FantasyPlayerStat,
    FantasyProjection,
    FantasyPropSnapshot,
    FantasyRanking,
    FantasySeasonPropSnapshot,
    FantasyTrendingSnapshot,
    utc_now,
)
from app.services.fantasy_common import (
    FLEX_POSITIONS,
    SCORING_FORMATS,
    SCORING_POINTS_FIELD,
    SKILL_POSITIONS,
    coerce_int,
    normalize_name,
    normalize_position,
)
from app.services.fantasy_adp import ADP_FORMATS, adp_client
from app.services.fantasy_fantasypros import fantasypros_client
from app.services.fantasy_espn import espn_projection_client
from app.services.fantasy_nflverse import nflverse_client
from app.services.fantasy_odds import (
    FUTURES_MARKETS,
    GAME_MARKETS,
    PROP_MARKETS,
    odds_client,
    parse_event_props,
    parse_futures,
    parse_game_odds,
)
from app.services.fantasy_sleeper import parse_trending_rows, sleeper_client
from app.services.fantasy_season_props import season_props_client
from app.services.fantasy_underdog_props import underdog_props_client
from app.services.fantasy_polymarket_props import polymarket_props_client

# Every season-long over/under source, in the order their rows are stored.
# Each is public and keyless, and each fails independently: one provider
# going dark costs coverage in the categories only it quoted, not the board.
SEASON_PROP_PROVIDERS = (
    season_props_client,
    underdog_props_client,
    polymarket_props_client,
)

logger = logging.getLogger(__name__)

FANTASYPROS_TEAM_ALIASES = {
    "JAC": "JAX",
}

# All jobs a scheduler tick may run, plus their cadence in seconds keyed by
# whether the NFL season is active. rankings is derived from stored
# projections, so it is run right after projections rather than on its own
# timer (see run_scheduled).
JOB_INTERVALS_SECONDS = {
    "state": {"in_season": 3600, "off_season": 3600},
    "players": {"in_season": 24 * 3600, "off_season": 24 * 3600},
    "schedule": {"in_season": 7 * 24 * 3600, "off_season": 7 * 24 * 3600},
    "projections": {"in_season": 12 * 3600, "off_season": 7 * 24 * 3600},
    "weekly_stats": {"in_season": 24 * 3600, "off_season": 30 * 24 * 3600},
    "trending": {"in_season": 24 * 3600, "off_season": 7 * 24 * 3600},
    # The NFL analytics pages (/fantasy/nfl/). nflverse rebuilds most files
    # overnight and the injury report again at midday.
    "nfl_stats": {"in_season": 6 * 3600, "off_season": 7 * 24 * 3600},
    "odds_lines": {"in_season": 2 * 24 * 3600, "off_season": 7 * 24 * 3600},
    "odds_props": {"in_season": 3 * 24 * 3600, "off_season": 30 * 24 * 3600},
    "odds_futures": {"in_season": 7 * 24 * 3600, "off_season": 7 * 24 * 3600},
    # Season player totals are most useful during draft season, but books can
    # keep moving them into September. A daily snapshot keeps the lookup fresh
    # without polling a long-dated market unnecessarily.
    "season_props": {"in_season": 24 * 3600, "off_season": 24 * 3600},
    # ADP is only meaningful while people are still drafting: it moves daily
    # through August, freezes once the season starts, and the draft recap
    # grades against whichever snapshot sat nearest the draft. Daily in both
    # states keeps that history dense enough to pick from without being
    # anything like expensive — it is one small JSON per format.
    "adp": {"in_season": 24 * 3600, "off_season": 24 * 3600},
    # ESPN league hub (spec 17). Season-scoped, so these use per-season timer
    # keys rather than the bare job name — see _league_due_job.
    "league_sync": {"in_season": 6 * 3600, "off_season": 24 * 3600},
    "league_rosters": {"in_season": 6 * 3600, "off_season": 24 * 3600},
    "league_rankings": {"in_season": 6 * 3600, "off_season": 7 * 24 * 3600},
    # The draft board is written once and then never changes, but it is worth
    # catching promptly while it fills in — a recap that appears the morning
    # after is a worse read than one waiting when the last pick lands.
    "league_draft": {"in_season": 6 * 3600, "off_season": 24 * 3600},
}

# Team overviews are written once a week, not on demand: Tuesday morning,
# after Monday night's game has settled the week. 12:00 UTC is 8am Eastern in
# football season (7am once the clocks go back in November). A pass missed on
# Tuesday catches up any day through Saturday; Sunday and Monday are left
# alone because the next week is being played.
OVERVIEW_WEEKDAY = 1  # Tuesday
OVERVIEW_HOUR_UTC = 12
OVERVIEW_LAST_CATCH_UP_WEEKDAY = 5  # Saturday
# "v2": overviews became about the team and its moves (Sep 2026), so the
# weeks already written in the old recap format are written again once.
_OVERVIEW_META_PREFIX = "overviews:v2:"
_WEEK_NOTES_META_PREFIX = "week_notes:"
_DRAFT_NOTES_META_PREFIX = "draft_notes:"

# A finished season never changes, so polling it on the live cadence is pure
# waste. Applied to every season before the current one.
COMPLETED_SEASON_INTERVAL_SECONDS = 30 * 24 * 3600

# How many seasons the NFL analytics pages keep, counting the current one.
NFL_STATS_SEASONS = 3

_STATE_META_KEY = "nfl_state"
_DUE_META_PREFIX = "due:"

# Week sentinel for season-long (full-year) snapshots. During the offseason
# the scheduler collects season-long projections for the upcoming season and
# stores them under week 0; in-season snapshots use the real week number.
SEASON_LONG_WEEK = 0


# ── meta key/value helpers ──────────────────────────────────────────────


def get_meta(db: Session, key: str) -> Optional[str]:
    row = db.get(FantasyMeta, key)
    return row.value if row else None


def set_meta(db: Session, key: str, value: str) -> None:
    row = db.get(FantasyMeta, key)
    if row is None:
        db.add(FantasyMeta(key=key, value=value))
    else:
        row.value = value
        row.updated_at = utc_now()


def get_cached_state(db: Session) -> Dict[str, Any]:
    raw = get_meta(db, _STATE_META_KEY)
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return {}


def current_season_week(db: Session) -> Dict[str, Any]:
    """Return {season, week, season_type} from cached state, with fallbacks."""
    state = get_cached_state(db)
    season = coerce_int(state.get("season")) or coerce_int(state.get("league_season"))
    week = coerce_int(state.get("week")) or coerce_int(state.get("display_week")) or 1
    season_type = state.get("season_type") or "regular"
    return {"season": season, "week": week, "season_type": season_type}


def is_in_season(season_type: Optional[str]) -> bool:
    return (season_type or "").lower() in ("regular", "post")


# ── run-log helpers ─────────────────────────────────────────────────────


def start_run(
    db: Session,
    job: str,
    source: Optional[str] = None,
    season: Optional[int] = None,
    week: Optional[int] = None,
) -> FantasyCollectionRun:
    run = FantasyCollectionRun(
        job=job,
        source=source,
        season=season,
        week=week,
        started_at=utc_now(),
        status="running",
        rows_written=0,
        credits_used=0,
    )
    db.add(run)
    db.commit()  # assign run.id so snapshot rows can reference it
    db.refresh(run)
    return run


def finish_run(
    db: Session,
    run: FantasyCollectionRun,
    status: str,
    rows_written: int = 0,
    detail: Optional[str] = None,
    credits_used: int = 0,
) -> FantasyCollectionRun:
    run.status = status
    run.rows_written = rows_written
    run.credits_used = credits_used
    run.detail = detail
    run.finished_at = utc_now()
    db.commit()
    db.refresh(run)
    return run


# The run-log helpers are shared with fantasy_league_collector. The private
# aliases stay so the many call sites below (and their tests) are untouched.
_start_run = start_run
_finish_run = finish_run


def latest_successful_run(
    db: Session,
    job: str,
    season: Optional[int] = None,
    week: Optional[int] = None,
    source: Optional[str] = None,
) -> Optional[FantasyCollectionRun]:
    query = db.query(FantasyCollectionRun).filter(
        FantasyCollectionRun.job == job,
        FantasyCollectionRun.status == "success",
    )
    if season is not None:
        query = query.filter(FantasyCollectionRun.season == season)
    if week is not None:
        query = query.filter(FantasyCollectionRun.week == week)
    if source is not None:
        query = query.filter(FantasyCollectionRun.source == source)
    return query.order_by(FantasyCollectionRun.id.desc()).first()


def monthly_credits_used(db: Session, now: Optional[datetime] = None) -> int:
    """Sum Odds API credits spent so far this calendar month (P3 uses this)."""
    now = now or utc_now()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    total = (
        db.query(FantasyCollectionRun)
        .filter(FantasyCollectionRun.started_at >= month_start)
        .with_entities(FantasyCollectionRun.credits_used)
        .all()
    )
    return sum(row[0] or 0 for row in total)


# ── collectors ──────────────────────────────────────────────────────────


def collect_state(db: Session, client=None) -> FantasyCollectionRun:
    client = client or sleeper_client
    run = _start_run(db, "state", "sleeper")
    try:
        state = client.get_state()
    except Exception as exc:
        logger.warning("Sleeper state fetch failed: %s", exc)
        return _finish_run(db, run, "error", detail=str(exc))
    set_meta(db, _STATE_META_KEY, json.dumps(state))
    db.commit()
    return _finish_run(db, run, "success", rows_written=1)


def collect_players(db: Session, client=None) -> FantasyCollectionRun:
    client = client or sleeper_client
    run = _start_run(db, "players", "sleeper")
    try:
        dump = client.get_players()
    except Exception as exc:
        logger.warning("Sleeper players fetch failed: %s", exc)
        return _finish_run(db, run, "error", detail=str(exc))

    existing = {p.player_id: p for p in db.query(FantasyPlayer).all()}
    written = 0
    for pid, raw in dump.items():
        if not isinstance(raw, dict):
            continue
        position = normalize_position(raw.get("position"))
        if position not in SKILL_POSITIONS:
            continue
        full_name = raw.get("full_name") or " ".join(
            part for part in (raw.get("first_name"), raw.get("last_name")) if part
        ) or raw.get("last_name") or str(pid)
        fields = {
            "full_name": full_name,
            "first_name": raw.get("first_name"),
            "last_name": raw.get("last_name"),
            "search_name": normalize_name(full_name),
            "team": raw.get("team"),
            "position": position,
            "status": raw.get("status"),
            "injury_status": raw.get("injury_status"),
            "age": coerce_int(raw.get("age")),
            "years_exp": coerce_int(raw.get("years_exp")),
            "gsis_id": _as_str(raw.get("gsis_id")),
            "espn_id": _as_str(raw.get("espn_id")),
            "yahoo_id": _as_str(raw.get("yahoo_id")),
        }
        player = existing.get(str(pid))
        if player is None:
            db.add(FantasyPlayer(player_id=str(pid), **fields))
        else:
            for key, value in fields.items():
                setattr(player, key, value)
        written += 1

    db.commit()
    return _finish_run(db, run, "success", rows_written=written)


def collect_trending(db: Session, client=None) -> FantasyCollectionRun:
    client = client or sleeper_client
    run = _start_run(db, "trending", "sleeper")
    written = 0
    try:
        for kind in ("add", "drop"):
            rows = parse_trending_rows(client.get_trending(kind))
            for row in rows:
                db.add(
                    FantasyTrendingSnapshot(
                        run_id=run.id,
                        kind=kind,
                        player_id=row["player_id"],
                        count=row["count"],
                        fetched_at=utc_now(),
                    )
                )
                written += 1
    except Exception as exc:
        logger.warning("Sleeper trending fetch failed: %s", exc)
        return _finish_run(db, run, "error", rows_written=written, detail=str(exc))
    db.commit()
    return _finish_run(db, run, "success", rows_written=written)


def collect_projections(
    db: Session, season: int, week: int, client=None
) -> FantasyCollectionRun:
    """Snapshot projections. week == SEASON_LONG_WEEK means full-season."""
    client = client or sleeper_client
    run = _start_run(db, "projections", "sleeper", season, week)
    try:
        if week == SEASON_LONG_WEEK:
            rows = client.get_season_projections(season)
        else:
            rows = client.get_projections(season, week)
    except Exception as exc:
        logger.warning("Sleeper projections fetch failed (%s wk %s): %s", season, week, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    known = {pid for (pid,) in db.query(FantasyPlayer.player_id).all()}
    written = 0
    for row in rows:
        if row["player_id"] not in known:
            continue
        db.add(
            FantasyProjection(
                run_id=run.id,
                season=season,
                week=week,
                source="sleeper",
                player_id=row["player_id"],
                pts_ppr=row["pts_ppr"],
                pts_half_ppr=row["pts_half_ppr"],
                pts_std=row["pts_std"],
                stats_json=json.dumps(row["stats"]),
                fetched_at=utc_now(),
            )
        )
        written += 1
    db.commit()
    status = "success" if written else "partial"
    detail = None if written else "no projection rows matched known players"
    return _finish_run(db, run, status, rows_written=written, detail=detail)


def collect_fantasypros_projections(
    db: Session, season: int, week: int, client=None
) -> FantasyCollectionRun:
    """Snapshot FantasyPros projections and match them to canonical players."""
    client = client or fantasypros_client
    run = _start_run(db, "projections", "fantasypros", season, week)
    try:
        rows = client.get_projections(season, week)
    except Exception as exc:
        logger.warning("FantasyPros projections fetch failed (%s wk %s): %s", season, week, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    players = db.query(FantasyPlayer).all()
    by_name_team = {(p.search_name, p.team): p.player_id for p in players if p.search_name}
    by_name: Dict[str, List[str]] = {}
    defenses = {}
    for player in players:
        if player.search_name:
            by_name.setdefault(player.search_name, []).append(player.player_id)
        if player.position == "DEF" and player.team:
            defenses[player.team] = player.player_id

    written = 0
    unmatched = 0
    for row in rows:
        team = (row.get("team") or "").upper() or None
        team = FANTASYPROS_TEAM_ALIASES.get(team, team)
        if row.get("position") == "DEF":
            player_id = defenses.get(team)
        else:
            name = normalize_name(row.get("name"))
            player_id = by_name_team.get((name, team))
            if player_id is None and len(by_name.get(name, [])) == 1:
                player_id = by_name[name][0]
        if player_id is None:
            unmatched += 1
            continue
        db.add(
            FantasyProjection(
                run_id=run.id,
                season=season,
                week=week,
                source="fantasypros",
                player_id=player_id,
                pts_ppr=row.get("pts_ppr"),
                pts_half_ppr=row.get("pts_half_ppr"),
                pts_std=row.get("pts_std"),
                stats_json=json.dumps(row.get("stats") or {}),
                fetched_at=utc_now(),
            )
        )
        written += 1
    db.commit()
    status = "success" if written else "partial"
    detail = f"{unmatched} rows could not be matched" if unmatched else None
    return _finish_run(db, run, status, rows_written=written, detail=detail)


def collect_espn_projections(
    db: Session, season: int, week: int, client=None
) -> FantasyCollectionRun:
    """Snapshot keyless ESPN projections, matching primarily by ESPN id."""
    client = client or espn_projection_client
    run = _start_run(db, "projections", "espn", season, week)
    try:
        rows = client.get_projections(season, week)
    except Exception as exc:
        logger.warning("ESPN projections fetch failed (%s wk %s): %s", season, week, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    players = db.query(FantasyPlayer).all()
    by_espn_id = {p.espn_id: p.player_id for p in players if p.espn_id}
    by_name: Dict[str, List[str]] = {}
    for player in players:
        if player.search_name:
            by_name.setdefault(player.search_name, []).append(player.player_id)

    written = 0
    unmatched = 0
    for row in rows:
        player_id = by_espn_id.get(str(row.get("espn_id")))
        if player_id is None:
            matches = by_name.get(normalize_name(row.get("name")), [])
            player_id = matches[0] if len(matches) == 1 else None
        if player_id is None:
            unmatched += 1
            continue
        db.add(
            FantasyProjection(
                run_id=run.id,
                season=season,
                week=week,
                source="espn",
                player_id=player_id,
                pts_ppr=row.get("pts_ppr"),
                pts_half_ppr=row.get("pts_half_ppr"),
                pts_std=row.get("pts_std"),
                stats_json=json.dumps(row.get("stats") or {}),
                fetched_at=utc_now(),
            )
        )
        written += 1
    db.commit()
    status = "success" if written else "partial"
    detail = f"{unmatched} rows could not be matched" if unmatched else None
    return _finish_run(db, run, status, rows_written=written, detail=detail)


def build_derived_rankings(db: Session, season: int, week: int) -> FantasyCollectionRun:
    """Derive rankings from the latest projection snapshot for the week.

    Produces one ranking list per scoring format for each position, plus
    FLEX and overall (ALL). This is the fallback that keeps the rankings UI
    alive without the optional FantasyPros key.
    """
    run = _start_run(db, "rankings", "derived", season, week)
    proj_run = latest_successful_run(db, "projections", season, week, source="sleeper")
    if proj_run is None:
        return _finish_run(db, run, "partial", detail="no projections snapshot to rank")

    projections = db.query(FantasyProjection).filter(FantasyProjection.run_id == proj_run.id).all()
    positions = {p.player_id: p.position for p in db.query(FantasyPlayer).all()}

    written = 0
    now = utc_now()
    for scoring in SCORING_FORMATS:
        points_field = SCORING_POINTS_FIELD[scoring]
        scored = []
        for proj in projections:
            points = getattr(proj, points_field)
            if points is None:
                continue
            scored.append((proj.player_id, positions.get(proj.player_id), points))

        groups: Dict[str, List] = {"ALL": [], "FLEX": []}
        for pos in SKILL_POSITIONS:
            groups[pos] = []
        for player_id, position, points in scored:
            groups["ALL"].append((player_id, points))
            if position in SKILL_POSITIONS:
                groups[position].append((player_id, points))
            if position in FLEX_POSITIONS:
                groups["FLEX"].append((player_id, points))

        for position, entries in groups.items():
            entries.sort(key=lambda item: item[1], reverse=True)
            for rank, (player_id, points) in enumerate(entries, start=1):
                db.add(
                    FantasyRanking(
                        run_id=run.id,
                        season=season,
                        week=week,
                        source="derived",
                        scoring=scoring,
                        position=position,
                        player_id=player_id,
                        rank=rank,
                        ecr=round(float(points), 2),
                        fetched_at=now,
                    )
                )
                written += 1

    db.commit()
    return _finish_run(db, run, "success", rows_written=written)


def collect_schedule(db: Session, season: int, client=None) -> FantasyCollectionRun:
    client = client or nflverse_client
    run = _start_run(db, "schedule", "nflverse", season)
    try:
        games = client.get_schedule(season)
    except Exception as exc:
        logger.warning("nflverse schedule fetch failed (%s): %s", season, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    existing = {
        g.game_id: g
        for g in db.query(FantasyGame).filter(FantasyGame.season == season).all()
    }
    written = 0
    for game in games:
        fields = {
            "season": game["season"],
            "week": game["week"],
            "game_type": game["game_type"],
            "kickoff": game["kickoff"],
            "home_team": game["home_team"],
            "away_team": game["away_team"],
            "home_score": game["home_score"],
            "away_score": game["away_score"],
        }
        row = existing.get(game["game_id"])
        if row is None:
            db.add(FantasyGame(game_id=game["game_id"], **fields))
        else:
            for key, value in fields.items():
                setattr(row, key, value)
        written += 1
    db.commit()
    return _finish_run(db, run, "success", rows_written=written)


def collect_weekly_stats(db: Session, season: int, client=None) -> FantasyCollectionRun:
    client = client or nflverse_client
    run = _start_run(db, "weekly_stats", "nflverse", season)
    try:
        rows = client.get_weekly_stats(season)
    except Exception as exc:
        logger.warning("nflverse weekly stats fetch failed (%s): %s", season, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    # Map GSIS ids to canonical Sleeper player_ids, then fall back to name and
    # position. Sleeper carries a GSIS id for well under half its players (and
    # some with stray whitespace), so the id alone dropped most of a week —
    # including stars — and every lineup built on the feed came out
    # unscoreable. A name shared by two players at a position is resolved by
    # team, and left unmatched when that does not settle it.
    players = db.query(FantasyPlayer).all()
    gsis_to_player = {
        player.gsis_id.strip(): player.player_id for player in players if player.gsis_id
    }
    by_name_position: Dict[Tuple[str, str], List[FantasyPlayer]] = {}
    for player in players:
        if player.search_name and player.position:
            by_name_position.setdefault((player.search_name, player.position), []).append(player)

    def match(row: Dict[str, Any]) -> Optional[str]:
        player_id = gsis_to_player.get((row.get("gsis_id") or "").strip())
        if player_id:
            return player_id
        name = normalize_name(row.get("name"))
        if not name:
            return None
        candidates = by_name_position.get((name, row.get("position"))) or []
        if len(candidates) > 1:
            candidates = [player for player in candidates if player.team == row.get("team")]
        return candidates[0].player_id if len(candidates) == 1 else None

    existing = {
        (s.week, s.player_id): s
        for s in db.query(FantasyPlayerStat).filter(FantasyPlayerStat.season == season).all()
    }
    written = 0
    for row in rows:
        player_id = match(row)
        if not player_id or row["week"] is None:
            continue
        fields = {
            "team": row["team"],
            "position": row["position"],
            "opponent": row["opponent"],
            "stats_json": json.dumps(row["stats"]),
            "fantasy_points_ppr": row["fantasy_points_ppr"],
            "fantasy_points_half": row["fantasy_points_half"],
            "fantasy_points_std": row["fantasy_points_std"],
        }
        stat = existing.get((row["week"], player_id))
        if stat is None:
            db.add(
                FantasyPlayerStat(
                    season=season, week=row["week"], player_id=player_id, **fields
                )
            )
        else:
            for key, value in fields.items():
                setattr(stat, key, value)
        written += 1
    db.commit()
    return _finish_run(db, run, "success", rows_written=written)


def collect_nfl_stats(db: Session, season: int, build=None) -> FantasyCollectionRun:
    """Rebuild one season of the NFL analytics documents, all or nothing."""
    from app.services import fantasy_nfl_build

    run = _start_run(db, "nfl_stats", "nflverse", season)
    try:
        documents = (build or fantasy_nfl_build.build_season)(season)
    except Exception as exc:
        logger.warning("NFL stats build failed (%s): %s", season, exc)
        return _finish_run(db, run, "error", detail=str(exc))

    now = utc_now()
    db.query(FantasyNflDataset).filter(FantasyNflDataset.season == season).delete()
    db.add_all(
        FantasyNflDataset(
            season=season, kind=kind, payload=json.dumps(payload, separators=(",", ":")), updated_at=now
        )
        for kind, payload in documents.items()
    )
    db.commit()
    missing = documents["meta"]["missing"]
    return _finish_run(
        db, run, "success", rows_written=len(documents),
        detail=f"without {', '.join(missing)}" if missing else None,
    )


def _next_nfl_season(db: Session, season: int, now: datetime, in_season: bool) -> Optional[int]:
    """The one season to build this pass, if any is due.

    One per tick: the current season first, then each earlier one until all
    of NFL_STATS_SEASONS are stored. Finished seasons refresh monthly.
    """
    for year in range(season, season - NFL_STATS_SEASONS, -1):
        job = f"nfl_stats:{year}"
        if _job_due(db, job, now):
            seconds = (
                JOB_INTERVALS_SECONDS["nfl_stats"]["in_season" if in_season else "off_season"]
                if year == season else COMPLETED_SEASON_INTERVAL_SECONDS
            )
            set_meta(db, f"{_DUE_META_PREFIX}{job}", (now + timedelta(seconds=seconds)).isoformat())
            db.commit()
            return year
    return None


# ── betting (The Odds API) ──────────────────────────────────────────────
#
# Every Odds API call spends from a 500-credit/month free-tier budget. Each
# job checks the month-to-date spend (summed from the run log) against
# ODDS_API_MONTHLY_BUDGET before calling out and records a `skipped` run
# rather than overspending. Without ODDS_API_KEY the jobs skip cleanly, so
# they are safe to leave scheduled until a key is configured.


def odds_monthly_budget() -> int:
    try:
        return int(os.getenv("ODDS_API_MONTHLY_BUDGET", "450"))
    except ValueError:
        return 450


def odds_budget_remaining(db: Session) -> int:
    return odds_monthly_budget() - monthly_credits_used(db)


def _record_remaining(db: Session, client) -> None:
    if getattr(client, "last_remaining", None) is not None:
        set_meta(db, "odds_requests_remaining", str(client.last_remaining))
        db.commit()


def _match_event_to_game(db, home, away, commence, season):
    """Match an Odds API event to an ff_games row by teams + kickoff date."""
    query = db.query(FantasyGame).filter(
        FantasyGame.home_team == home, FantasyGame.away_team == away
    )
    if season:
        query = query.filter(FantasyGame.season == season)
    candidates = query.all()
    if not candidates:
        return None
    if commence:
        best, best_diff = None, None
        for game in candidates:
            if game.kickoff is None:
                continue
            diff = abs((game.kickoff - commence).total_seconds())
            if best_diff is None or diff < best_diff:
                best, best_diff = game, diff
        # Accept only if within a 3-day window of the scheduled kickoff.
        if best is not None and (best_diff is None or best_diff <= 3 * 86400):
            return best
    return candidates[0]


def _prop_player_map(db, *teams) -> Dict[str, str]:
    """Normalized-name -> player_id for players on the given teams."""
    team_list = [t for t in teams if t]
    query = db.query(FantasyPlayer.player_id, FantasyPlayer.search_name)
    if team_list:
        query = query.filter(FantasyPlayer.team.in_(team_list))
    return {name: pid for pid, name in query.all() if name}


# Every quoted season market is a skill-position total, so nothing else can be
# the subject of one.
SEASON_PROP_POSITIONS = ("QB", "RB", "WR", "TE")


def _season_prop_player_map(db) -> Dict[str, str]:
    """Normalized-name -> player_id for the skill player a season line means.

    A weekly prop arrives with the two teams playing, so `_prop_player_map`
    above can scope a name to a roster. A season total carries no game and no
    team, and the player catalog is full of shared names: it keeps retired
    players forever, so an active receiver routinely collides with somebody
    who last played in 2016, and same-name players turn up across positions
    (Alex Smith the quarterback and Alex Smith the tight end). Matching on
    name alone hands the line to whichever row was read last.

    Roster status breaks nearly all of it — only one Antonio Williams is on a
    team — so a contested name goes to the rostered player. A name still
    claimed by two rostered players is dropped instead of guessed: no line is
    better than one under the wrong player's face.
    """
    candidates: Dict[str, List[Tuple[str, Optional[str]]]] = {}
    rows = (
        db.query(FantasyPlayer.player_id, FantasyPlayer.search_name, FantasyPlayer.team)
        .filter(FantasyPlayer.position.in_(SEASON_PROP_POSITIONS))
        .all()
    )
    for player_id, name, team in rows:
        if name:
            candidates.setdefault(name, []).append((player_id, team))

    resolved: Dict[str, str] = {}
    for name, entries in candidates.items():
        if len(entries) == 1:
            resolved[name] = entries[0][0]
            continue
        rostered = [player_id for player_id, team in entries if team]
        if len(rostered) == 1:
            resolved[name] = rostered[0]
    return resolved


def collect_adp(
    db: Session, client=None, formats=None, teams: int = 10
) -> FantasyCollectionRun:
    """Snapshot average draft position from Fantasy Football Calculator.

    Formats are collected independently and pooled, on the same reasoning as
    the season-prop providers: losing one board costs that board, not the run.
    ``teams`` matches the league the draft recap grades, so the ADP is drawn
    from drafts the same size rather than rescaled from a 12-team board.
    """
    client = client or adp_client
    formats = formats or tuple(ADP_FORMATS)

    season = current_season_week(db)["season"]
    run = _start_run(db, "adp", None, season=season)
    if not season:
        return _finish_run(
            db, run, "skipped", detail="no NFL season known — run the state job first"
        )

    boards = []
    failures = []
    for fmt in formats:
        try:
            boards.append(client.get_adp(season, fmt=fmt, teams=teams))
        except Exception as exc:
            logger.warning("ADP fetch failed for %s: %s", fmt, exc)
            failures.append(f"{fmt}: {exc}")

    if not boards:
        return _finish_run(db, run, "error", detail="; ".join(failures))

    run.source = ",".join(board["meta"]["format"] for board in boards)

    players = db.query(FantasyPlayer).all()
    by_name_team = {(p.search_name, p.team): p.player_id for p in players if p.search_name}
    by_name: Dict[str, List[str]] = {}
    defenses = {}
    for player in players:
        if player.search_name:
            by_name.setdefault(player.search_name, []).append(player.player_id)
        if player.position == "DEF" and player.team:
            defenses[player.team] = player.player_id

    now = utc_now()
    written = 0
    unmatched = 0
    for board in boards:
        meta = board["meta"]
        for row in board["players"]:
            team = FANTASYPROS_TEAM_ALIASES.get(row["team"], row["team"])
            if row["position"] == "DEF":
                player_id = defenses.get(team)
            else:
                name = normalize_name(row["name"])
                player_id = by_name_team.get((name, team))
                # Fall back to a bare name match only when it is unambiguous;
                # FFC's team can lag a preseason trade by a day or two.
                if player_id is None and len(by_name.get(name, [])) == 1:
                    player_id = by_name[name][0]
            if player_id is None:
                unmatched += 1
            db.add(
                FantasyAdpSnapshot(
                    run_id=run.id,
                    season=season,
                    format=meta["format"],
                    teams=meta["teams"],
                    rounds=meta["rounds"],
                    player_id=player_id,
                    player_name_raw=row["name"],
                    provider_player_id=(
                        str(row["provider_player_id"])
                        if row["provider_player_id"] is not None
                        else None
                    ),
                    position=row["position"],
                    team=team,
                    adp=row["adp"],
                    adp_stdev=row["adp_stdev"],
                    adp_high=row["adp_high"],
                    adp_low=row["adp_low"],
                    times_drafted=row["times_drafted"],
                    bye=row["bye"],
                    total_drafts=meta["total_drafts"],
                    source_start_date=meta["start_date"],
                    source_end_date=meta["end_date"],
                    fetched_at=now,
                )
            )
            written += 1
    db.commit()

    notes = []
    if unmatched:
        notes.append(f"{unmatched} of {written} rows unmatched to a player")
    if failures:
        notes.append("lost " + "; ".join(failures))
    status = "success" if not failures else "partial"
    return _finish_run(
        db, run, status, rows_written=written, detail="; ".join(notes) or None
    )


def collect_odds_lines(db: Session, client=None, markets=GAME_MARKETS) -> FantasyCollectionRun:
    client = client or odds_client
    run = _start_run(db, "odds_lines", "the-odds-api")
    if not client.configured:
        return _finish_run(db, run, "skipped", detail="ODDS_API_KEY not set")
    cost = client.game_odds_cost(markets)
    if cost > odds_budget_remaining(db):
        return _finish_run(db, run, "skipped", detail="monthly Odds API budget exhausted")
    try:
        rows = parse_game_odds(client.get_game_odds(markets))
    except Exception as exc:
        logger.warning("Odds lines fetch failed: %s", exc)
        return _finish_run(db, run, "error", detail=str(exc))

    season = current_season_week(db)["season"]
    now = utc_now()
    matched: Dict[str, Any] = {}
    written = 0
    for row in rows:
        event_id = row["event_id"]
        if event_id not in matched:
            game = _match_event_to_game(db, row["home_team"], row["away_team"], row["commence_time"], season)
            matched[event_id] = game
            if game is not None:
                game.odds_event_id = event_id
        game = matched[event_id]
        db.add(
            FantasyOddsSnapshot(
                run_id=run.id,
                fetched_at=now,
                event_id=event_id,
                game_id=game.game_id if game else None,
                commence_time=row["commence_time"],
                home_team=row["home_team"],
                away_team=row["away_team"],
                bookmaker=row["bookmaker"],
                market=row["market"],
                outcome=row["outcome"],
                price=row["price"],
                point=row["point"],
            )
        )
        written += 1
    db.commit()
    _record_remaining(db, client)
    return _finish_run(db, run, "success", rows_written=written, credits_used=cost)


def select_featured_events(db: Session, limit: int) -> List[Dict[str, Any]]:
    """Pick featured games from the latest lines snapshot: closest spreads
    first (the games props are most interesting for)."""
    run = latest_successful_run(db, "odds_lines")
    if run is None:
        return []
    rows = db.query(FantasyOddsSnapshot).filter(FantasyOddsSnapshot.run_id == run.id).all()
    events: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        entry = events.setdefault(
            row.event_id,
            {"event_id": row.event_id, "game_id": row.game_id, "home": row.home_team, "away": row.away_team, "spread": None},
        )
        if row.market == "spreads" and row.point is not None:
            magnitude = abs(row.point)
            if entry["spread"] is None or magnitude < entry["spread"]:
                entry["spread"] = magnitude
    ordered = sorted(
        events.values(),
        key=lambda e: (e["spread"] is None, e["spread"] if e["spread"] is not None else 1e9),
    )
    return ordered[:limit]


def collect_odds_props(db: Session, client=None, limit=None, markets=PROP_MARKETS) -> FantasyCollectionRun:
    client = client or odds_client
    if limit is None:
        limit = int(os.getenv("FANTASY_FEATURED_GAMES", "4"))
    run = _start_run(db, "odds_props", "the-odds-api")
    if not client.configured:
        return _finish_run(db, run, "skipped", detail="ODDS_API_KEY not set")

    featured = select_featured_events(db, limit)
    if not featured:
        return _finish_run(db, run, "partial", detail="no featured games (run odds_lines first)")

    per_event = client.event_props_cost(markets)
    affordable = odds_budget_remaining(db) // per_event if per_event else 0
    if affordable <= 0:
        return _finish_run(db, run, "skipped", detail="monthly Odds API budget exhausted")
    featured = featured[:affordable]

    now = utc_now()
    written, credits = 0, 0
    for feat in featured:
        try:
            payload = client.get_event_props(feat["event_id"], markets)
        except Exception as exc:
            logger.warning("Odds props fetch failed for %s: %s", feat["event_id"], exc)
            continue
        credits += per_event
        name_map = _prop_player_map(db, feat["home"], feat["away"])
        for prop in parse_event_props(payload):
            player_id = name_map.get(normalize_name(prop["player_name_raw"]))
            db.add(
                FantasyPropSnapshot(
                    run_id=run.id,
                    fetched_at=now,
                    event_id=feat["event_id"],
                    game_id=feat["game_id"],
                    player_id=player_id,
                    player_name_raw=prop["player_name_raw"],
                    bookmaker=prop["bookmaker"],
                    market=prop["market"],
                    outcome=prop["outcome"],
                    price=prop["price"],
                    point=prop["point"],
                )
            )
            written += 1
    db.commit()
    _record_remaining(db, client)
    status = "success" if credits else "error"
    detail = None if credits else "all featured prop fetches failed"
    return _finish_run(db, run, status, rows_written=written, detail=detail, credits_used=credits)


def collect_odds_futures(db: Session, client=None, markets=FUTURES_MARKETS) -> FantasyCollectionRun:
    client = client or odds_client
    run = _start_run(db, "odds_futures", "the-odds-api")
    if not client.configured:
        return _finish_run(db, run, "skipped", detail="ODDS_API_KEY not set")

    per_call = client.futures_cost()
    remaining = odds_budget_remaining(db)
    now = utc_now()
    written, credits = 0, 0
    failures: List[str] = []
    for market_key in markets:
        if credits + per_call > remaining:
            break
        try:
            payload = client.get_futures(market_key)
        except Exception as exc:
            logger.warning("Odds futures fetch failed for %s: %s", market_key, exc)
            failures.append(f"{market_key}: {exc}")
            continue
        credits += per_call
        for future in parse_futures(payload):
            db.add(
                FantasyFutureSnapshot(
                    run_id=run.id,
                    fetched_at=now,
                    market_key=market_key,
                    bookmaker=future["bookmaker"],
                    outcome=future["outcome"],
                    price=future["price"],
                )
            )
            written += 1
    db.commit()
    _record_remaining(db, client)
    if credits == 0:
        # Every fetch failing is an outage, not a spent budget; saying
        # "budget exhausted" for both left the run log unable to tell them apart.
        if failures:
            return _finish_run(db, run, "error", detail="; ".join(failures)[:500])
        return _finish_run(db, run, "skipped", detail="monthly Odds API budget exhausted")
    return _finish_run(db, run, "success", rows_written=written, credits_used=credits)


def collect_season_props(
    db: Session, client=None, providers=None
) -> FantasyCollectionRun:
    """Snapshot regular-season player over/unders from every market source.

    This is an overlay on the projection consensus, not a replacement for it:
    the three providers together list a few hundred skill players against
    Sleeper's few thousand, and each parser discards anything too thinly
    quoted to trust. An empty result is therefore a normal outcome, reported
    as ``partial`` so a genuine fetch failure still stands out in the run log.

    Providers are collected independently and their rows pooled. Losing one
    is survivable and expected -- these are public endpoints nobody promised
    us -- so a failure is recorded in the run detail while the others still
    write, and only losing all of them is an error. ``client`` collects from
    exactly one provider, which is how the tests and one-off runs pin the
    source.
    """
    if client is not None:
        providers = (client,)
    elif providers is None:
        providers = SEASON_PROP_PROVIDERS

    ctx = current_season_week(db)
    season = ctx["season"]
    run = _start_run(db, "season_props", None, season=season)
    if not season:
        return _finish_run(db, run, "skipped", detail="no NFL season known — run the state job first")

    available = [provider for provider in providers if getattr(provider, "configured", False)]
    # A sportsbook takes its season-long lines down at kickoff; only the
    # exchanges keep trading them. Asking a closed book is not a failure.
    if is_in_season(ctx["season_type"]):
        available = [p for p in available if not getattr(p, "preseason_only", False)]
    if not available:
        return _finish_run(db, run, "skipped", detail="no season props provider is open")

    rows: List[Dict[str, Any]] = []
    collected: List[str] = []
    failures: List[str] = []
    for provider in available:
        name = getattr(provider, "name", type(provider).__name__)
        try:
            provider_rows = provider.collect(season)
        except Exception as exc:
            logger.warning("Season props fetch failed for %s: %s", name, exc)
            failures.append(f"{name}: {exc}")
            continue
        collected.append(name)
        rows.extend(provider_rows)

    if not collected:
        return _finish_run(db, run, "error", detail="; ".join(failures))

    # The run log names the sources that actually answered, so a board built
    # from two providers is not mistaken later for one built from three.
    run.source = ",".join(name.lower() for name in collected)

    player_map = _season_prop_player_map(db)
    now = utc_now()
    matched = 0
    for row in rows:
        player_id = player_map.get(normalize_name(row["player_name_raw"]))
        if player_id:
            matched += 1
        db.add(
            FantasySeasonPropSnapshot(
                run_id=run.id,
                fetched_at=now,
                season=season,
                player_id=player_id,
                player_name_raw=row["player_name_raw"],
                provider_player_id=row["provider_player_id"],
                bookmaker=row["bookmaker"],
                market=row["market"],
                outcome=row["outcome"],
                price=row["price"],
                point=row["point"],
                quoted_at=row.get("quoted_at"),
            )
        )
    db.commit()

    lost = "; ".join(failures)
    if not rows:
        detail = "no market cleared the quote filter"
        return _finish_run(db, run, "partial", detail=f"{detail}; {lost}" if lost else detail)
    if not matched:
        detail = "no quoted player matched a known player"
        return _finish_run(
            db, run, "partial", rows_written=len(rows),
            detail=f"{detail}; {lost}" if lost else detail,
        )
    if failures:
        return _finish_run(db, run, "partial", rows_written=len(rows), detail=lost)
    return _finish_run(db, run, "success", rows_written=len(rows))


# ── scheduling ──────────────────────────────────────────────────────────


def _job_due(db: Session, job: str, now: datetime) -> bool:
    raw = get_meta(db, f"{_DUE_META_PREFIX}{job}")
    if not raw:
        return True
    try:
        return datetime.fromisoformat(raw) <= now
    except ValueError:
        return True


def _mark_next_due(db: Session, job: str, now: datetime, in_season: bool) -> None:
    cadence = JOB_INTERVALS_SECONDS.get(job)
    if not cadence:
        return
    seconds = cadence["in_season" if in_season else "off_season"]
    set_meta(db, f"{_DUE_META_PREFIX}{job}", (now + timedelta(seconds=seconds)).isoformat())
    db.commit()


def _provider_due_job(source: str, season: int, week: int) -> str:
    """Return a context-specific timer key for an additional provider.

    Sleeper keeps the original ``projections`` timer. Additional providers
    need their own key so a newly deployed provider is collected immediately
    instead of inheriting Sleeper's potentially week-old next-due timestamp.
    Including the season/week also bootstraps every provider as soon as the
    dashboard moves to a new ranking context.
    """
    return f"projections:{source}:{season}:{week}"


def _league_due_job(job: str, season: int) -> str:
    """Per-season timer key for the league jobs.

    The league is collected for several seasons at once, and each needs its
    own next-due stamp: a completed season polls monthly while the live one
    polls every few hours.
    """
    return f"{job}:{season}"


def _mark_league_next_due(
    db: Session,
    job: str,
    season: int,
    now: datetime,
    in_season: bool,
    completed_season: bool = False,
) -> None:
    cadence = JOB_INTERVALS_SECONDS.get(job)
    if not cadence:
        return
    if completed_season:
        seconds = COMPLETED_SEASON_INTERVAL_SECONDS
    else:
        seconds = cadence["in_season" if in_season else "off_season"]
    key = f"{_DUE_META_PREFIX}{_league_due_job(job, season)}"
    set_meta(db, key, (now + timedelta(seconds=seconds)).isoformat())
    db.commit()


def _mark_draft_next_due(
    db: Session, season: int, now: datetime, in_season: bool, completed: bool
) -> None:
    """Next-due for league_draft, which has three speeds rather than two.

    A draft in progress is polled on every scheduler tick; anything else falls
    back to the ordinary league cadence. The status comes from ff_meta rather
    than a fresh fetch, so a completed draft costs nothing to stay slow.
    """
    from app.services import fantasy_league_collector

    if fantasy_league_collector.last_draft_status(db, season) == "in_progress":
        key = f"{_DUE_META_PREFIX}{_league_due_job('league_draft', season)}"
        set_meta(db, key, now.isoformat())
        db.commit()
        return
    _mark_league_next_due(db, "league_draft", season, now, in_season, completed)


def _record_roster_power(db: Session, season: int) -> None:
    """Store roster power for every completed week that can still be valued.

    See ``fantasy_league_data.backfill_roster_power``. Run on each league
    pass rather than on its own timer: it reads only local rows, and the week
    it needs to write is the one the pass just finished collecting.
    """
    from app.services import fantasy_league_data

    written = fantasy_league_data.backfill_roster_power(db, season)
    if written:
        logger.info(
            "Stored roster power for season %s weeks %s",
            season,
            sorted(written),
        )


def _in_overview_window(now: datetime) -> bool:
    weekday = now.weekday()
    if weekday == OVERVIEW_WEEKDAY:
        return now.hour >= OVERVIEW_HOUR_UTC
    return OVERVIEW_WEEKDAY < weekday <= OVERVIEW_LAST_CATCH_UP_WEEKDAY


def _write_weekly_overviews(db: Session, season: int, now: datetime) -> Optional[int]:
    """Write every team's weekly overview once per completed week.

    Returns the week written, or None when nothing was due.
    """
    if not _in_overview_window(now):
        return None
    from app.services import fantasy_ai, fantasy_league_data

    weeks = fantasy_league_data._completed_weeks(db, season)
    if not weeks:
        return None
    week = weeks[-1]
    key = f"{_OVERVIEW_META_PREFIX}{season}:{week}"
    if get_meta(db, key):
        return None
    written = fantasy_ai.generate_weekly_overviews(db, season, week)
    set_meta(db, key, now.isoformat())
    db.commit()
    logger.info("Wrote week %s overviews for %s teams", week, len(written))
    return week


def _write_week_notes(db: Session, season: int, now: datetime) -> List[int]:
    """Write every team's weekly recap for each completed week lacking one.

    Same Tuesday window as the overviews. Every completed week is checked,
    not only the newest, so a week the scheduler missed still gets its
    recaps. Returns the weeks written.
    """
    if not _in_overview_window(now):
        return []
    from app.services import fantasy_ai, fantasy_league_data

    done: List[int] = []
    for week in fantasy_league_data._completed_weeks(db, season):
        key = f"{_WEEK_NOTES_META_PREFIX}{season}:{week}"
        if get_meta(db, key):
            continue
        written = fantasy_ai.generate_week_notes(db, season, week)
        set_meta(db, key, now.isoformat())
        db.commit()
        logger.info("Wrote week %s recaps for %s teams", week, len(written))
        done.append(week)
    return done


def _write_draft_notes(db: Session, season: int, now: datetime) -> bool:
    """Write the draft recaps once, on the first Tuesday after the draft."""
    if not _in_overview_window(now):
        return False
    key = f"{_DRAFT_NOTES_META_PREFIX}{season}"
    if get_meta(db, key):
        return False
    from app.services import fantasy_ai
    from app.services.fantasy_league_draft import DraftUnavailable

    try:
        written = fantasy_ai.generate_missing_draft_notes(db, season)
    except DraftUnavailable:
        return False  # no completed draft yet; try again next tick
    set_meta(db, key, now.isoformat())
    db.commit()
    logger.info("Wrote draft recaps for %s teams", len(written))
    return True


def _mark_provider_next_due(
    db: Session, source: str, season: int, week: int, now: datetime, in_season: bool
) -> None:
    cadence = JOB_INTERVALS_SECONDS["projections"]
    seconds = cadence["in_season" if in_season else "off_season"]
    key = _provider_due_job(source, season, week)
    set_meta(db, f"{_DUE_META_PREFIX}{key}", (now + timedelta(seconds=seconds)).isoformat())
    db.commit()


def run_scheduled(db: Session, now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Run whichever jobs are due. Returns a summary per job that ran."""
    now = now or utc_now()
    summaries: List[Dict[str, Any]] = []

    # State first — it seeds season/week/season_type for everything else.
    if _job_due(db, "state", now):
        run = collect_state(db)
        summaries.append(_summary(run))
        _mark_next_due(db, "state", now, in_season=True)

    ctx = current_season_week(db)
    season, week, season_type = ctx["season"], ctx["week"], ctx["season_type"]
    in_season = is_in_season(season_type)

    if _job_due(db, "players", now):
        summaries.append(_summary(collect_players(db)))
        _mark_next_due(db, "players", now, in_season)

    if season and _job_due(db, "schedule", now):
        summaries.append(_summary(collect_schedule(db, season)))
        _mark_next_due(db, "schedule", now, in_season)

    if season and _job_due(db, "weekly_stats", now):
        summaries.append(_summary(collect_weekly_stats(db, season)))
        _mark_next_due(db, "weekly_stats", now, in_season)

    if season:
        nfl_season = _next_nfl_season(db, season, now, in_season)
        if nfl_season:
            summaries.append(_summary(collect_nfl_stats(db, nfl_season)))

    if _job_due(db, "trending", now):
        summaries.append(_summary(collect_trending(db)))
        _mark_next_due(db, "trending", now, in_season)

    # In-season: weekly projections for the current week. Offseason: Sleeper
    # publishes full-season projections for the upcoming season instead, so
    # collect those (stored as week 0) and the rankings UI shows season-long.
    proj_week = week if in_season else SEASON_LONG_WEEK
    if season and _job_due(db, "projections", now):
        proj_run = collect_projections(db, season, proj_week)
        summaries.append(_summary(proj_run))
        _mark_next_due(db, "projections", now, in_season)
        # Rankings are derived from the snapshot we just took.
        summaries.append(_summary(build_derived_rankings(db, season, proj_week)))

    # Providers added after the original Sleeper collector use independent,
    # context-specific timers. This lets them populate immediately after a
    # deploy (and on a season/week change) even when Sleeper is not yet due.
    if season:
        espn_due_job = _provider_due_job("espn", season, proj_week)
        if _job_due(db, espn_due_job, now):
            summaries.append(_summary(collect_espn_projections(db, season, proj_week)))
            _mark_provider_next_due(db, "espn", season, proj_week, now, in_season)

        if fantasypros_client.available:
            fantasypros_due_job = _provider_due_job("fantasypros", season, proj_week)
            if _job_due(db, fantasypros_due_job, now):
                summaries.append(
                    _summary(collect_fantasypros_projections(db, season, proj_week))
                )
                _mark_provider_next_due(
                    db, "fantasypros", season, proj_week, now, in_season
                )

    # Betting jobs. Season player totals and futures are live year-round;
    # game lines/props only run in-season (there are no games to price in the
    # offseason). Each provider self-skips when its API key is unset.
    if _job_due(db, "season_props", now):
        summaries.append(_summary(collect_season_props(db)))
        _mark_next_due(db, "season_props", now, in_season)
    if _job_due(db, "adp", now):
        summaries.append(_summary(collect_adp(db)))
        _mark_next_due(db, "adp", now, in_season)
    if _job_due(db, "odds_futures", now):
        summaries.append(_summary(collect_odds_futures(db)))
        _mark_next_due(db, "odds_futures", now, in_season)
    if in_season and _job_due(db, "odds_lines", now):
        summaries.append(_summary(collect_odds_lines(db)))
        _mark_next_due(db, "odds_lines", now, in_season)
    if in_season and _job_due(db, "odds_props", now):
        summaries.append(_summary(collect_odds_props(db)))
        _mark_next_due(db, "odds_props", now, in_season)

    # ESPN league hub. Imported locally to keep the dependency one-way — the
    # league collector imports the run-log helpers from this module.
    from app.services import fantasy_league_collector

    current_league = fantasy_league_collector.current_league_season(db)
    drafts_collected_this_pass = set()
    for league_season in fantasy_league_collector.league_seasons():
        due_job = _league_due_job("league_sync", league_season)
        if not _job_due(db, due_job, now):
            continue
        completed = current_league is not None and league_season < current_league
        runs = fantasy_league_collector.collect_season(db, league_season)
        summaries.extend(_summary(run) for run in runs)
        if any(run.job == "league_draft" for run in runs):
            drafts_collected_this_pass.add(league_season)
        for job in fantasy_league_collector.LEAGUE_JOBS:
            # A private season is polled on the slow cadence too: it is a
            # stable state, not something worth rechecking four times a day.
            slow = completed or runs[0].status == "skipped"
            _mark_league_next_due(db, job, league_season, now, in_season, slow)
        _mark_draft_next_due(db, league_season, now, in_season, completed)

        # What each roster is worth has to be written down as the season
        # runs. The board recomputes it live from the newest snapshot, which
        # forgets last week the moment a trade lands; the season-long line
        # needs the value that was true in the week it belongs to. Cheap and
        # idempotent — it re-stores completed weeks rather than stacking a
        # second opinion on any of them.
        if not completed:
            try:
                _record_roster_power(db, league_season)
            except Exception:
                # A derived series is never worth failing a collection over.
                logger.exception("Roster power history failed for %s", league_season)

    # The draft board gets its own trigger rather than riding the league_sync
    # tick. A draft runs for a couple of hours once a year, and a recap that
    # lands the next morning is a much worse read than one already waiting
    # when the last pick is in — so a live draft is polled every tick.
    for league_season in fantasy_league_collector.league_seasons():
        # A full league refresh above already includes this job. A live draft
        # is deliberately left due for the *next* scheduler pass, but should
        # not be fetched a second time during this one.
        if league_season in drafts_collected_this_pass:
            continue
        due_job = _league_due_job("league_draft", league_season)
        if not _job_due(db, due_job, now):
            continue
        completed = current_league is not None and league_season < current_league
        run = fantasy_league_collector.collect_league_draft(db, league_season)
        summaries.append(_summary(run))
        _mark_draft_next_due(db, league_season, now, in_season, completed)

    # The weekly team overviews and recaps, after the league pass above so
    # they read the freshest results. Nothing else writes them.
    if current_league and in_season:
        try:
            _write_weekly_overviews(db, current_league, now)
        except Exception:
            logger.exception("Weekly overviews failed for %s", current_league)
        try:
            _write_week_notes(db, current_league, now)
        except Exception:
            logger.exception("Weekly recaps failed for %s", current_league)
    # The draft is usually before week 1, so its recaps are not gated on the
    # regular season.
    if current_league:
        try:
            _write_draft_notes(db, current_league, now)
        except Exception:
            logger.exception("Draft recaps failed for %s", current_league)

    return summaries


def run_job(
    db: Session, job: str, season: Optional[int] = None
) -> FantasyCollectionRun:
    """Run a single named job on demand (admin refresh). Uses current state.

    ``season`` only applies to the league jobs and nfl_stats, which cover
    several seasons; every other job derives its season from cached state.
    """
    ctx = current_season_week(db)
    week = ctx["week"]
    league_season = season
    season = ctx["season"]
    if not is_in_season(ctx["season_type"]):
        week = SEASON_LONG_WEEK  # offseason -> season-long snapshots

    if job in ("league_sync", "league_rosters", "league_rankings", "league_draft"):
        from app.services import fantasy_league_collector

        target = league_season or fantasy_league_collector.current_league_season(db)
        if not target:
            raise ValueError("no league season configured")
        if job == "league_sync":
            return fantasy_league_collector.collect_league_sync(db, target)
        if job == "league_rosters":
            return fantasy_league_collector.collect_league_rosters(db, target)
        if job == "league_draft":
            return fantasy_league_collector.collect_league_draft(db, target)
        return fantasy_league_collector.build_league_power_rankings(db, target)

    if job == "state":
        return collect_state(db)
    if job == "players":
        return collect_players(db)
    if job == "trending":
        return collect_trending(db)
    if job == "schedule":
        if not season:
            raise ValueError("no season known — run the state job first")
        return collect_schedule(db, season)
    if job == "weekly_stats":
        if not season:
            raise ValueError("no season known — run the state job first")
        return collect_weekly_stats(db, season)
    if job == "nfl_stats":
        target = league_season or season  # any season may be asked for
        if not target:
            raise ValueError("no season known — run the state job first")
        return collect_nfl_stats(db, target)
    if job == "projections":
        if not season:
            raise ValueError("no season known — run the state job first")
        return collect_projections(db, season, week)
    if job == "projections_fantasypros":
        if not season:
            raise ValueError("no season known — run the state job first")
        return collect_fantasypros_projections(db, season, week)
    if job == "projections_espn":
        if not season:
            raise ValueError("no season known — run the state job first")
        return collect_espn_projections(db, season, week)
    if job == "rankings":
        if not season:
            raise ValueError("no season known — run the state job first")
        return build_derived_rankings(db, season, week)
    if job == "odds_lines":
        return collect_odds_lines(db)
    if job == "odds_props":
        return collect_odds_props(db)
    if job == "odds_futures":
        return collect_odds_futures(db)
    if job == "season_props":
        return collect_season_props(db)
    if job == "adp":
        return collect_adp(db)
    raise ValueError(f"unknown job: {job}")


REFRESHABLE_JOBS = (
    "state",
    "players",
    "trending",
    "schedule",
    "weekly_stats",
    "nfl_stats",
    "projections",
    "projections_fantasypros",
    "projections_espn",
    "rankings",
    "odds_lines",
    "odds_props",
    "odds_futures",
    "season_props",
    "adp",
    "league_sync",
    "league_rosters",
    "league_rankings",
    "league_draft",
)


def backfill_season(
    db: Session, season: int, weeks: Optional[Iterable[int]] = None
) -> List[Dict[str, Any]]:
    """One-time historical load: schedule + weekly actuals + per-week
    projections/rankings for a completed season (used for the 2025 offseason
    backfill so the app has real data before Week 1)."""
    weeks = list(weeks) if weeks is not None else list(range(1, 19))
    summaries = [_summary(collect_schedule(db, season)), _summary(collect_weekly_stats(db, season))]
    for week in weeks:
        summaries.append(_summary(collect_projections(db, season, week)))
        summaries.append(_summary(build_derived_rankings(db, season, week)))
    return summaries


def _summary(run: FantasyCollectionRun) -> Dict[str, Any]:
    return {
        "job": run.job,
        "season": run.season,
        "week": run.week,
        "status": run.status,
        "rows_written": run.rows_written,
        "detail": run.detail,
    }


def _as_str(value) -> Optional[str]:
    if value is None or value == "":
        return None
    return str(value)
