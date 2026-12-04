# Whole-codebase review — December 3, 2026

Plan: `reviews/2026-12-03-codebase-review-plan.md`. Both suites are green: backend `pytest` 311 passed; Playwright 60 passed. No application code changed during the review. All three findings below were fixed the same day; see the Closed entry in `BUGS.md`. A second, deeper pass the same day is at the end.

The short version: the boundaries are in good shape. Edge and origin gating agree, every account-owned route gates itself, the frontend escapes everything user- or provider-supplied before it reaches `innerHTML`, and the link-preview fetcher has a careful SSRF design. One confirmed bug, in Castle Defense, and a few lower-priority notes.

## Confirmed findings

### P2 — A slower Castle Defense run posted at the same time can erase a better one

- Where: `backend/app/services/castle_defense.py:328` (`submit`) and `:316` (`_count_run`).
- Cause: `submit` reads the account's row for the day, then runs `replay()` (a second or more, and longer while the tier worker holds the V8 lock), then updates that same row object. Nothing re-reads it after the replay. If another post for the same account commits a better score in that gap, this request still compares its replayed kills against the stale value it read before the replay, and writes back every column it changed.
- Reproduced: a stored best of 1,000,000 is committed while a 403-kill run is replaying. The 403 run is then stored as the best, and `runs` reads 2 instead of 3. This used a throwaway test built on the existing `test_two_first_runs_posted_at_once_both_count` pattern, and that test was deleted afterwards.
- When it happens: two tabs, or the signed-out run auto-posting just as a new run finishes. That is the same overlap the 2026-11-13 fix handled for an account's *first* run of the day. This is the same race for every later run. The `MAX_RUNS_PER_DAY` check is racy for the same reason, but that only matters for abuse.
- Fix: after `replay()` returns, re-read the row before `_count_run`, using `with_for_update()` (on SQLite this is a no-op, but the re-read alone closes nearly all of the window). Or make the update atomic: `runs = runs + 1`, and change kills/wave/layout only `WHERE kills < :kills OR rules != :rules`. Pin it with the reproduction above as a test.

## Lower priority

- **Dividend refresh can race its own background worker** (P3, plausible, not reproduced). `ensure_dividends` runs on the request thread (`portfolio.py:1020`) and in the `dividend-histories` worker (`:1072`) for the same ticker. Both delete and re-insert `stock_dividends` rows, and both may insert the `dividend_checks` row for a ticker they've never seen. That table has a primary key, so one insert fails: a 500 if the loser is the request, a logged warning if it's the worker. `stock_dividends` has no unique key on `(ticker, ex_date)`. On Postgres, two overlapping delete-and-insert cycles can leave duplicate rows, which would double that ticker's estimated dividends. Fix: guard both paths with the module's `_dividend_queue_lock` (or a per-ticker lock), and add `UniqueConstraint("ticker", "ex_date")`. `ensure_splits` has the same pattern, but only `breakdown` and `holding_detail` call it, so it only overlaps across two open pages.
- **League "my team" links are keyed on the display name, not the normalized username** (P3, consistency). `routers/fantasy_league.py:46` stores `identity["username"]`, which for members is the display name (`"Ria"`). Gifts, Portfolio, Castle Defense and Fourth & Fortune all normalize (`"ria"`). It works today because a display name never changes, but it's the one table whose key wouldn't survive a display-name edit, and it doesn't join to the others. Fix: `accounts.normalize_username(...)` there, with a one-off backfill of `ff_league_account_teams.username`.

## Checked and fine

- **Edge vs. origin** (`middleware.js`, `main.py`): the member path lists match. `/api/fantasy/admin/*` passes the edge anonymously as a public prefix, but `admin_refresh` rejects demo and non-admin callers itself. Member sessions are re-checked against the database on every request, so a deactivated account loses access immediately. `safe_next_path` and the sign-in pages' `safeNextPath` both refuse off-site redirects, backslashes included.
- **Passkeys** (`passkeys.py`): challenges are single use and claimed by the delete's row count. Admin passkeys are bound by HMAC to the session secret. A member passkey can't outlive a re-created account. Open challenges are capped per client and overall.
- **Link previews** (`link_preview.py`): every redirect hop gets the scheme and port check, checks that every resolved address is public, pins the connection to the checked IP, and caps how many bytes it reads.
- **Gifts**: only `person_id IS NULL AND status = 'wanted'` rows are ever served to anyone other than their owner.
- **Frontend HTML**: every interpolated ticker, label, account, source, player and member name in Portfolio, Castle Defense, Fantasy, admin and the shared navigation goes through `escapeHtml` or `textContent`. Fantasy builds its DOM node by node. Skipped-row reasons from a CSV, which can quote file contents, are shown with `textContent`.
- **Fourth & Fortune**: a double-clicked flip hits the `(player_id, deck_index)` unique key and returns a 409, not a duplicate card.

## Second pass — the areas the first pass skimmed

