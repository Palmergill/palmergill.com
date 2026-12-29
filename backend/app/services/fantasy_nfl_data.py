"""Reads for the NFL analytics pages.

fantasy_nfl_build stores each season as a few JSON documents of weekly sums.
Everything here is derived from those on request: totals over a window of
weeks, rates, league ranks, and the joins between players, teams and games.
"""
import json
import threading
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.database import FantasyNflDataset
from app.services.fantasy_nfl_build import FANTASY_GROUPS, played, tidy

GROUPS = ("QB", "RB", "WR", "TE", "K", "DL", "LB", "DB")
WINDOWS = {"season": None, "last4": 4}
SCORING = ("std", "half", "ppr")
_RECEPTION = {"std": 0.0, "half": 0.5, "ppr": 1.0}

# Parsed documents, keyed by (season, kind) and dropped when a rebuild changes
# their timestamp. The players document is a few MB, so parsing it per request
# would dominate every read. Game documents are small and left uncached.
_cache: Dict[Tuple[int, str], Tuple[Any, Any]] = {}
_cache_lock = threading.Lock()


def _load(db: Session, season: int, kind: str) -> Any:
    key = (season, kind)
    stamp = (
        db.query(FantasyNflDataset.updated_at)
        .filter(FantasyNflDataset.season == season, FantasyNflDataset.kind == kind)
        .scalar()
    )
    if stamp is None:
        return None
    with _cache_lock:
        hit = _cache.get(key)
        if hit and hit[0] == stamp:
            return hit[1]
    row = db.get(FantasyNflDataset, (season, kind))
    if row is None:
        return None
    payload = json.loads(row.payload)
    if not kind.startswith("game:"):
        with _cache_lock:
            _cache[key] = (row.updated_at, payload)
    return payload


def seasons(db: Session) -> List[int]:
    rows = db.query(FantasyNflDataset.season).filter(FantasyNflDataset.kind == "meta").all()
    return sorted((row[0] for row in rows), reverse=True)


def resolve_season(db: Session, season: Optional[int]) -> Optional[int]:
    stored = seasons(db)
    if season is None:
        return stored[0] if stored else None
    return season if season in stored else None


def get_overview(db: Session) -> Dict[str, Any]:
    stored = seasons(db)
    if not stored:
        return {"seasons": [], "season": None}
    updated = (
        db.query(FantasyNflDataset.updated_at)
        .filter(FantasyNflDataset.season == stored[0], FantasyNflDataset.kind == "meta")
        .scalar()
    )
    return {
        "seasons": [{"season": s, "week": _load(db, s, "meta")["week"]} for s in stored],
        "season": stored[0],
        "updated_at": f"{updated.isoformat()}Z" if updated else None,
        "teams": {
            abbr: {k: team[k] for k in ("team", "name", "nick", "color", "color2", "logo")}
            for abbr, team in _load(db, stored[0], "teams")["teams"].items()
        },
    }


# ── arithmetic ──────────────────────────────────────────────────────────


def _ratio(top: float, bottom: float, scale: float = 1.0, places: int = 3) -> Optional[float]:
    return tidy(top / bottom * scale, places) if bottom else None


def _sum(rows: Iterable[Dict[str, Any]]) -> Dict[str, float]:
    total: Dict[str, float] = {}
    for row in rows:
        for key, value in row.items():
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                total[key] = total.get(key, 0) + value
    return total


def _in_window(weeks: List[Dict[str, Any]], window: str, last_week: int) -> List[Dict[str, Any]]:
    """Regular-season weeks inside the window."""
    size = WINDOWS[window]
    first = 0 if size is None else last_week - size + 1
    return [w for w in weeks if w["type"] == "REG" and w["w"] >= first]


def _add_ranks(rows: List[Dict[str, Any]], directions: Dict[str, int]) -> None:
    """Set row["ranks"][key], 1 being best. Equal values share a rank."""
    for row in rows:
        row["ranks"] = {}
    for key, direction in directions.items():
        values = sorted((r[key] for r in rows if r.get(key) is not None), reverse=direction > 0)
        for row in rows:
            if row.get(key) is not None:
                row["ranks"][key] = values.index(row[key]) + 1


# ── teams ───────────────────────────────────────────────────────────────


