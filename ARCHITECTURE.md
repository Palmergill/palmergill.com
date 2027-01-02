# Architecture

## Overview

```text
Browser
  |
  | static HTML/CSS/JS
  v
Static host / local FastAPI static mode
  |
  | /api/*
  v
FastAPI backend
  |
  +-- stock data clients and SQLite/Postgres cache
  +-- poker game APIs
  +-- craps strategy translation API
  +-- Bitcoin dashboard APIs
  +-- admin/log APIs
```

## Frontend Entry Points

The active public site is static:

- `/` - portfolio/project launcher from `index.html`
- `/about/` - professional background and selected project context
- `/docs/` - website documentation from `docs/index.html`
- `/login/` - protected workspace sign-in
- `/portfolio/research/` - stock research, a section of the portfolio app
- `/portfolio/` - a member's private portfolio: upload holdings and/or a trade history as CSV (up to 20,000 trades, from any mix of brokers) and get it broken down across hash-routed tabs in the app's own frame (`portfolio/app-shell.js` and `app-shell.css`: sidebar, ticker search, tokens, deliberately separate from the site nav and palette, and shared with Research; `/stock-research/*` redirects here): Overview (total, value-vs-invested chart since the first trade, top holdings), Holdings (open and closed positions), Activity (every trade, filtered and paged by the server), Accounts (activity per account and per source) and Gains (realized by year and by security, beside any realized figure the file itself reported). Not a member path (it sits under the demo `/stock-research` prefix and shows a sign-in panel to anonymous visitors); `/api/stocks/portfolio*` is the real boundary.
- `/bitcoin-chat/` - Bitcoin dashboard
- `/bitcoin-chat/how-it-works/` - static explainer of how Bitcoin works, with no API calls of its own: mining, then `payments/` for how a payment travels
- `/fantasy/` - the section's main page. NFL stats first (`app.js`): teams, players, matchups, games and injuries, plus a page per player, team and game, all addressed by query string; `?player=` takes a GSIS id or `sleeper:<id>`, which is how the league pages and the market drawer link in. Below the lists, the reader's league (`league.js`): their best lineup, the power rankings and the top free agents, from the same `/api/fantasy/league/*` reads as the hub. Signed out, that section is a sign-in link and makes no league request. Public.
- `/fantasy/my-league/` - ESPN league hub. Deliberately NOT a member path: it renders a teaser plus a sign-in prompt for anonymous visitors, which an edge login redirect would pre-empt. The page is an empty shell — every byte of league data comes from `/api/fantasy/league/*`, where `require_member` is the real boundary. It isn't at `/fantasy/league/` because browsers may still hold that path's old permanent redirect to `/fantasy/`.
- `/fantasy/week/` - weekly recap for the league (members only; see `MEMBER_PATH_PREFIXES`)
- `/fantasy/draft-recap/` - draft recap for the league (members only)
- `/fantasy/market/` - implied player value from betting markets. League-agnostic, public, and indexed, as is `/fantasy/`.
- `/fantasy/draft-order/` - Fourth & Fortune draft-order rooms
- `/fantasy/rankings/` - personal ranking boards (spec 18). Deliberately NOT a member path, for the same reason as `/fantasy/my-league/`: published boards are shared by URL and the consensus is public, so the page must load for anonymous visitors. The board API gates itself per endpoint instead.

