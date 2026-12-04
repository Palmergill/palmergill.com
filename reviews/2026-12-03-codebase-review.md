# Whole-codebase review — December 3, 2026

Plan: `reviews/2026-12-03-codebase-review-plan.md`. Both suites are green: backend `pytest` 311 passed; Playwright 60 passed. No application code changed during the review. All three findings below were fixed the same day; see the Closed entry in `BUGS.md`.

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

## Not covered in depth

The Fantasy services (about 16k lines), the Bitcoin services and the casino game engines were checked for auth gating, HTML injection and error handling. Their data and rule correctness was not re-derived line by line. Poker and Portfolio had full reviews on 2026-11-13, and Fantasy had them on 2026-08-30 and 2026-09-22.