def _unit(total: Dict[str, float], prefix: str) -> Dict[str, Any]:
    """One offense's rates, or a defense's from the offenses it faced."""
    g = total.get
    rates = {
        "epa": _ratio(g("epa", 0), g("n", 0)),
        "pepa": _ratio(g("pepa", 0), g("pn", 0)),
        "repa": _ratio(g("repa", 0), g("rn", 0)),
        "succ": _ratio(g("succ", 0), g("n", 0), 100, 1),
        "ypp": _ratio(g("yds", 0), g("n", 0), 1, 2),
        "xpl": _ratio(g("xpl", 0), g("n", 0), 100, 1),
        "third": _ratio(g("c3", 0), g("n3", 0), 100, 1),
        "rz": _ratio(g("rztd", 0), g("rzd", 0), 100, 1),
        "sack": _ratio(g("sk", 0), g("db", 0), 100, 1),
        "to": tidy(g("to", 0)),
        "proe": _ratio(g("oe", 0), g("oen", 0), 1, 1),
    }
    return {f"{prefix}_{key}": value for key, value in rates.items()}


# +1: higher is better. For a defense every offensive rate flips.
_UNIT_DIRECTION = {
    "epa": 1, "pepa": 1, "repa": 1, "succ": 1, "ypp": 1, "xpl": 1, "third": 1, "rz": 1, "sack": -1, "to": -1,
}
TEAM_DIRECTIONS = {
    "ppg": 1, "papg": -1, "diff": 1, "srs": 1,
    **{f"off_{k}": v for k, v in _UNIT_DIRECTION.items()},
    **{f"def_{k}": -v for k, v in _UNIT_DIRECTION.items()},
}


def _team_rows(db: Session, season: int, window: str) -> List[Dict[str, Any]]:
    teams = _load(db, season, "teams")["teams"]
    last_week = _load(db, season, "meta")["week"]
    rows = []
    for team in teams.values():
        weeks = _in_window(team["weeks"], window, last_week)
        count = len(weeks)
        margins = [w["pf"] - w["pa"] for w in weeks]
        lined = [(w["pf"] - w["pa"]) - w["line"] for w in weeks if w["line"] is not None]
        totals = [w["pf"] + w["pa"] - w["total"] for w in weeks if w["total"] is not None]
        row = {k: team[k] for k in ("team", "name", "nick", "conf", "div", "color", "logo")}
        row.update({
            "g": count,
            "wins": sum(m > 0 for m in margins), "losses": sum(m < 0 for m in margins),
            "ties": sum(m == 0 for m in margins),
            "ats": [sum(m > 0 for m in lined), sum(m < 0 for m in lined), sum(m == 0 for m in lined)],
            "ou": [sum(t > 0 for t in totals), sum(t < 0 for t in totals), sum(t == 0 for t in totals)],
            "ppg": _ratio(sum(w["pf"] for w in weeks), count, 1, 1),
            "papg": _ratio(sum(w["pa"] for w in weeks), count, 1, 1),
            "diff": sum(margins),
            # Built from the whole schedule, so it has no last-4 version.
            "srs": team["srs"] if window == "season" else None,
        })
        row["pct"] = _ratio(row["wins"] + 0.5 * row["ties"], count)
        row.update(_unit(_sum(w["off"] for w in weeks), "off"))
        row.update(_unit(_sum(w["def"] for w in weeks), "def"))
        rows.append(row)
    _add_ranks(rows, TEAM_DIRECTIONS)
    return sorted(rows, key=lambda r: (-(r["off_epa"] or 0) + (r["def_epa"] or 0)))


def get_teams(db: Session, season: int, window: str = "season") -> Dict[str, Any]:
    return {"season": season, "window": window, "teams": _team_rows(db, season, window)}


