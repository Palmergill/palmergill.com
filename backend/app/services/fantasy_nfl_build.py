"""Builds the NFL analytics documents behind /fantasy/nfl/ from nflverse.

nflverse (https://nflverse.com) publishes the season as CSV files: weekly
player and team stats, play-by-play with expected points and win probability,
snap counts, Next Gen Stats, Pro Football Reference charting, injuries,
rosters and the schedule. Expected fantasy points come from ffverse's
ffopportunity. This module downloads one season of them, joins them on GSIS
id, and reduces them to a few JSON documents the API can serve directly.

Play-by-play is ~85MB unpacked, so it is streamed row by row and only sums
are kept. The csv module is used throughout, as elsewhere in the backend.

Weekly numbers are stored as sums (EPA total and play count, never EPA per
play), so any window of weeks can be added up correctly later.

Licences: nflverse data is CC BY 4.0; ffopportunity is CC BY-SA 4.0. Both are
credited in the page footer.
"""
import csv
import gzip
import io
import logging
import os
import urllib.error
import urllib.request
from collections import defaultdict
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional

logger = logging.getLogger(__name__)

_RELEASES = "https://github.com/nflverse/nflverse-data/releases/download"
SOURCES = {
    "games": "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv",
    "stats": _RELEASES + "/stats_player/stats_player_week_{season}.csv.gz",
    "pbp": _RELEASES + "/pbp/play_by_play_{season}.csv.gz",
    "teams": _RELEASES + "/teams/teams_colors_logos.csv.gz",
    "rosters": _RELEASES + "/rosters/roster_{season}.csv.gz",
    "snaps": _RELEASES + "/snap_counts/snap_counts_{season}.csv.gz",
    "injuries": _RELEASES + "/injuries/injuries_{season}.csv.gz",
    "ngs_passing": _RELEASES + "/nextgen_stats/ngs_passing.csv.gz",
    "ngs_rushing": _RELEASES + "/nextgen_stats/ngs_rushing.csv.gz",
    "ngs_receiving": _RELEASES + "/nextgen_stats/ngs_receiving.csv.gz",
    "pfr_pass": _RELEASES + "/pfr_advstats/advstats_season_pass.csv.gz",
    "pfr_rush": _RELEASES + "/pfr_advstats/advstats_season_rush.csv.gz",
    "pfr_rec": _RELEASES + "/pfr_advstats/advstats_season_rec.csv.gz",
    "pfr_def": _RELEASES + "/pfr_advstats/advstats_season_def.csv.gz",
    "qbr": _RELEASES + "/espn_data/qbr_season_level.csv.gz",
    "expected": "https://github.com/ffverse/ffopportunity/releases/download/latest-data/ep_weekly_{season}.csv",
}
# Without these there is nothing to show. The rest each add columns, so one
# going missing costs those columns and is recorded in the "meta" document.
REQUIRED = ("games", "stats", "pbp", "teams")

GROUPS = {
    "QB": "QB", "RB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "K": "K",
    "DE": "DL", "DT": "DL", "NT": "DL", "DL": "DL", "EDGE": "DL",
    "LB": "LB", "OLB": "LB", "ILB": "LB", "MLB": "LB",
    "CB": "DB", "S": "DB", "SAF": "DB", "FS": "DB", "SS": "DB", "DB": "DB",
}
FANTASY_GROUPS = ("QB", "RB", "WR", "TE")

# nflverse column -> the short key stored per player-week.
_OFFENSE = {
    "completions": "cmp", "attempts": "att", "passing_yards": "pyd", "passing_tds": "ptd",
    "passing_interceptions": "int", "sacks_suffered": "sk", "passing_air_yards": "pay",
    "passing_epa": "pepa", "carries": "car", "rushing_yards": "ryd", "rushing_tds": "rtd",
    "rushing_epa": "repa", "rushing_first_downs": "r1d", "rushing_12": "rx",
    "targets": "tgt", "receptions": "rec", "receiving_yards": "recyd",
    "receiving_tds": "rectd", "receiving_air_yards": "ray",
    "receiving_yards_after_catch": "yac", "receiving_epa": "recepa",
    "receiving_first_downs": "rec1d", "fumbles_lost_total": "fl", "fantasy_points": "fp",
}
_KICKING = {
    "fg_made": "fgm", "fg_att": "fga", "fg_made_50_59": "fg50", "fg_made_60_": "fg60",
    "pat_made": "xpm", "pat_att": "xpa",
}
_DEFENSE = {
    "def_tackles_solo": "solo", "def_tackles_for_loss": "tfl", "def_sacks": "dsk",
    "def_qb_hits": "qbh", "def_interceptions": "dint", "def_pass_defended": "pd",
    "def_fumbles_forced": "ff", "def_tds": "dtd",
}