The first pass read about 5% of the code closely. This pass read the Fantasy league services (data, week recap, rankings, advanced stats, collectors and the ESPN adapter), the rest of the Portfolio service and the Research API, the Bitcoin services and dashboard, the casino engines (blackjack, the shared craps rules, the craps strategy simulator, High Card Flush), Fourth & Fortune's commit-reveal, the ranking boards' ownership rules, analytics and the shared scripts. It also exercised the running site: every page loaded at desktop and phone widths, about 500 clicks across the main pages, and each game's service worker reloaded under DevTools. Each finding below was reproduced or traced before fixing, and each fix is pinned by a test that fails on the old code. All are fixed and pushed.

### Fixed

- **P2 — Research spent the stock-data key's whole minute on one page** (`938d2e2`). One stock view cost 5 Polygon calls, the chart's call was never cached, and the summary was re-fetched after one minute, against a key that allows about five calls a minute (`backend/app/services/stock_data_client.py`). A second stock opened within the minute would fail. Measured with a stubbed HTTP layer: 5 calls on the first view and 4 more a minute later. After the fix, the first view costs 4 and repeat views cost none for four hours: the chart reads the shared stored closes, the summary cache lasts four hours, the redundant previous-close call is gone, and search results are cached by query. Also fixed: a rate-limited refresh used to save the summary with an empty 52-week range over the good cached one, and the page auto-retried any error after 3 seconds, spending the next minute's allowance too. Pinned in `tests/test_research_provider_calls.py`.
- **P2 — Craps strategy: place-only and come-only strategies never bet** (`dff4382`). The simulator only set the point when the strategy had a pass or don't-pass bet. A "place 6 and 8" or come-only strategy therefore placed nothing, wagered $0 and reported every run as break-even. The shooter now sets the point on any point number. Place 6/8 alone converges on its 1.5% edge. Pinned in `e2e/casino.spec.js`.
- **P2 — The home page's contact email had no `.com`** (`938d2e2`). Both `mailto:` links on `/` pointed at `jamespalmergill@gmail`. This had been the case since `4f54b7a`.
- **P3 — The History board could name a semi-final winner as champion** (`fa1d2e7`). `_season_champion` took the newest decided winners-bracket game. With the semi-finals in and the final still to play, that's a semi-final, and its winner showed as the season's champion when browsing another season. A champion is now named only once every bracket game is decided.
- **P3 — Power-ranking records ignored ESPN's tiebreaker** (`fa1d2e7`). An exactly tied score counted as a tie even where ESPN awarded the win on the league's tiebreaker. The weekly recap already followed ESPN's call for this reason. Power-ranking records now do too.
- **P3 — Blackjack's Hi-Lo "running count" reset every hand** (`cf39d9c`). It summed only the cards on the table this round. It now counts every card seen since the shuffle, worked out from what's left in the shoe. The dealer's hole card and any dealer cards not yet turned over are left out.
- **P3 — Every game's service worker failed to refresh its cache** (`66e0ecc`). Each worker cloned the response inside `caches.open().then()`, after the page had already read the body. Under DevTools that threw "Response body is already used" 5 to 11 times per reload in all five games, so no file was re-cached after install. The workers now clone before returning the response, and the same check shows no errors.
- **P3 — Bitcoin dashboard** (`f43dc60`). One failed request in a two-minute refresh blanked that tile to "unavailable". Polling also kept running in hidden tabs. When FRED was down, every supply-chart load waited out a 10-second timeout. Tiles now keep their last good values, polling pauses while the tab is hidden, and a failed M2 fetch is remembered for ten minutes.

### Open

- **P3 — Fantasy collector output is never pruned.** Every run writes a fresh snapshot, and no retention job removes old ones. That includes derived rankings (about 4k rows per projection run, twice a day in season), projections, league power rankings (the whole season's history again every six hours) and prop snapshots. Reads only ever use the latest run, so this is storage growth rather than a correctness bug, likely a few million rows a year. Pruning needs care: the draft recap picks the ADP snapshot nearest the draft, and the props and lines histories read older runs. Logged in `BUGS.md`.

### Checked and fine (second pass)

- League data: standings and seeding, lineup optimisation (an exact DP over slot masks), roster power, free agents, manager ratings, the playoff simulation, all-play and median records, and draft and week grading.
- The ESPN adapter and crosswalk: unambiguous name fallback only, and D/ST bridged by pro team id.
- Portfolio: dividend estimates, split adjustment, cross-source duplicate and alias detection, tax lots and the realized-gains export, and value-history replay.
- Every craps payout and house edge in `crapsRules.js`. Blackjack H17 rules and the basic-strategy table. High Card Flush qualification and paytables.
- Fourth & Fortune: the seed is committed by hash and revealed only with the final results; the bust-chance hint uses card counts, not deck order.
- Ranking boards: one board per account per format, owner-scoped with opaque 404s.
- Analytics input bounds and redaction.
- Every page loads with no script errors at both widths. The remaining console noise is local-only (no admin password configured) or ESPN team logos, which already fall back to monograms.

### Still not reviewed line by line

The Fantasy market collectors' provider parsers (odds, Polymarket, Underdog, FantasyPros), the poker engine (reviewed in full on 2026-11-13), the craps and poker page scripts, and the CSS. The click sweep exercised these pages without errors, but they weren't read.
