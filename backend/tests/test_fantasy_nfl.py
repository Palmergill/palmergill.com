"""NFL stats: nflverse rows in, documents stored, public reads out."""
import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.database import FantasyMeta, FantasyNflDataset, SessionLocal
from app.main import app
from app.services import fantasy_collector, fantasy_nfl_build as build, fantasy_nfl_data as nfl

SEASON = 2098
G1, G2 = f"{SEASON}_01_AAA_BBB", f"{SEASON}_02_BBB_AAA"


def play(game=G1, team="BBB", **extra):
    return {
        "game_id": game, "posteam": team, "season_type": "REG", "qtr": "1", "down": "1",
        "game_seconds_remaining": "3000", "home_wp": "0.6", "play_type": "pass", "pass": "1", "rush": "0",
        "epa": "0.5", "success": "1", "yards_gained": "20", "qb_dropback": "1", "yardline_100": "15",
        "fixed_drive": "1", "fixed_drive_result": "Touchdown", "drive_inside20": "1",
        "receiver_player_id": "wr1", "air_yards": "16", "wpa": "0.01", **extra,
    }


def stat(player, position, team, opponent, game=G1, week="1", **extra):
    return {
        "player_id": player, "player_display_name": f"Name {player}", "position": position, "season_type": "REG",
        "week": week, "game_id": game, "team": team, "opponent_team": opponent, **extra,
    }


def sources():
    game = {"season": str(SEASON), "game_type": "REG", "gameday": "2098-09-07", "gametime": "13:00"}
    return {
        "games": [
            {**game, "game_id": G1, "week": "1", "away_team": "AAA", "home_team": "BBB", "away_score": "10",
             "home_score": "24", "spread_line": "3", "total_line": "40", "overtime": "0"},
            {**game, "game_id": G2, "week": "2", "away_team": "BBB", "home_team": "AAA", "away_score": "",
             "home_score": "", "spread_line": "-2", "total_line": "44"},
            {**game, "game_id": "other", "season": "1999", "week": "1", "away_team": "AAA", "home_team": "BBB"},
        ],
        "stats": [
            stat("wr1", "WR", "BBB", "AAA", targets="10", receptions="6", receiving_yards="80",
                 receiving_air_yards="100", fantasy_points="14", receiving_tds="1"),
            stat("wr2", "WR", "BBB", "AAA", targets="10", receptions="2", receiving_yards="10",
                 receiving_air_yards="100", fantasy_points="1"),
            stat("lb1", "LB", "AAA", "BBB", def_tackles_solo="5", def_tackles_with_assist="1",
                 def_tackle_assists="3", def_sacks="0.5"),
            stat("p1", "P", "AAA", "BBB"),
        ],
        "pbp": [
            play(), play(epa="-0.5", success="0", yards_gained="0", air_yards="2", yardline_100="60"),
            # None of these is a scrimmage play that counts.
            play(epa=""), play(down=""), play(**{"pass": "0"}), play(team=""),
            play(team="AAA", drive_inside20="0", receiver_player_id="", wpa="-0.2", desc="Big one", time="10:00"),
        ],
        "teams": [
            {"team_abbr": a, "team_name": f"Town {a}", "team_nick": a, "team_conf": "AFC", "team_division": "AFC East",
             "team_color": "#111", "team_color2": "#222", "team_logo_espn": ""} for a in ("AAA", "BBB", "OLD")
        ],
        "rosters": [{"gsis_id": "wr1", "pfr_id": "PfrOne", "sleeper_id": "77", "espn_id": "88"}],
        "snaps": [{"game_id": G1, "pfr_player_id": "PfrOne", "offense_snaps": "50", "offense_pct": "0.9",
                   "defense_snaps": "0", "defense_pct": "0"}],
        "injuries": [
            {"week": "1", "team": "AAA", "gsis_id": "lb1", "full_name": "Name lb1", "position": "LB",
             "report_status": "Out", "practice_status": "Did Not Participate In Practice"},
            {"week": "2", "team": "BBB", "gsis_id": "wr1", "full_name": "Name wr1", "position": "WR",
             "report_status": "", "practice_status": "Limited Participation in Practice"},
            {"week": "2", "team": "BBB", "gsis_id": "wr2", "full_name": "Name wr2", "position": "WR",
             "report_status": "", "practice_status": "Full Participation in Practice"},
        ],
        "ngs_receiving": [
            {"season": str(SEASON), "season_type": "REG", "week": week, "player_gsis_id": "wr1", "avg_separation": sep}
            for week, sep in (("0", "3.1"), ("1", "9.9"))
        ],
        "pfr_rec": [{"season": str(SEASON), "pfr_id": "PfrOne", "drop": "1", "drop_percent": "0.1"}],
        "pfr_pass": [{"season": str(SEASON), "pfr_id": "PfrOne", "pressure_pct": "100"}],
        "expected": [{"game_id": G1, "player_id": "wr1", "total_fantasy_points_exp": "15", "receptions_exp": "5"}],
    }