class NflBuildError(Exception):
    """A file the page cannot do without was missing or unreadable."""


def num(value: Any) -> Optional[float]:
    if value in (None, "", "NA", "NaN"):
        return None
    try:
        return float(value)
    except ValueError:
        return None


def val(value: Any) -> float:
    return num(value) or 0.0


def tidy(value: Optional[float], places: int = 3) -> Any:
    if value is None:
        return None
    rounded = round(value, places)
    return int(rounded) if rounded == int(rounded) else rounded


def fetch_rows(url: str) -> Iterator[Dict[str, str]]:
    """Download a CSV (gzipped or not) and iterate its rows."""
    request = urllib.request.Request(url, headers={"User-Agent": "palmergill-fantasy/1.0"})
    timeout = float(os.getenv("NFLVERSE_TIMEOUT_SECONDS", "60"))
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
    except urllib.error.HTTPError as exc:
        raise NflBuildError(f"HTTP {exc.code} for {url}") from exc
    except OSError as exc:
        raise NflBuildError(f"Could not download {url}: {exc}") from exc
    raw: Any = io.BytesIO(body)
    if url.endswith(".gz"):
        raw = gzip.GzipFile(fileobj=raw)
    return csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))


# ── play-by-play ────────────────────────────────────────────────────────


def _elapsed(row: Dict[str, str]) -> Optional[int]:
    left, quarter = num(row.get("game_seconds_remaining")), int(val(row.get("qtr")))
    if left is None or not quarter:
        return None
    if quarter <= 4:
        return int(3600 - left)
    period = 600 if row.get("season_type") == "REG" else 900
    return int(3600 + (quarter - 5) * period + max(0, period - left))