def get_team(db: Session, season: int, abbr: str, scoring: str = "half") -> Optional[Dict[str, Any]]:
    row = next((r for r in _team_rows(db, season, "season") if r["team"] == abbr), None)
    if row is None:
        return None
    team = _load(db, season, "teams")["teams"][abbr]
    results = {w["id"]: w for w in team["weeks"]}
    schedule = []
    for game in _load(db, season, "games"):
        if abbr not in (game["home"], game["away"]):
            continue
        home = game["home"] == abbr
        entry = {
            "id": game["id"], "w": game["w"], "type": game["type"], "date": game["date"], "home": home,
            "opp": game["away"] if home else game["home"],
            "line": None if game["spread"] is None else game["spread"] * (1 if home else -1),
            "total": game["total"],
        }
        week = results.get(game["id"])
        if week:
            entry.update({
                "pf": week["pf"], "pa": week["pa"],
                "off_epa": _ratio(week["off"].get("epa", 0), week["off"].get("n", 0)),
                "def_epa": _ratio(week["def"].get("epa", 0), week["def"].get("n", 0)),
            })
        schedule.append(entry)
    roster = [
        _player_row(p, "season", _load(db, season, "meta")["week"], scoring)
        for p in _load(db, season, "players").values()
        if p["team"] == abbr and p["group"] in FANTASY_GROUPS
    ]
    roster = [r for r in roster if r and r["fpts"]]
    return {
        "season": season, "scoring": scoring, "team": row, "schedule": schedule,
        "players": sorted(roster, key=lambda r: -r["fpts"]),
        "injuries": [p for p in _injury_rows(db, season) if p["team"] == abbr],
    }


# ── players ─────────────────────────────────────────────────────────────


def _fantasy(week: Dict[str, Any], scoring: str) -> float:
    return week.get("fp", 0) + _RECEPTION[scoring] * week.get("rec", 0)


def _expected(week: Dict[str, Any], scoring: str) -> Optional[float]:
    if "xfp" not in week:
        return None
    return week["xfp"] + _RECEPTION[scoring] * (week.get("xrec") or 0)


def _is_regular(group: str, total: Dict[str, float], league_weeks: int) -> bool:
    """Enough work for rate stats to mean something and to be ranked."""
    g = total.get
    if group == "QB":  # the NFL's own passing qualifier
        return g("att", 0) >= 14 * league_weeks
    if group == "RB":
        return g("car", 0) + g("tgt", 0) >= 6 * league_weeks
    if group in ("WR", "TE"):
        return g("tgt", 0) >= (2.5 if group == "WR" else 2) * league_weeks
    if group == "K":
        return g("fga", 0) >= 0.75 * league_weeks
    return g("sn", 0) >= 25 * league_weeks


def _player_row(player: Dict[str, Any], window: str, last_week: int, scoring: str) -> Optional[Dict[str, Any]]:
    weeks = _in_window(player["weeks"], window, last_week)
    if not weeks:
        return None
    t = _sum({k: v for k, v in w.items() if k not in ("w", "snp")} for w in weeks)
    g, count, group = (lambda key: t.get(key, 0)), len(weeks), player["group"]
    shares = [w["snp"] for w in weeks if w.get("snp") is not None]
    row: Dict[str, Any] = {
        "id": player["id"], "name": player["name"], "team": player["team"],
        "pos": player["pos"], "group": group, "g": count,
        "regular": _is_regular(group, t, min(last_week, WINDOWS[window] or last_week)),
        "snap": _ratio(sum(shares), len(shares), 100, 1),
    }
    if group in FANTASY_GROUPS:
        points = sum(_fantasy(w, scoring) for w in weeks)
        # Expected points only count the weeks the model covers, and are
        # compared with the points from those same weeks.
        modelled = [(w, _expected(w, scoring)) for w in weeks if "xfp" in w]
        expected = sum(x for _, x in modelled)
        row.update({
            "fpts": tidy(points, 1), "fpg": _ratio(points, count, 1, 1),
            "xfpg": _ratio(expected, len(modelled), 1, 1),
            "fpoe": _ratio(sum(_fantasy(w, scoring) for w, _ in modelled) - expected, len(modelled), 1, 1),
            "fl": tidy(g("fl")),
        })
        for key in ("car", "ryd", "rtd", "tgt", "rec", "recyd", "rectd", "rzc", "i5c", "rzt", "ezt", "rx"):
            row[key] = tidy(g(key))
        row.update({
            "ypc": _ratio(g("ryd"), g("car"), 1, 1), "rushepa": _ratio(g("repa"), g("car"), 1, 2),
            "tds": tidy(g("rtd") + g("rectd")),
            "opp": _ratio(g("car") + g("tgt"), count, 1, 1),
        })
    if group == "QB":
        dropbacks = g("att") + g("sk")
        for key in ("cmp", "att", "pyd", "ptd", "int", "sk"):
            row[key] = tidy(g(key))
        row.update({
            "cmpp": _ratio(g("cmp"), g("att"), 100, 1), "ypa": _ratio(g("pyd"), g("att"), 1, 1),
            "adot": _ratio(g("pay"), g("att"), 1, 1), "epadb": _ratio(g("pepa"), dropbacks, 1, 2),
            "cpoe": _ratio(g("cpoe"), g("att"), 1, 1),
        })
    elif group in ("RB", "WR", "TE"):
        targets, share, air = g("tgt"), _ratio(g("tgt"), g("tt")), _ratio(g("ray"), g("ta"))
        row.update({
            "ts": _ratio(g("tgt"), g("tt"), 100, 1), "ays": _ratio(g("ray"), g("ta"), 100, 1),
            "wopr": tidy(1.5 * share + 0.7 * air, 2) if share is not None and air is not None else None,
            "catch": _ratio(g("rec"), targets, 100, 1), "ypr": _ratio(g("recyd"), g("rec"), 1, 1),
            "ypt": _ratio(g("recyd"), targets, 1, 1), "tadot": _ratio(g("ray"), targets, 1, 1),
            "yacr": _ratio(g("yac"), g("rec"), 1, 1), "recepa": _ratio(g("recepa"), targets, 1, 2),
        })
    elif group == "K":
        for key in ("fgm", "fga", "xpm", "xpa"):
            row[key] = tidy(g(key))
        row.update({"fgp": _ratio(g("fgm"), g("fga"), 100, 1), "fg50": tidy(g("fg50") + g("fg60")),
                    "kpts": tidy(3 * g("fgm") + g("xpm"))})
    elif group != "QB":
        for key in ("sn", "tkl", "solo", "tfl", "dsk", "qbh", "dint", "pd", "ff", "dtd"):
            row[key] = tidy(g(key))
    if window == "season":  # published as season totals only
        row.update(player["adv"])
    return row


