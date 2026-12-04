# Whole-codebase review — plan (December 3, 2026)

~116k lines across 274 tracked files. The last whole-codebase review closed on 2026-10-15 (`70952e1`); since then 150 files changed (+18.9k / −7.0k), including the new Portfolio app, Castle Defense, passkeys, and the Bitcoin dashboard rewrite. Portfolio, poker, gifts and Castle Defense had targeted reviews on 2026-11-13.

## What a finding is

Correctness bugs, security and privacy holes, data loss, and broken behaviour a user would hit. Each finding gets: severity (P1 data loss / security, P2 user-visible bug, P3 lower), file:line, a repro or failure scenario, and a suggested fix. Style and refactors only when they hide a bug. Findings are verified (read the code path end to end, run a test or the page) before they go in the report. Open items already in `BUGS.md` are not re-reported.

## Areas, in order

Ordered by blast radius: the boundary everything trusts first, then the apps that hold private data, then the public apps.

| # | Area | Files | ~Lines | Focus |
|---|------|-------|-------:|-------|
| 1 | **Edge and auth boundary** | `middleware.js`, `vercel.json`, `backend/app/main.py`, `accounts.py`, `passkeys.py`, `log_handler.py`, `routers/admin.py`, `routers/analytics.py`, `login/`, `signup/`, `account/`, `shared/passkeys.js` | 4.5k | Member-path gating vs. `require_member`, session/cookie handling, passkey ceremony, rate limits and `client_ip()`, redirects, CSP/headers, admin-only endpoints |
| 2 | **Data layer** | `database.py`, `database_migration.py`, `Dockerfile`, `railway.json`, `start.sh` | 1.6k | SQLite/Postgres parity, migrations, transactions, unique constraints, SQL injection, connection lifetime |
| 3 | **Portfolio + Research** (primary app) | `services/portfolio.py`, `routers/portfolio.py`, `routers/stocks.py`, stock clients (`polygon`, `tiingo`, `finnhub`, `stock_data*`, `treasury`, `mock_client`), `portfolio/` | 9k | CSV import edge cases, cost basis / lots / realized gains, dividends, per-user isolation, provider call caching (Polygon is call-limited), XSS in rendered tickers/names |
| 4 | **Fantasy backend** | `routers/fantasy*.py`, `routers/draft_order.py`, 25 `services/fantasy_*` + `draft_order_game.py` | 16k | Collector scheduling and failure modes, external-API parsing (ESPN, Sleeper, odds, Polymarket), league data correctness, draft-order game state, AI endpoint cost/abuse |
| 5 | **Fantasy frontend** | `fantasy/` (hub, week, draft-recap, market, rankings, draft-order), `shared/fantasy-*` | 14k | Member/anonymous rendering, HTML injection from external names, stale state, mobile layout |
| 6 | **Gifts** | `routers/gifts.py`, `services/gift_board.py`, `services/link_preview.py`, `gifts/` | 3.5k | Privacy between members (linked people, wishlists), link preview SSRF, move/status flows |
| 7 | **Bitcoin dashboard** | `routers/bitcoin.py`, `services/bitcoin_*`, `bitcoin-chat/` | 3.5k | Upstream failure handling, caching, number formatting, M2/supply math |
| 8 | **Casino games** | `poker/` + `poker_game.py`/`poker_ai.py`/`routers/poker.py`, `craps/`, `craps-strategy/`, `blackjack/`, `high-card-flush/`, `casino/`, `shared/casino-*` | 16k | Game-rule correctness, bankroll sync, server-trusted state, client tampering |
| 9 | **Castle Defense** | `castle-defense/`, `routers/castle_defense.py`, `services/castle_defense.py` | 3.5k | Seeded determinism, score replay/validation, daily rollover and time zones |
| 10 | **Static site and shared chrome** | `index.html`, `about/`, `docs/`, `404.html`, `shared/site-nav*`, `shared/analytics.js`, `shared/api-base.js`, service workers, `sitemap.xml`, `robots.txt`, `mockups/` | 5k | Broken links, nav accessibility, SW cache versioning, analytics privacy |
| 11 | **Tests, CI, tooling** | `backend/tests/` (15 files, 234 tests), `e2e/`, `.github/workflows/ci-cd.yml`, `.githooks/pre-commit`, `scripts/` | 5k | Run both suites; tests that can't fail, gaps against areas 1–10, CI that skips things |

`specs/`, `reviews/` and other docs are read only for intent, not reviewed.

## How it runs

- Areas 1–2 first and in this session: everything else leans on them, and what's found there changes what to look for later.
- Areas 3–10 are independent of each other and can run in parallel, each with the area 1–2 notes as context.
- Area 11 last: run `pytest` and `npm test`, then check coverage against the findings.
- Live checks against the local server (`.claude/launch.json`) for anything user-visible; no production writes.

## Output

`reviews/2026-12-03-codebase-review.md`: findings by severity, then by area, in the same shape as earlier reviews. Fixes are a separate step after you've seen the list.