def read_plays(rows: Iterable[Dict[str, str]]) -> Dict[str, Any]:
    """Reduce play-by-play to team-game sums, player usage, and game flow."""
    teams: Dict[tuple, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    usage: Dict[tuple, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    flow: Dict[str, List[List[float]]] = defaultdict(list)
    plays: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    drives: Dict[tuple, bool] = {}

    for row in rows:
        game = row.get("game_id") or ""
        offense = row.get("posteam") or ""
        elapsed, home_wp = _elapsed(row), num(row.get("home_wp"))
        if elapsed is not None and home_wp is not None:
            line, wp = flow[game], round(home_wp, 3)
            if not line or line[-1][1] != wp:
                line.append([elapsed, wp])
        wpa = num(row.get("wpa"))
        if wpa is not None and abs(wpa) >= 0.05 and offense:
            plays[game].append({
                "t": elapsed, "q": int(val(row.get("qtr"))), "clock": row.get("time"),
                "team": offense, "desc": row.get("desc"), "wpa": round(wpa, 3),
                "epa": tidy(num(row.get("epa")), 2),
                "home": int(val(row.get("total_home_score"))),
                "away": int(val(row.get("total_away_score"))),
            })

        is_pass, is_rush = row.get("pass") == "1", row.get("rush") == "1"
        epa = num(row.get("epa"))
        # A scrimmage play: no kneels, spikes, kicks, or two-point tries.
        if not offense or epa is None or not row.get("down") or not (is_pass or is_rush):
            continue
        t, yards = teams[(game, offense)], val(row.get("yards_gained"))
        kind = "p" if is_pass else "r"
        t["n"] += 1
        t["epa"] += epa
        t["succ"] += val(row.get("success"))
        t["yds"] += yards
        t[kind + "n"] += 1
        t[kind + "epa"] += epa
        t[kind + "succ"] += val(row.get("success"))
        t["xpl"] += yards >= (16 if is_pass else 12)
        t["db"] += val(row.get("qb_dropback"))
        t["sk"] += val(row.get("sack"))
        t["to"] += val(row.get("interception")) or val(row.get("fumble_lost"))
        t["c3"] += val(row.get("third_down_converted"))
        t["n3"] += val(row.get("third_down_converted")) + val(row.get("third_down_failed"))
        over = num(row.get("pass_oe"))
        if over is not None:
            t["oe"] += over
            t["oen"] += 1
        if row.get("drive_inside20") == "1":
            drives[(game, offense, row.get("fixed_drive"))] = row.get("fixed_drive_result") == "Touchdown"

        # Field position usage. no_play rows are penalties that wiped the down.
        spot = num(row.get("yardline_100"))
        if spot is None or row.get("play_type") not in ("pass", "run"):
            continue
        target, rusher = row.get("receiver_player_id"), row.get("rusher_player_id")
        if is_pass and target:
            u, air = usage[(game, target)], num(row.get("air_yards"))
            u["rzt"] += spot <= 20
            u["ezt"] += air is not None and air >= spot
        if is_rush and rusher:
            u = usage[(game, rusher)]
            u["rzc"] += spot <= 20
            u["i5c"] += spot <= 5

    for (game, offense, _), scored in drives.items():
        teams[(game, offense)]["rzd"] += 1
        teams[(game, offense)]["rztd"] += scored
    top = {
        game: sorted(sorted(rows_, key=lambda p: -abs(p["wpa"]))[:8], key=lambda p: p["t"] or 0)
        for game, rows_ in plays.items()
    }
    return {"teams": teams, "usage": usage, "flow": flow, "plays": top}


# ── schedule and team results ───────────────────────────────────────────


def read_games(rows: Iterable[Dict[str, str]], season: int) -> List[Dict[str, Any]]:
    games = []
    for row in rows:
        if row.get("season") != str(season):
            continue
        games.append({
            "id": row["game_id"], "w": int(val(row["week"])), "type": row.get("game_type"),
            "date": row.get("gameday"), "time": row.get("gametime"),
            "home": row["home_team"], "away": row["away_team"],
            "hs": tidy(num(row.get("home_score"))), "as": tidy(num(row.get("away_score"))),
            # Positive: the home team is favoured by that many.
            "spread": tidy(num(row.get("spread_line"))), "total": tidy(num(row.get("total_line"))),
            "ot": row.get("overtime") == "1", "roof": row.get("roof"),
            "temp": tidy(num(row.get("temp"))), "wind": tidy(num(row.get("wind"))),
            "stadium": row.get("stadium"), "home_qb": row.get("home_qb_name"),
            "away_qb": row.get("away_qb_name"),
        })
    return games


def played(game: Dict[str, Any]) -> bool:
    return game["hs"] is not None and game["as"] is not None


def simple_ratings(games: List[Dict[str, Any]]) -> Dict[str, float]:
    """Simple Rating System: average margin plus average opponent rating."""
    margins, foes = defaultdict(list), defaultdict(list)
    for game in games:
        if game["type"] != "REG" or not played(game):
            continue
        margin = game["hs"] - game["as"]
        for team, foe, value in ((game["home"], game["away"], margin), (game["away"], game["home"], -margin)):
            margins[team].append(value)
            foes[team].append(foe)
    rating = {team: 0.0 for team in margins}
    for _ in range(400):
        # Damped, because a two-team schedule loop would otherwise oscillate.
        updated = {
            team: 0.5 * rating[team]
            + 0.5 * (sum(margins[team]) + sum(rating[f] for f in foes[team])) / len(margins[team])
            for team in margins
        }
        middle = sum(updated.values()) / len(updated)
        rating = {team: value - middle for team, value in updated.items()}
    return {team: round(value, 1) for team, value in rating.items()}


def build_teams(
    info: Iterable[Dict[str, str]], games: List[Dict[str, Any]], team_plays: Dict[tuple, Dict[str, float]]
) -> Dict[str, Any]:
    current = {g["home"] for g in games} | {g["away"] for g in games}
    ratings = simple_ratings(games)
    out: Dict[str, Any] = {}
    for row in info:
        abbr = row["team_abbr"]
        if abbr in current:
            out[abbr] = {
                "team": abbr, "name": row["team_name"], "nick": row["team_nick"],
                "conf": row["team_conf"], "div": row["team_division"],
                "color": row["team_color"], "color2": row["team_color2"],
                "logo": row["team_logo_espn"], "srs": ratings.get(abbr), "weeks": [],
            }
    for game in games:
        if not played(game):
            continue
        for team, foe, pf, pa, home in (
            (game["home"], game["away"], game["hs"], game["as"], True),
            (game["away"], game["home"], game["as"], game["hs"], False),
        ):
            if team not in out:
                continue
            line = None if game["spread"] is None else (game["spread"] if home else -game["spread"])
            out[team]["weeks"].append({
                "w": game["w"], "type": game["type"], "id": game["id"], "opp": foe, "home": home,
                "pf": pf, "pa": pa, "line": line, "total": game["total"],
                "off": {k: tidy(v) for k, v in team_plays.get((game["id"], team), {}).items()},
                "def": {k: tidy(v) for k, v in team_plays.get((game["id"], foe), {}).items()},
            })
    for team in out.values():
        team["weeks"].sort(key=lambda w: w["w"])
    return out


# ── players ─────────────────────────────────────────────────────────────


def _pick(row: Dict[str, str], columns: Dict[str, str]) -> Dict[str, Any]:
    picked = {short: num(row.get(name)) for name, short in columns.items()}
    return {key: tidy(value) for key, value in picked.items() if value}


def build_players(season: int, src: Dict[str, List[Dict[str, str]]], usage: Dict[tuple, Dict[str, float]]) -> Dict[str, Any]:
    roster = {r["gsis_id"]: r for r in src.get("rosters", []) if r.get("gsis_id")}
    by_pfr = {r["pfr_id"]: gsis for gsis, r in roster.items() if r.get("pfr_id")}

    # A player's share is of his team's targets in the games he played.
    team_targets: Dict[tuple, float] = defaultdict(float)
    team_air: Dict[tuple, float] = defaultdict(float)
    for row in src["stats"]:
        key = (row["game_id"], row["team"])
        team_targets[key] += val(row.get("targets"))
        team_air[key] += val(row.get("receiving_air_yards"))

    snaps = {
        (row["game_id"], by_pfr.get(row["pfr_player_id"])): row for row in src.get("snaps", [])
    }
    expected = {
        (row["game_id"], row["player_id"]): row
        for row in src.get("expected", []) if row.get("player_id")
    }

    players: Dict[str, Any] = {}
    for row in src["stats"]:
        gsis, group = row.get("player_id"), GROUPS.get(row.get("position") or "")
        if not gsis or not group:
            continue
        game = row["game_id"]
        week: Dict[str, Any] = {
            "w": int(val(row["week"])), "type": "REG" if row["season_type"] == "REG" else "POST",
            "id": game, "team": row["team"], "opp": row["opponent_team"],
        }
        if group in FANTASY_GROUPS:
            week.update(_pick(row, _OFFENSE))
            cpoe = num(row.get("passing_cpoe"))
            if cpoe is not None and week.get("att"):
                week["cpoe"] = tidy(cpoe * week["att"])  # a sum, like the rest
            week["tt"] = tidy(team_targets[(game, row["team"])])
            week["ta"] = tidy(team_air[(game, row["team"])])
            week.update({k: int(v) for k, v in usage.get((game, gsis), {}).items() if v})
            exp = expected.get((game, gsis))
            if exp:
                # Published in full PPR; expected catches convert it.
                points, catches = val(exp.get("total_fantasy_points_exp")), val(exp.get("receptions_exp"))
                week["xfp"], week["xrec"] = tidy(points - catches), tidy(catches)
        elif group == "K":
            week.update(_pick(row, _KICKING))
        else:
            week.update(_pick(row, _DEFENSE))
            # The NFL's combined tackles: verified against PFR's totals.
            tackles = sum(val(row.get(c)) for c in ("def_tackles_solo", "def_tackles_with_assist", "def_tackle_assists"))
            if tackles:
                week["tkl"] = tidy(tackles)
        snap = snaps.get((game, gsis))
        if snap:
            side = "defense" if group in ("DL", "LB", "DB") else "offense"
            week["sn"], week["snp"] = int(val(snap[side + "_snaps"])), tidy(num(snap[side + "_pct"]))

        player = players.get(gsis)
        if player is None:
            bio = roster.get(gsis, {})
            player = players[gsis] = {
                "id": gsis, "name": row["player_display_name"], "pos": row["position"], "group": group,
                "photo": row.get("headshot_url") or bio.get("headshot_url") or None,
                "sleeper": bio.get("sleeper_id") or None, "espn": bio.get("espn_id") or None,
                "bio": {
                    "born": bio.get("birth_date") or None, "height": tidy(num(bio.get("height"))),
                    "weight": tidy(num(bio.get("weight"))), "college": bio.get("college") or None,
                    "number": bio.get("jersey_number") or None, "status": bio.get("status") or None,
                    "draft_club": bio.get("draft_club") or None,
                    "draft_number": tidy(num(bio.get("draft_number"))),
                    "rookie_year": tidy(num(bio.get("rookie_year"))),
                },
                "adv": {}, "weeks": [],
            }
        player["weeks"].append(week)
    for player in players.values():
        player["weeks"].sort(key=lambda w: w["w"])
        player["team"] = player["weeks"][-1]["team"]

    _attach_season_stats(season, src, players, by_pfr)
    return players


# Season-long tracking and charting numbers: (source, id column, id is PFR's,
# position groups it describes, {column: key}). The groups keep a receiver's
# one trick-play pass from giving him a pressure rate.
_SEASON_FIELDS = (
    ("ngs_passing", "player_gsis_id", False, ("QB",), {"avg_time_to_throw": "ttt", "aggressiveness": "agg"}),
    ("ngs_rushing", "player_gsis_id", False, ("QB", "RB"), {
        "rush_yards_over_expected_per_att": "ryoe", "percent_attempts_gte_eight_defenders": "box8",
    }),
    ("ngs_receiving", "player_gsis_id", False, ("RB", "WR", "TE"), {
        "avg_separation": "sep", "avg_cushion": "cush", "avg_yac_above_expectation": "yacoe",
    }),
    ("pfr_pass", "pfr_id", True, ("QB",), {"pressure_pct": "press", "bad_throw_pct": "bad", "on_tgt_pct": "ontgt"}),
    ("pfr_rush", "pfr_id", True, ("RB",), {"ybc_att": "ybc", "yac_att": "yaco", "brk_tkl": "brk"}),
    ("pfr_rec", "pfr_id", True, ("RB", "WR", "TE"), {"drop": "drop", "drop_percent": "dropp"}),
    ("pfr_def", "pfr_id", True, ("DL", "LB", "DB"), {"prss": "prss", "m_tkl_percent": "miss"}),
    ("qbr", "gsis_id", False, ("QB",), {"qbr_total": "qbr"}),
)
_FRACTIONS = {"dropp", "miss"}


def _attach_season_stats(season, src, players, by_pfr) -> None:
    for source, id_column, is_pfr, groups, columns in _SEASON_FIELDS:
        for row in src.get(source, []):
            if row.get("season") != str(season):
                continue
            # Next Gen Stats marks its season totals as week 0.
            if source.startswith("ngs_") and (row.get("week") != "0" or row.get("season_type") != "REG"):
                continue
            if source == "qbr" and row.get("season_type") != "Regular":
                continue
            key = row.get(id_column)
            player = players.get(by_pfr.get(key) if is_pfr else key)
            if not player or player["group"] not in groups:
                continue
            for column, short in columns.items():
                value = num(row.get(column))
                if value is not None:
                    player["adv"][short] = tidy(value * 100 if short in _FRACTIONS else value, 2)


def points_allowed(players: Dict[str, Any]) -> Dict[str, Any]:
    """Fantasy points each defense gave up, by position and week."""
    allowed: Dict[str, Any] = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0.0, 0.0])))
    for player in players.values():
        if player["group"] not in FANTASY_GROUPS:
            continue
        for week in player["weeks"]:
            if week["type"] == "REG":
                cell = allowed[week["opp"]][player["group"]][str(week["w"])]
                cell[0] += week.get("fp", 0)
                cell[1] += week.get("rec", 0)
    return {
        team: {pos: {w: [round(a, 2), b] for w, (a, b) in weeks.items()} for pos, weeks in groups.items()}
        for team, groups in allowed.items()
    }