The section's information architecture is the NFL at home with your league
under it, the league one click from anywhere, and the league-agnostic tools
(`market`, `rankings`, `draft-order`) behind a menu; the league's own pages,
your team among them, are a second row shown only inside the league. See
`shared/fantasy-header.js`. Past seasons
are a History board at the foot of the hub, one row a year naming its
champion, rather than a chip row above the season you came to read. Old URLs
(`/fantasy/league/*`, `/fantasy/nfl/`) redirect from `vercel.json`; the hub's
old addresses at `/fantasy/` (`?team=me`, `?view=rosters`, `#free-agents`) are
forwarded by a script in that page's head.
- `/gifts/` - gift board (spec 21): a member's private gift ideas, one column per person, plus their own wishlist, as a board or a radial graph (`gifts/graph.js`). The Wishlists tab (`#wishlists`, `#wishlist/<username>`) browses other members' wishlists. A person can be linked to a site account, which shows that member's wishlist in their column — one-way: the linked member is never told and sees nothing new. Not a member path, for the same reason as `/fantasy/my-league/`: anonymous visitors get a teaser and a sign-in prompt, and `/api/gifts/*` is the real boundary.
- `/casino/` - casino landing page linking the browser table games
- `/poker/` - poker app
- `/craps/` - craps app
- `/craps-strategy/` - craps strategy simulator
- `/blackjack/` - blackjack app
- `/high-card-flush/` - single-player High Card Flush app
- `/castle-defense/` - daily tower defense puzzle. Fully client-side: `castleDefenseGame.js` is a DOM-free engine (state + `step(dt)`) that node can drive, and `app.js` only draws it on a canvas and forwards input. The local date seeds the 8×8 map and an endless horde (each wave is generated from the seed and its number), so everyone gets the same puzzle that day (`?date=YYYY-MM-DD` replays another day). Each day also seeds an allotment of 0–3 of every tower and trap (rerolled until it's a fair day), the same for everyone; the score is zombies killed before the castle falls. The day's best score and layout live in `localStorage`.
- `/castle-defense/siege/` - Castle Defense's full game, Siege. The same engine runs it as `state.mode === "siege"` (`createSiege`), and every Siege rule sits behind that mode so a daily run — and the server's replay of it — is unchanged. A game is on a fresh seeded map with a longer road; kills pay gold, defenses are bought, upgraded to level 5 (each bought level fights like two daily levels) and sold at any time (full refund before they've faced a wave, 70% after), and the player sends each of the 30 waves, with a bonus for clearing one and for sending the next early. Prices, wave growth and the three difficulties are `SIEGE` in the engine, tuned by simulating a greedy player. Fully client-side with no leaderboard: `siegeSnapshot` saves the game to `localStorage` between waves and `restoreSiege` picks it back up. Both pages draw through `castle-defense/castleDefenseDraw.js`.
- `/chess-lab/` - Chess Lab, starting with opening lessons. Fully client-side, no API and no libraries. The teaching is data: `openings-white.js` and `openings-black.js` hold twelve openings, each with a `play` and an `against` side, and each side a main line plus two `errors`, written as one `move | text | marks` row per move. `chess.js` is a DOM-free rules engine (legal moves, and notation to squares), `lessons.js` replays a line into frames that keep an id per piece so `board.js` can slide them, and `app.js` routes by hash: `#italian` is a slide in the deck, `#italian/play` a main line, `#italian/play/1` its first error. To add an opening, add an entry to either file; `e2e/chess-lab.spec.js` replays every line and fails on an illegal move or a missing check or mate sign. The lines were vetted with the Sjeng engine when written, so run any new one past an engine too
- `/admin/` - protected backend log dashboard

Shared site chrome defaults to the warm light palette defined in
`shared/site-nav.css`. Casino pages opt into `body.theme-casino` so their
felt-table surfaces and navigation chrome keep the dark casino treatment.

Two section strips sit below the global nav, mounted by the pages that need
them: `shared/casino-header.js` under the casino games, and
`shared/fantasy-header.js` under every page in `/fantasy/`. Both exist for the
same reason — the global nav marks one entry current for a whole section, so
without a strip the sub-pages have no way back to their own landing page and
none across to their siblings. The casino lobby (`/casino/`) still does not
mount its own strip; the fantasy nav does mount on `/fantasy/`, because that
page is the stats rather than a lobby and the strip is what carries the
league and the tools menu.

## Backend

The backend is a FastAPI service in `backend/app`.

Important routes:

- `/api/stocks/*`
- `/api/stocks/portfolio*` (personal portfolio; every route is account-owned and returns a JSON 403 to anonymous callers, even though `/api/stocks` is otherwise a demo prefix. Every query in `services/portfolio.py` filters on the caller, so another account's transaction is a 404 — including to the admin. A holdings upload is a snapshot "as of" a date that replaces the last one; trades dated after it are applied on top at average cost, earlier ones are kept but not double-counted. Trades keep everything the file said (account, source, notes, amount, fees, a reported realized gain) and an asset class: `stock`, `crypto` (priced as Polygon's `X:<SYM>USD`, with CoinGecko as Bitcoin's fallback) or `other` (no market symbol, e.g. an option named from its description; valued at its last trade). Positions are per security across all accounts at average cost, because account labels across exports don't line up well enough to split cost basis; the Accounts tab is activity only. Stock splits are applied when trades are read, never written back: each trade's shares and price are scaled by every split after its date (stored in `stock_splits`: one daily Polygon `/stocks/v1/splits` call for every ticker, falling back to a `/v3` call per ticker a week via `split_checks`; its free plan answers for two years only, so older ones come from the Tiingo backfill and a built-in list). An announced split changes nothing until its day, when `settle_splits` rescales the closes stored before it; a close that comes back changed for a day already stored triggers the same check, a holdings snapshot by splits after its date, and a trade whose price already matches that day's split-adjusted close is left alone as already adjusted by its source. Cross-source duplicates are also dropped when reading: two rows from different sources or accounts with the same security, side and quantity, prices within a cent or two and dates up to four days apart (a feed's settlement date against an export's trade date) count as one trade, the earlier kept and the other tagged in Activity; rows from one source are never paired. A sell leaving under 0.0001 shares closes the position. Deleting a trade returns it as `removed`, and `POST /transactions/restore` puts that back for the page's Undo. Re-uploading skips rows already saved, and a real upload replaces the "Try a sample" trades. Every price is a daily close in `price_closes` (public market data, not per account): one Polygon range-of-bars call per ticker for its history, then one `/v2/aggs/grouped` call a day for every stock at once (`refresh_prices`, a background task that runs each minute and asks only once closes are out, 8:15 PM Eastern; a page load does the same if it gets there first). A new portfolio's stocks get their last two closes from the same file, so it's priced before its history is in. Tiingo stands in for what Polygon can't answer, such as mutual funds. The newest close is the position's price and the rest draw `GET /history`, the value-over-time line (shares held each day — a snapshot is rolled back through earlier trades, trades-only portfolios start at the first trade — times that day's close). Later requests only fetch the days since the newest row, and `price_coverage` records which days each symbol has been asked about so history a plan can't serve (a 403 for old years retries from the plan's two-year floor) is never asked for twice. The days before a symbol's earliest Polygon close are backfilled from Tiingo (`services/tiingo_client.py`, `TIINGO_API_KEY`) for the chart: one call per symbol from the first day wanted through today, so every later split is in the response and its raw closes can be split-adjusted to match Polygon's; only the days before Polygon's own are stored, along with the splits and dividends in the same answer, `price_backfills` records what was asked, and a spent hourly allowance pauses the backfill for ten minutes. Where there's no recent close, a day is valued at the last close or the position's own last trade price, whichever is newer, and the chart draws that stretch dashed as an estimate. A position's "Day" change is its newest close against the close before, with shares bought that day counted from their buy price. `GET /holding?ticker=` is one security's page (open or closed): its stored closes back a year or to the first trade, its trades, the position, and company facts from the `stock_summaries` cache only — never a provider call for them, since a full summary is a burst of calls; opening the research page fills the cache. The Polygon plan allows only a few calls a minute, so a request spends at most `CALLS_PER_REQUEST`, a 429 pauses all fetching for a minute, and unfetched tickers come back `pending` with a `retryAfter` the page waits out; the chart draws nothing until every ticker is in rather than a half-priced line. Name and sector come from the stock pages' `stock_summaries` cache, else one ticker-details call with leftover budget; `KNOWN_SECTORS` overrides the provider's SIC-division sector for common names, and anything left is "Unclassified". Dividend rows (`side` = `dividend`, shares and price 0, the payment in `amount`) are split off when trades are read: they never change shares, they count as income (trailing-12-month yield, per security and year), and the value history treats each as money out so the time-weighted return includes it. `GET /history` also returns each day's `SPY` close as `benchmark`, fetched last within the budget; the page compares the range against the S&P 500 by putting the same opening value and later deposits into it. The breakdown carries first-in-first-out tax lots for open positions (a holdings snapshot is one undated lot) with short/long term at 365 days. `/watchlist` keeps per-member tickers in `portfolio_watchlist` with optional above/below alerts priced from the same closes, and `GET /export?kind=positions|realized` returns CSV. `GET /positions` is shares and average cost with no price lookups, for Research's "your position" strip; Research's Save button uses the same `/watchlist` when signed in and browser storage when not. The router is included before `stocks` so `GET /api/stocks/{ticker}` can't swallow it)
- `/api/poker/*` (includes the `GET /api/poker/games/{game_id}/ws` WebSocket push channel)
- `/api/craps/*`
- `/api/bitcoin/*`
- `/api/fantasy/*` (public fantasy reads and account-gated persistent draft rooms; the Ask chat and its `POST /api/fantasy/chat` route were removed in Sep 2026, and league team overviews, weekly recaps and draft recaps are written only by the scheduler, Tuesday mornings — there is no write endpoint or button)
- `/api/fantasy/nfl/*` (public NFL stats). The `nfl_stats` collector job (every 6 hours in season) downloads nflverse's CSVs for one season per tick and reduces them (`fantasy_nfl_build.py`) to JSON documents of weekly sums in `ff_nfl_datasets`; reads (`fantasy_nfl_data.py`) derive rates, ranks and windows from those. The current season and the two before it are kept (`NFL_STATS_SEASONS`). A missing optional file costs its columns, listed in the run's `detail`; a missing required one leaves the last good build in place.
- `/api/fantasy/league/*` (members-only ESPN league reads and digest-cached team overviews; 403 for anonymous callers). `GET /teams/{id}/moves` suggests waiver pickups and trade ideas, each priced by rebuilding the best legal lineup with the move made (`fantasy_league_moves.py`); the team overview is about the roster and those moves, not a weekly recap. `GET /power-history` serves the season-long rank chart: `metric=resume` reads `ff_league_power_rankings`, which covers every stored season, while `metric=roster` reads `ff_league_roster_power`, which the collector only began writing in Sep 2026 and cannot be backfilled — earlier seasons have no weekly roster snapshots or weekly projections.
- `/api/fantasy/rankings/*` (personal ranking boards; every `/boards` route is account-owned and returns JSON 403 to anonymous callers, 404 for someone else's board — including to the admin)
- `/api/gifts/*` (gift board; every route is member-only and returns JSON 403 to anonymous callers, 404 for someone else's person or idea — including to the admin. An item with no `person_id` is on its owner's wishlist; one with a `person_id` is an idea only its author is ever served. The only rows that cross accounts — `GET /wishlists`, `GET /wishlists/{member}`, and linked people's wishlists inside `GET /board` — are read through one query, `_public_wishlist_query` in `services/gift_board.py`: no person, status `wanted`. `POST /link-preview` is the one route that makes the server fetch a member-supplied URL, to find a product page's preview image; `services/link_preview.py` holds its SSRF defences — public addresses only, connection pinned to the checked IP, redirects re-checked, size and time caps — and the e2e suite disables it with `GIFT_LINK_PREVIEWS_DISABLED`)
- `/api/castle-defense/*` (daily leaderboard. `GET /leaderboard?day=` is public; `POST /runs` is member-only with a JSON 403, like gifts. A run is posted as its day and layout — never a score — and `services/castle_defense.py` replays it in the page's own engine, `castle-defense/castleDefenseGame.js`, inside an embedded V8 (`mini-racer`). The engine is deterministic (seeded map and horde, fixed `STEP`, defenses renumbered in board order at start), so the replay matches what the player watched. One row per account per day keeps the best run, tagged with the engine's `RULES` number; the board only ranks rows under the current rules, and a member's first run under new rules replaces their older row. Only dates within a day of UTC today are accepted. `GET /tiers?day=` is public: each day's tier cut-offs and best found score, worked out on a background thread from hundreds of trial layouts plus a hill-climb search (`castle-defense/castleDefenseTrials.js`, in the same V8) and stored in `castle_defense_tiers` per day and rules. An hourly task keeps every playable day, tomorrow's included, done ahead; any other day from day #1 on is done the first time it's asked for)
- `/api/analytics/*` (public client analytics ingest)
- `/api/admin/*` (logs, analytics aggregates, retention, and `GET /api/admin/users` — the member account roster)
- `/health`
- `/docs` - protected FastAPI docs when accessing the backend service directly

In production, `/` returns API metadata from the Railway API service. In local development, `./start.sh` sets `LOCAL_SITE_ROOT=true`, which makes FastAPI serve the root portfolio page and active static project folders from the same process. The local `/docs` path remains FastAPI's generated API documentation path, so the static website docs page is a production/static-host route.

The active deployed API is `backend/app/main.py`. Poker routes are part of this shared backend.

## Local Development

```bash
./start.sh
```

Open:

```text
http://127.0.0.1:8000
```

Logs:

```text
logs/backend.log
```

## Testing

`npm test` runs the Playwright suite in `e2e/`. `playwright.config.js` starts
the backend itself (`LOCAL_SITE_ROOT=true`, a throwaway SQLite file under the
OS temp dir, `FANTASY_COLLECTION_DISABLED=true` so nothing reaches ESPN or the
market providers, and a raised `DAILY_SIGNUP_LIMIT` so every test can sign up
its own account), then drives the real pages in Chromium. A shared fixture in
`e2e/helpers.js` fails any test whose page throws or logs a console error;
tests that expect one (a 403 on a signed-out member page, a 404 from a league
API with no data yet) opt out with `test.use({ allowErrors: [...] })`.

The backend unit tests are `backend/tests/test_security_regressions.py`, for
invariants no page exposes: session-token signing, proxy-hop IP parsing, CSV
formula injection, log redaction, and rate limits; and
`backend/tests/test_portfolio_api.py`, for the portfolio's auth boundary, its
CSV importer and its cost-basis math; and
`backend/tests/test_gifts_api.py`, for the gift board's auth boundary and its
rule that ideas are never served to anyone but their author. CI runs both.

## Deployment

- Static site hosting serves the root static files and project directories.
- Vercel rewrites `/api/*`, `/login/session`, `/login/signup`, `/login/logout`, and `/login/passkey*` to the Railway API.
- Railway runs the Dockerized FastAPI backend from `backend/`.
- `/`, `/docs/`, `/login/`, `/signup/`, `/casino/`, `/poker/`, `/craps/`, `/craps-strategy/`, `/blackjack/`, `/high-card-flush/`, `/api/poker/*`, `/api/craps/*`, `/portfolio/`, `/bitcoin-chat/`, `/api/stocks/*`, `/api/bitcoin/*`, and `/api/analytics/*` are public. Stock and Bitcoin routes serve demo data when unauthenticated; any signed-in account unlocks live provider-backed data. Admin, FastAPI docs/OpenAPI JSON, and other API routes require authentication. Protected backend routes return `503` when `APP_AUTH_PASSWORD` is missing.

## Accounts

Two roles, stored in different places on purpose:

- **admin** — the `APP_AUTH_USERNAME` / `APP_AUTH_PASSWORD` env pair. No database row, so nothing that can write to `app_users` can grant itself the logs.
- **member** — a row in `app_users`, created through the open `/signup/` flow. Successful registrations are capped at five per UTC day by the `daily_signup_counters` table. Passwords are hashed with stdlib scrypt (`backend/app/accounts.py`). Members get the live tools; `/admin/*`, `/api/admin/*`, `/api/fantasy/admin/*`, and the FastAPI docs return `403`.

Either role can also sign in with a passkey, managed at `/account/` (`backend/app/passkeys.py`, `passkey_credentials`). Adding one needs the current password, not just a session cookie. Member passkeys point at their `app_users` row and must be newer than it, so a re-created username never inherits an old account's passkeys. Admin passkeys keep the "no database row grants admin" rule: each carries an HMAC binding keyed by the session signing secret, so a row written without that env secret is refused, and rotating `APP_SESSION_SECRET` (or the password it falls back to) retires every admin passkey. Challenges are single-use rows in `passkey_challenges`.

Fourth & Fortune persists rooms, players, rounds, and every dealt card in the
`ff_draft_*` tables. The API owns turn authorization and derives a separate
per-account deck from a committed master seed; the seed is disclosed only when
the last score is locked. Each player takes `ROUNDS_PER_PLAYER` (5) rounds from
their own deck, consumed continuously. Round one follows the seed-derived player
order; every later round is frozen from the standings after the preceding round,
with the scoring leader first. Five rounds can consume up to 65 cards from a
52-card deck, so a round with no deck left to deal from is recorded as
`exhausted` and scores zero rather than stranding the room on a manager who can
neither flip nor bank. A room has an explicit mode: `league` rooms accept
account-backed invites, `practice` rooms are private solo warm-ups, `bots` rooms
are a full five-round game any account can open against marked bot players, and
admin-only `test` rooms are the same table used to exercise a release. Both bot
modes advance one bot action at a time — the host's client paces them — through
the same scoring and verification path as a real draft. `record/mine` reports an
account's highest score across every finished game whose scores are open; a
completed league draft is left out until its reveal, since the final round is
sealed until then. `leaderboard` ranks the ten highest human runs across
practice, bot-table, and revealed league games. It keeps repeated runs by the
same account, excludes bot seats and admin test rooms, and honors the same
final-score seal.

A turn that ends is not handed straight to the next manager. The room enters
`turn_state = 'resolved'`, keeps the finished hand and the acting player on the
table, and publishes the action in `last_event_json`; the turn advances on the
first read or action that arrives more than `TURN_HOLD_SECONDS` later. Without
that hold the card that busted or banked a round was already gone by the time a
spectator's poll landed. There is no scheduler, so reads are what drive the
clock — a held room is never stuck for longer than it takes someone to look at
it. `lastEvent` carries the same final-round concealment as the cards it
describes. `turn_started_at` records when the current manager went on the clock:
the host's forfeit is the one lever a person controls rather than the seed, so it
stays out of reach until `FORFEIT_GRACE_SECONDS` have passed.

Spectators receive every live card and pot value in rounds one through four.
During the final round the API returns only each opponent's card count, freezes
the public leaderboard at the standings after round four, and withholds the seed,
final scores, and draft order until the host records the synchronized reveal in
`revealed_at`. Because those standings are frozen, the decision strip reports
`standingsSealed` and omits the bank position and score to beat instead of
ranking a manager against totals that opponents have already played past.

The API service is the only thing that authenticates anyone — it owns the user table and mints the signed `pg_session` cookie, which carries a role claim. `middleware.js` at the Vercel edge normally verifies that cookie locally and enforces the role gate; it deliberately no longer implements a second login. If local verification fails for a protected request carrying a session cookie, the edge checks the API's no-store session-status endpoint before rejecting it. That fallback keeps the API authoritative and avoids login loops during temporary signing-secret drift between deployments. An admin role claim verified locally is honored only for the configured admin username, so a member token cannot be rewritten into an admin one even though both are signed with the same secret. Cookies issued before member accounts existed carry no role claim and are read as admin only when the username matches.