# What a player's page ranks him on within his position, best first.
PLAYER_DIRECTIONS = {
    "QB": {"fpg": 1, "epadb": 1, "cpoe": 1, "qbr": 1, "ypa": 1, "pyd": 1, "ptd": 1, "int": -1, "adot": 1,
           "press": -1, "bad": -1, "ryd": 1},
    "RB": {"fpg": 1, "xfpg": 1, "opp": 1, "snap": 1, "ryd": 1, "ypc": 1, "rushepa": 1, "ryoe": 1, "yaco": 1,
           "rzc": 1, "ts": 1, "recyd": 1},
    "WR": {"fpg": 1, "xfpg": 1, "ts": 1, "ays": 1, "wopr": 1, "snap": 1, "recyd": 1, "ypt": 1, "recepa": 1,
           "sep": 1, "yacoe": 1, "rzt": 1, "dropp": -1},
    "K": {"kpts": 1, "fgm": 1, "fgp": 1, "fg50": 1},
    "DL": {"dsk": 1, "qbh": 1, "prss": 1, "tfl": 1, "tkl": 1, "snap": 1, "miss": -1},
    "DB": {"tkl": 1, "dint": 1, "pd": 1, "ff": 1, "tfl": 1, "snap": 1, "miss": -1},
}
PLAYER_DIRECTIONS["TE"] = PLAYER_DIRECTIONS["WR"]
PLAYER_DIRECTIONS["LB"] = {**PLAYER_DIRECTIONS["DL"], "dint": 1, "pd": 1}


def _group_rows(db: Session, season: int, group: str, window: str, scoring: str) -> List[Dict[str, Any]]:
    last_week = _load(db, season, "meta")["week"]
    rows = (
        _player_row(p, window, last_week, scoring)
        for p in _load(db, season, "players").values() if p["group"] == group
    )
    return [row for row in rows if row]


def get_players(db: Session, season: int, group: str, window: str = "season", scoring: str = "half") -> Dict[str, Any]:
    return {
        "season": season, "group": group, "window": window, "scoring": scoring,
        "players": _group_rows(db, season, group, window, scoring),
    }


def search_players(db: Session, season: int, query: str, limit: int = 8) -> List[Dict[str, Any]]:
    wanted = query.casefold().strip()
    if len(wanted) < 2:
        return []
    found = []
    for player in _load(db, season, "players").values():
        name = player["name"].casefold()
        if wanted in name:
            starts = name.startswith(wanted) or any(part.startswith(wanted) for part in name.split())
            fantasy = player["group"] in FANTASY_GROUPS
            found.append(((not starts, not fantasy, -len(player["weeks"]), name), player))
    return [
        {k: p[k] for k in ("id", "name", "team", "pos")}
        for _, p in sorted(found, key=lambda item: item[0])[:limit]
    ]