def build_injuries(rows: List[Dict[str, str]]) -> Dict[str, Any]:
    """Each team's latest report, without players who practised in full.

    By team rather than by week: a Thursday game's report is out days before
    the rest of the league's.
    """
    if not rows:
        return {"week": None, "players": []}
    latest: Dict[str, int] = {}
    for row in rows:
        latest[row["team"]] = max(latest.get(row["team"], 0), int(val(row["week"])))
    listed = []
    for row in rows:
        practice = (row.get("practice_status") or "").lower()
        level = "DNP" if practice.startswith("did not") else "Limited" if practice.startswith("limited") else "Full" if practice.startswith("full") else None
        if int(val(row["week"])) != latest[row["team"]] or not (row.get("report_status") or level in ("DNP", "Limited")):
            continue
        listed.append({
            "id": row.get("gsis_id") or None, "name": row["full_name"], "team": row["team"],
            "week": latest[row["team"]], "pos": row["position"], "status": row.get("report_status") or None, "practice": level,
            "injury": row.get("report_primary_injury") or row.get("practice_primary_injury") or None,
        })
    return {"week": max(latest.values()), "players": listed}


def build_season(season: int, fetch: Callable[[str], Iterable[Dict[str, str]]] = fetch_rows) -> Dict[str, Any]:
    """Return every document for one season, keyed by kind."""
    src: Dict[str, List[Dict[str, str]]] = {}
    missing: List[str] = []
    plays: Dict[str, Any] = {}
    games: List[Dict[str, Any]] = []
    for name, url in SOURCES.items():
        try:
            rows = fetch(url.format(season=season))
            if name == "pbp":
                plays = read_plays(rows)
            elif name == "games":
                games = read_games(rows, season)
            elif name.startswith(("ngs_", "pfr_")) or name == "qbr":
                src[name] = [r for r in rows if r.get("season") == str(season)]
            elif name in ("stats", "expected"):
                # Over a hundred columns a row, nearly all empty or zero, and
                # both read as absent below. Dropping them here keeps the
                # build's peak memory down.
                src[name] = [{k: v for k, v in r.items() if v not in ("", "0", "NA")} for r in rows]
            else:
                src[name] = list(rows)
        except Exception as exc:
            if name in REQUIRED:
                raise NflBuildError(f"{name}: {exc}") from exc
            logger.warning("nflverse %s unavailable for %s: %s", name, season, exc)
            missing.append(name)

    if not src["stats"]:
        raise NflBuildError(f"no player stats for {season} yet")
    players = build_players(season, src, plays["usage"])
    documents: Dict[str, Any] = {
        "teams": {
            "teams": build_teams(src["teams"], games, plays["teams"]),
            "allowed": points_allowed(players),
        },
        "players": players,
        "games": games,
        "injuries": build_injuries(src.get("injuries", [])),
        "meta": {
            "season": season,
            "week": max((g["w"] for g in games if g["type"] == "REG" and played(g)), default=0),
            "missing": missing,
        },
    }
    for game in games:
        line = plays["flow"].get(game["id"])
        if line and played(game):
            final = 1 if game["hs"] > game["as"] else 0 if game["hs"] < game["as"] else 0.5
            documents[f"game:{game['id']}"] = {
                "flow": line + [[max(3600, line[-1][0]), final]],
                "plays": plays["plays"].get(game["id"], []),
            }
    return documents