def make(data):
    by_url = {url.format(season=SEASON): name for name, url in build.SOURCES.items()}

    def fetch(url):
        name = by_url[url]
        if name not in data:
            raise build.NflBuildError("HTTP 404")
        return iter(data[name])

    return build.build_season(SEASON, fetch)


def clear(db):
    db.query(FantasyNflDataset).delete()
    db.query(FantasyMeta).filter(FantasyMeta.key.like("due:nfl_stats%")).delete(synchronize_session=False)
    db.commit()
    nfl._cache.clear()


@pytest.fixture
def db():
    session = SessionLocal()
    clear(session)
    try:
        yield session
    finally:
        session.rollback()
        clear(session)
        session.close()


@pytest.fixture
def stored(db):
    run = fantasy_collector.collect_nfl_stats(db, SEASON, build=lambda season: make(sources()))
    assert run.status == "success"
    return db


def test_only_scrimmage_plays_count_and_drives_count_once(stored):
    rows = {r["team"]: r for r in nfl.get_teams(stored, SEASON)["teams"]}
    assert set(rows) == {"AAA", "BBB"}  # a retired abbreviation is dropped
    bbb = rows["BBB"]
    assert bbb["off_epa"] == 0 and bbb["off_succ"] == 50 and bbb["off_xpl"] == 50
    assert bbb["off_rz"] == 100
    assert rows["AAA"]["def_epa"] == bbb["off_epa"]  # one offense is the other's defense
    assert (bbb["wins"], bbb["losses"]) == (1, 0)
    assert bbb["ats"] == [1, 0, 0] and rows["AAA"]["ou"] == [0, 1, 0]
    assert bbb["ranks"]["ppg"] == 1 and rows["AAA"]["ranks"]["papg"] == 2


def test_receiver_numbers_join_every_source(stored):
    rows = {r["id"]: r for r in nfl.get_players(stored, SEASON, "WR", scoring="half")["players"]}
    wr = rows["wr1"]
    assert wr["fpts"] == 17  # 14 standard plus half of six catches
    assert wr["xfpg"] == 12.5  # 15 in full PPR, less half of five expected catches
    assert wr["fpoe"] == 4.5
    assert (wr["ts"], wr["ays"], wr["wopr"]) == (50, 50, 1.1)
    assert (wr["rzt"], wr["ezt"]) == (1, 1)
    assert (wr["snap"], wr["sep"], wr["dropp"]) == (90, 3.1, 10)
    assert "press" not in wr  # one trick-play pass is not a passing line
    assert rows["wr2"]["xfpg"] is None and rows["wr2"]["snap"] is None


def test_defender_tackles_are_combined(stored):
    [row] = nfl.get_players(stored, SEASON, "LB")["players"]
    assert (row["tkl"], row["solo"], row["dsk"]) == (9, 5, 0.5)