def _find_player(players: Dict[str, Any], player_id: str) -> Optional[Dict[str, Any]]:
    """By GSIS id, or by another site's: "sleeper:9488", "espn:4430878"."""
    source, _, other = player_id.partition(":")
    if source in ("sleeper", "espn") and other:
        return next((p for p in players.values() if p[source] == other), None)
    return players.get(player_id)


def get_player(db: Session, season: int, player_id: str, scoring: str = "half") -> Optional[Dict[str, Any]]:
    player = _find_player(_load(db, season, "players"), player_id)
    if player is None:
        return None
    group = player["group"]
    rows = _group_rows(db, season, group, "season", scoring)
    row = next((r for r in rows if r["id"] == player["id"]), None)
    ranked = [r for r in rows if r["regular"]]
    _add_ranks(ranked, PLAYER_DIRECTIONS[group])

    log = []
    for week in player["weeks"]:
        entry = {k: v for k, v in week.items() if k not in ("fp", "xfp", "xrec", "tt", "ta", "cpoe")}
        if group in FANTASY_GROUPS:
            entry["fpts"] = tidy(_fantasy(week, scoring), 1)
            entry["xfpts"] = tidy(_expected(week, scoring), 1)
            entry["ts"] = _ratio(week.get("tgt", 0), week.get("tt", 0), 100, 1)
        log.append(entry)

    allowed = _allowed_table(db, season, "season", scoring) if group in FANTASY_GROUPS else {}
    upcoming = []
    for game in _load(db, season, "games"):
        if played(game) or player["team"] not in (game["home"], game["away"]):
            continue
        home = game["home"] == player["team"]
        opponent = game["away"] if home else game["home"]
        faced = allowed.get(opponent, {}).get(group)
        upcoming.append({
            "w": game["w"], "id": game["id"], "date": game["date"], "home": home, "opp": opponent,
            "allowed": faced["avg"] if faced else None, "rank": faced["rank"] if faced else None,
        })
    injury = next((p for p in _load(db, season, "injuries")["players"] if p["id"] == player["id"]), None)
    return {
        "season": season, "scoring": scoring,
        "player": {k: player[k] for k in ("id", "name", "team", "pos", "group", "photo", "bio")},
        "stats": {k: v for k, v in (row or {}).items() if k != "ranks"},
        "ranks": (row or {}).get("ranks", {}), "ranked": len(ranked),
        "log": log, "upcoming": upcoming[:4], "injury": injury,
    }


# ── matchups ────────────────────────────────────────────────────────────


def _allowed_table(db: Session, season: int, window: str, scoring: str) -> Dict[str, Any]:
    """Fantasy points per game each defense allows by position. Rank 1 allows
    the most, so a low number is a good matchup."""
    document = _load(db, season, "teams")
    last_week = _load(db, season, "meta")["week"]
    table: Dict[str, Any] = {}
    for abbr, team in document["teams"].items():
        weeks = _in_window(team["weeks"], window, last_week)
        table[abbr] = {}
        for group in FANTASY_GROUPS:
            cells = document["allowed"].get(abbr, {}).get(group, {})
            points = sum(
                cells[str(w["w"])][0] + _RECEPTION[scoring] * cells[str(w["w"])][1]
                for w in weeks if str(w["w"]) in cells
            )
            table[abbr][group] = {"avg": _ratio(points, len(weeks), 1, 1), "rank": None}
    for group in FANTASY_GROUPS:
        values = sorted((r[group]["avg"] for r in table.values() if r[group]["avg"] is not None), reverse=True)
        for row in table.values():
            if row[group]["avg"] is not None:
                row[group]["rank"] = values.index(row[group]["avg"]) + 1
    return table


def current_week(games: List[Dict[str, Any]]) -> Optional[int]:
    """The first week with a game still to play, else the last one played."""
    waiting = [g["w"] for g in games if not played(g)]
    return min(waiting) if waiting else max((g["w"] for g in games), default=None)


def get_matchups(db: Session, season: int, window: str = "season", scoring: str = "half") -> Dict[str, Any]:
    games = _load(db, season, "games")
    week = current_week(games)
    upcoming = {}
    for game in games:
        if game["w"] == week and not played(game):
            upcoming[game["home"]], upcoming[game["away"]] = game["away"], game["home"]
    return {
        "season": season, "window": window, "scoring": scoring, "week": week,
        "defenses": [
            {"team": abbr, "next": upcoming.get(abbr), "allowed": row}
            for abbr, row in sorted(_allowed_table(db, season, window, scoring).items())
        ],
    }


# ── games ───────────────────────────────────────────────────────────────


def _implied(game: Dict[str, Any]) -> Tuple[Optional[float], Optional[float]]:
    if game["spread"] is None or game["total"] is None:
        return None, None
    return tidy((game["total"] + game["spread"]) / 2, 1), tidy((game["total"] - game["spread"]) / 2, 1)


def get_games(db: Session, season: int, week: Optional[int] = None) -> Dict[str, Any]:
    games = _load(db, season, "games")
    week = week or current_week(games)
    rows = {r["team"]: r for r in _team_rows(db, season, "season")}

    def side(team: str) -> Dict[str, Any]:
        row = rows.get(team, {})
        return {
            "team": team, "record": [row.get("wins"), row.get("losses"), row.get("ties")],
            "off_epa": row.get("off_epa"), "def_epa": row.get("def_epa"),
            "ranks": {k: row.get("ranks", {}).get(k) for k in ("off_pepa", "off_repa", "def_pepa", "def_repa")},
        }

    listed = []
    for game in games:
        if game["w"] != week:
            continue
        home, away = _implied(game)
        listed.append({
            **game, "home": side(game["home"]), "away": side(game["away"]),
            "implied_home": home, "implied_away": away,
        })
    return {
        "season": season, "week": week,
        "weeks": [
            {"w": w, "type": next(g["type"] for g in games if g["w"] == w)}
            for w in sorted({g["w"] for g in games})
        ],
        "games": sorted(listed, key=lambda g: (g["date"] or "", g["time"] or "")),
    }


def get_game(db: Session, game_id: str, scoring: str = "half") -> Optional[Dict[str, Any]]:
    season = int(game_id[:4]) if game_id[:4].isdigit() else None
    if resolve_season(db, season) is None or season is None:
        return None
    game = next((g for g in _load(db, season, "games") if g["id"] == game_id), None)
    if game is None:
        return None
    detail = _load(db, season, f"game:{game_id}") or {"flow": [], "plays": []}
    teams = _load(db, season, "teams")["teams"]
    box = {}
    for abbr in (game["away"], game["home"]):
        week = next((w for w in teams[abbr]["weeks"] if w["id"] == game_id), None)
        if week:
            off = week["off"]
            box[abbr] = {
                **{k[4:]: v for k, v in _unit(off, "off").items()},
                "plays": off.get("n", 0), "yards": off.get("yds", 0),
                "thirds": [off.get("c3", 0), off.get("n3", 0)], "sacks": off.get("sk", 0),
            }
    leaders = []
    for player in _load(db, season, "players").values():
        week = next((w for w in player["weeks"] if w["id"] == game_id), None)
        if week and player["group"] in FANTASY_GROUPS:
            leaders.append({
                "id": player["id"], "name": player["name"], "pos": player["pos"], "team": week["team"],
                "fpts": tidy(_fantasy(week, scoring), 1),
                **{k: week.get(k, 0) for k in ("cmp", "att", "pyd", "ptd", "int", "car", "ryd", "rtd", "tgt", "rec", "recyd", "rectd")},
            })
    leaders.sort(key=lambda p: -p["fpts"])
    home, away = _implied(game)
    return {
        "season": season, "scoring": scoring, "game": {**game, "implied_home": home, "implied_away": away},
        "box": box, "flow": detail["flow"], "plays": detail["plays"], "leaders": leaders[:12],
    }


def _injury_rows(db: Session, season: int) -> List[Dict[str, Any]]:
    """The latest reports, heaviest recent workloads first."""
    report = _load(db, season, "injuries")
    players = _load(db, season, "players")
    listed = []
    for entry in report["players"]:
        player = players.get(entry["id"] or "")
        shares = [w["snp"] for w in player["weeks"][-4:] if w.get("snp") is not None] if player else []
        listed.append({
            **entry, "known": bool(player), "group": player["group"] if player else None,
            "snap": _ratio(sum(shares), len(shares), 100, 0),
        })
    listed.sort(key=lambda p: (-(p["snap"] or 0), p["name"]))
    return listed


def get_injuries(db: Session, season: int) -> Dict[str, Any]:
    return {
        "season": season, "week": _load(db, season, "injuries")["week"], "players": _injury_rows(db, season),
    }