def test_last_four_weeks_leaves_out_season_only_numbers(stored):
    row = next(r for r in nfl.get_players(stored, SEASON, "WR", window="last4")["players"] if r["id"] == "wr1")
    assert "sep" not in row and row["fpts"] == 17
    assert all(t["srs"] is None for t in nfl.get_teams(stored, SEASON, "last4")["teams"])


def test_player_page_by_either_id_with_the_next_opponent(stored):
    page = nfl.get_player(stored, SEASON, "sleeper:77")
    assert page["player"]["id"] == "wr1"
    assert [(g["w"], g["opp"], g["home"], g["allowed"]) for g in page["upcoming"]] == [(2, "AAA", False, 19)]
    assert page["ranks"]["ts"] == 1 and page["ranked"] == 2
    assert nfl.get_player(stored, SEASON, "sleeper:") is None


def test_each_team_keeps_its_own_latest_injury_report(stored):
    report = nfl.get_injuries(stored, SEASON)
    assert {(p["id"], p["week"], p["practice"]) for p in report["players"]} == {("lb1", 1, "DNP"), ("wr1", 2, "Limited")}


def test_game_flow_ends_on_the_result(stored):
    game = nfl.get_game(stored, G1)
    assert game["flow"][-1] == [3600, 1]
    assert [p["desc"] for p in game["plays"]] == ["Big one"]
    assert (nfl.get_game(stored, G2)["game"]["implied_home"], nfl.get_game(stored, G2)["flow"]) == (21, [])


def test_overtime_clock_runs_on_from_regulation():
    row = {"qtr": "5", "game_seconds_remaining": "540", "season_type": "REG"}
    assert build._elapsed(row) == 3660
    assert build._elapsed({**row, "game_seconds_remaining": "840", "season_type": "POST"}) == 3660


def test_an_optional_file_costs_columns_and_a_required_one_the_build(stored):
    data = sources()
    del data["ngs_receiving"], data["expected"]
    documents = make(data)
    assert {"ngs_receiving", "expected"} <= set(documents["meta"]["missing"])

    before = stored.get(FantasyNflDataset, (SEASON, "players")).payload
    del data["pbp"]
    run = fantasy_collector.collect_nfl_stats(stored, SEASON, build=lambda season: make(data))
    assert run.status == "error"
    assert stored.get(FantasyNflDataset, (SEASON, "players")).payload == before


def test_a_rebuild_replaces_what_was_cached(stored):
    assert nfl.get_teams(stored, SEASON)["teams"][0]["g"] == 1
    data = sources()
    data["games"][0]["home_score"] = "30"
    fantasy_collector.collect_nfl_stats(stored, SEASON, build=lambda season: make(data))
    assert max(t["ppg"] for t in nfl.get_teams(stored, SEASON)["teams"]) == 30


def test_the_scheduler_takes_one_season_at_a_time(db):
    now = datetime(2098, 12, 1)
    picked = [fantasy_collector._next_nfl_season(db, SEASON, now, True) for _ in range(4)]
    assert picked == [SEASON, SEASON - 1, SEASON - 2, None]
    assert fantasy_collector._next_nfl_season(db, SEASON, datetime(2098, 12, 1, 7), True) == SEASON


def test_public_routes(stored):
    client = TestClient(app)
    base = "/api/fantasy/nfl"
    assert client.get(f"{base}/overview").json()["season"] == SEASON
    for path in ("teams", "teams/bbb", "players?group=WR", "players/wr1", "players/search?q=wr1", "matchups",
                 "games", f"games/{G1}", "injuries"):
        response = client.get(f"{base}/{path}")
        assert response.status_code == 200, path
        json.dumps(response.json(), allow_nan=False)
    for path in ("teams/ZZZ", "players/nobody", "games/nonsense", "teams?season=1950"):
        assert client.get(f"{base}/{path}").status_code == 404, path
    assert client.get(f"{base}/players?group=XX").status_code == 422


def test_nothing_collected_yet(db):
    client = TestClient(app)
    assert client.get("/api/fantasy/nfl/overview").json() == {"seasons": [], "season": None}
    assert client.get("/api/fantasy/nfl/teams").status_code == 404
