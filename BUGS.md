# Bug Intake Queue

Open items use the format `- [ ] (area) description — found YYYY-MM-DD`.
Closed items are trimmed quarterly.

## High

- [ ] (backend rate limits) Auth, analytics, poker, and craps translation rate limits are still best-effort local stores unless backed by a shared service; back counters with Redis, Vercel KV, or a database table with TTL cleanup. — found 2026-05-27

## Medium

- [ ] (backend deploy) Railway persistence policy is unresolved; decide whether production must require Postgres or a durable volume instead of accepting the Docker SQLite `/data` fallback. — found 2026-05-27

## Low

- [ ] (fantasy collector) Collected snapshots are never pruned: derived rankings (~4k rows per projection run), projections, league power rankings (the full season history again every 6h) and prop snapshots grow without bound, though reads only use the latest run. Prune with care: the draft recap picks the ADP snapshot nearest the draft, and the props/lines histories read older runs. — found 2026-12-03
- [ ] (fantasy API) Two fantasy endpoints have no caller on the site, and both were found 500ing only because someone looked: `GET /api/fantasy/trending` (fixed 2026-08-22) and `GET /api/fantasy/games/{id}/lines/history` (fixed 2026-08-30). Decide whether these are public API surface worth keeping and testing, or dead code to delete. The lines history is the more promising of the two: it holds the movement behind every game line and would give the games strip a sparkline. — found 2026-08-22, widened 2026-08-30, narrowed 2026-09-05
- [ ] (repo) `fourth-and-fortune-kickoff.html` is a tracked deck at the repository root rather than under a directory; move it under `fantasy/` or `docs/`. — found 2026-08-22
- [ ] (fantasy) `formatAsOf` is duplicated between `fantasy/market/format.js` and `fantasy/format.js`. Per-page format modules are the deliberate convention (`formatPoints`, `sparkline`, `injuryBadge` are duplicated the same way), so this is only worth revisiting if a genuinely shared module ever appears. — found 2026-08-22
- [ ] (frontend offline) Chart.js now has SRI, but the CDN script is still unavailable when craps strategy or stock research starts fully offline; vendor the pinned script if first-load offline support becomes a requirement. — found 2026-07-01
- [ ] (admin analytics) Admin analytics summary endpoints load the full window into Python and aggregate in memory; move counts to SQL `GROUP BY` when traffic makes this slow. — found 2026-07-01

## Closed

- (fantasy) Value Movers' 7-day comparison sat on November 11, because its baseline only took `success` runs and every season-props run since had been `partial`; it now takes any run that left a board, like the current side (`test_fantasy_movers.py`). — closed 2026-12-21
- The 2026-12-03 second review pass closed eight findings (`reviews/2026-12-03-codebase-review.md`): Research spent about a minute of the call-limited Polygon key per stock page (now 4 calls first view, none for four hours after; `test_research_provider_calls.py`); the craps strategy simulator only set the point when the strategy bet the line, so place-only and come-only strategies never bet (`e2e/casino.spec.js`); the home page email lacked `.com`; the History board could crown a semi-final winner mid-playoffs; power-ranking records ignored ESPN's tiebreaker; blackjack's Hi-Lo count reset every hand; every game's service worker threw on each cache refresh and never re-cached anything; and the Bitcoin dashboard blanked tiles on one failed refresh, polled hidden tabs, and re-asked a down FRED on every load. — closed 2026-12-03
- The 2026-12-03 whole-codebase review closed three findings (`reviews/2026-12-03-codebase-review.md`). (1) Castle Defense: a run posted while another of the account's runs replayed was compared against the row as read before its replay, so a slower, worse run overwrote a better one that had just landed, and the run count lost one; the best and the count are now conditional UPDATEs the database decides (`test_a_worse_run_replaying_alongside_a_better_one_never_erases_it`). (2) Portfolio: a page load and the background dividend worker could refresh one ticker at once, racing on the check row's primary key (a 500) and, on Postgres, storing the history twice; split and dividend refreshes now take a per-ticker lock and re-check inside it (`test_two_refreshes_of_one_ticker_fetch_once_and_store_one_history`). (3) Fantasy: league team picks were keyed on the display name ("Ria") rather than the normalized username every other table uses; they now normalize, and startup rekeys old rows (`test_league_team_picks_are_keyed_on_the_normalized_username`). — closed 2026-12-03

- (gifts privacy) Moving an idea to "Me" in the editor moved it first and saved the edits second, so the gift sat on the public wishlist as "wanted" with its old title and private note until the save landed — and stayed there if the save failed, even with a non-public status like "received" chosen. The editor now saves on the private side first, and `POST /items/{id}/move` takes the destination status so the move lands with it in one commit. The public warning (inline and the confirm) now only shows when the gift will be "wanted", and switching a given idea to the wishlist preselects "received" as a drag does. Pinned in `test_a_move_can_land_with_a_status_that_never_passes_through_public` and `e2e/gifts.spec.js`. — closed 2026-11-13

- The 2026-11-13 poker review closed three engine bugs, pinned in `backend/tests/test_poker_game.py`. (1) Heads-up, a small blind with fewer chips than the blind went all-in on the post and was left to act, where only a fold was accepted — multiplayer had nothing to move the hand on; the board now runs out when nobody can bet, and the turn otherwise passes to a player who can act. (2) A short all-in let players who had already acted re-raise; they can now only call or fold the difference (`raise_allowed` in the state, and bots call instead of a rejected raise that fell back to a fold). (3) A winner everyone folded to had their hole cards shown to the table; they stay hidden unless the hand went to a contested showdown. Also: the Raise button was disabled when a stack exactly covered the minimum raise. — closed 2026-11-13

- (fantasy week) The weekly recap decided win/loss/tie from the margin rounded to a tenth, so a game ESPN scored 100.04–100.00 read as a tie on both sides (and dropped out of the win/loss awards); the slate also crowned the home team on any tie. Results now follow ESPN's stored `winner` (which settles its tiebreakers too), and scores and margins carry ESPN's two decimals. Pinned in `test_a_week_result_is_espns_call_to_the_hundredth`. — closed 2026-11-13

- The 2026-11-13 Castle Defense review: two posts of an account's first run of the day (two tabs, or the signed-out run auto-posting as another finishes) broke the one-row-per-day constraint during the replay and 500'd, losing that run; the loser now counts against the winner's row (`test_two_first_runs_posted_at_once_both_count`). Also removed the Patch 2.0 two-engine switch (`castleDefenseGameRules3.js`): every day now plays and replays on the current engine, so older days' maps and allotments changed. A browser's saved record is stamped with the engine's RULES, so a best from older rules is dropped instead of lingering. — closed 2026-11-13

- The 2026-11-13 portfolio review closed ten findings, eight pinned at the end of `backend/tests/test_portfolio_api.py`.
  (1) "Replace my saved trades" with a file whose every row was skipped deleted the whole history; an upload with no usable rows now changes nothing.
  (2) BTC/ETH in a holdings snapshot were priced as stocks — the Grayscale mini trusts trading as `BTC` and `ETH`; snapshot rows for always-crypto symbols are crypto.
  (3) The value chart let an oversold sell drive shares negative, so every later point sat below the breakdown; sells are capped as in `build_positions`.
  (4) A security closed before the snapshot and bought again after it blanked the chart's invested line for good; the snapshot now resets shares and cost on its day (and a weekend snapshot is applied before Monday's trades, not after).
  (5) A no-ticker security ("IBIT call $100") 404'd on its holding page because the lookup was uppercased.
  (6) The same dividend from two feeds counted twice; dividends are paired across sources by amount like trades.
  (7) The realized-gains CSV ignored snapshot lots, so sales took later buys' lots and their terms; snapshot shares go first, term "Unknown".
  (8) A failed company-name lookup was cached until restart; it's asked again after six hours.
  (9) Reopening a holding after editing its trades showed the old data. (10) Out-of-order trade-list responses could replace a newer filter's rows. — closed 2026-11-13

- (passkeys) Open sign-in challenges were capped at 2,000 site-wide and the cap refused new ones, so one anonymous script calling `POST /login/passkey/options` held every slot and passkey sign-in and setup 429'd for everyone; challenges now carry a hashed client key, each visitor keeps at most 10, and a full table drops its oldest instead of refusing. Also: a passkey removed on the account page but still offered by the device counted as a failed login (enough of them locked that network out of passwords) and now returns `unknownCredential` so the page can ask the browser to forget it; and the login page restarts passkey autofill after the button flow fails. Pinned in `backend/tests/test_passkeys.py`. — closed 2026-10-25

- The 2026-10-15 whole-codebase review closed ten findings, each pinned in `backend/tests/test_review_regressions.py`.
  (1) `GET /api/stocks/{ticker}` echoed the provider exception, whose request URL carries `apiKey=`, so any signed-up member could read the Polygon key; details are now generic and provider errors are redacted. Rotate the key — it was exposed.
  (2) Any signed-in request cleared its IP's auth-failure count, at the origin and the edge, so a free account reset the login rate limit between guesses; only a correct password clears it now.
  (3) `secrets.compare_digest` on non-ASCII `str` raised, so a member named like "straße" could never log in and any non-ASCII Basic header, session signature or poker token was a 500; comparisons are on UTF-8 bytes.
  (4) `POST /api/poker/games/{id}/next-hand` accepted the multiplayer lobby, letting a guest start the game around the host-only `/start`.
  (5) The stocks routes, craps `/translate` and `POST /api/analytics/events` ran blocking I/O inside coroutines on the single uvicorn worker; they are plain `def` now.
  (6) The session cookie's `Secure` flag read `request.url.scheme`, which is `http` behind the Railway proxy; `X-Forwarded-Proto` counts too.
  (7) All five casino workers precached `site-nav.js?v=18` while pages loaded `v=19` (three also missed `analytics.js`) — the fourth time; a pytest guard now checks every page asset is precached.
  (8) The rankings player search did not escape LIKE wildcards. (9) `get_block` passed unvalidated input into the provider URL path. — closed 2026-10-15

- (fantasy CSS) `hidden` did not hide two elements, because a class setting `display` outranks the UA `[hidden]` rule: `#shareLink` on the rankings board (`.button` is `inline-flex`, so "View shared board" showed on unpublished boards) and the week board's stepper (`.week-step`). Every DOM test asserting `el.hidden === true` passed the whole time; only opening a browser showed it. `fantasy/draft-order/style.css` had carried `[hidden] { display: none !important; }` for the same reason since it was written — the other three fantasy stylesheets now do too, with `fantasy/tests/hidden-guard.test.js` keeping the next one honest (that test was removed with the unit suites on 2026-09-24; nothing guards this now). — closed 2026-09-06

- (fantasy API) `POST /api/fantasy/chat` carried a demo-mode branch that no UI could reach: the panel moved to the members-only league hub in the dashboard redesign, and demo mode means anonymous. Deleting the branch alone would have been worse than leaving it — `answer_demo_chat` was the only thing keeping an anonymous caller out of the model — so the route is now member-gated (JSON 403, mirroring `fantasy_league.require_member`) and the demo path is gone. `_answer_with_local_router` stays: it is also the no-key fallback. — closed 2026-09-05

- The 2026-08-30 fantasy review closed three findings (`reviews/2026-08-30-fantasy.md`).
  (1) `GET /api/fantasy/players/search` ordered a substring match over the whole
  Sleeper catalog alphabetically, so "Allen" returned five first-name Allens and
  never Josh Allen inside the dashboard's 8-result limit, and "Hill" returned Andy
  Phillips but no Tyreek Hill; it now ranks on a word-boundary match then
  season-long projected points, and escapes LIKE wildcards.
  (2) The market board's `partial_pairs` caveat only fired when *half* a category
  was quoted, so a category with no market at all was silently dropped from the
  implied total while the projection still counted it — 23 of 38 RBs scored on
  rushing alone with no warning, making the Edge column read as market
  disagreement when it was missing data. Added `missing_pairs`/`edge_is_qualified`
  with an asymmetric per-position expectation, distinct copy for the two states,
  and a marked Edge cell.
  (3) `_consensus_price` was defined twice in `fantasy_data.py`; the later
  1-argument definition shadowed the earlier 3-argument one, so
  `GET /api/fantasy/games/{id}/lines/history?market=h2h` raised a TypeError on
  every call. Renamed to `_consensus_price_for_outcome` and delegated to the
  probability-space consensus; contract test now walks all three markets. This is
  the second dead-endpoint 500 found this way after `/trending` — see the open
  item below. — closed 2026-08-30

- The 2026-08-23 complete-project review closed fail-open schema migrations/readiness, member-session revocation, 24-hour stale stock quotes, missing live company profiles, immutable unversioned PWA manifests, and release-version drift. Regression coverage was added for each production-only path. — closed 2026-08-23
- Reconciled the July intake against the implementation: shared hardened client-IP parsing, tournament buy-back guards, legal progression snapping, expired rate-limit key eviction, folded-card privacy, backslash redirect rejection, one-roll placement state, small legal odds, read-only poker polling, bounded chat-session LRU storage, POST-only logout, and zero-chip deal filtering were already shipped and are no longer listed as open. — closed 2026-08-23
- (fantasy API) `GET /api/fantasy/trending` returned a 500 on every call: the route's `-> Dict[str, List[Dict[str, Any]]]` return annotation is used by FastAPI as the response model, but the body echoes `kind` back as a string. Nothing on the site called the route, so it failed silently since it was written. Annotation widened to `Dict[str, Any]`; regression test in `backend/tests/test_fantasy_api.py`. — closed 2026-08-22
- (backend) Naive-UTC timestamps were serialized without a `Z` outside the draft-order game, so `new Date()` parsed them as local time. Worst case was the rankings board: `formatSavedAt` clamps negative ages to zero, so every board read "Saved just now" for the first ~5 hours in US Central. Added `iso_utc` beside `utc_now` in `backend/app/database.py` and routed `fantasy_rankings_board.py`, `fantasy_league_data.py`, `fantasy_data.py` and the admin log rows through it; `draft_order_game._iso_utc` and `admin._iso` now delegate to it rather than reimplementing it. Regression tests walk whole response payloads so a newly added timestamp field is covered too. — closed 2026-08-22
- (casino PWAs) Service-worker `STATIC_ASSETS` drifted from the versions the pages request, so those assets were never actually precached: `/shared/casino-theme.css` (pages v=3, workers v=2) across poker/craps/blackjack/craps-strategy, plus `blackjack/style.css` (v=15 vs v=13), `craps/style.css` (v=28 vs v=26) and `craps-strategy/style.css` (v=3 vs v=2). This is the third time this drift has shipped. Realigned every worker and added `shared/tests/asset-versions.test.js` to fail the build on any future mismatch (removed with the unit suites on 2026-09-24; nothing guards this now). — closed 2026-08-22
- (high card flush) `da64cb7` changed `app.js` without bumping its `?v=1`, so the stale-while-revalidate worker served the old script on the first load after deploy and the dealer-reveal fix appeared only on a second visit. Bumped to `?v=2` in both the page and the worker. — closed 2026-08-22
- (admin) The Members metric tiles were computed from the filtered query, so filtering to "active" made the Inactive tile read 0 as though no deactivated accounts existed. `total`/`active`/`inactive` are now roster-wide and a new `matched` field carries the filter count for the "N of M" status line. — closed 2026-08-22

- Shared nav cache version drift across poker and blackjack was resolved by bumping all shared nav stylesheet references to `?v=11`. — closed 2026-07-03
- Original 2026-05-27 audit findings not listed above were resolved by the `Fix audit bugs`, `Fix bug audit regressions`, and `bugs` commits.
- Follow-up review fixes through 2026-06-26 closed the Vercel `/api/craps/*` public-route drift, poker frontend raise-size contract bug, public analytics metadata validation, Bitcoin live-route event-loop blocking, stock compare day-change data fetching, EPS trend field drift, stale craps service-worker cache entries, Polygon zero-value earnings extraction, and poker WebSocket pre-subscribe authentication.
- (blackjack) Every completed round debited the bet regardless of outcome: `blackjack/app.js` recorded the session before persisting the round's ending balance, so its own `CasinoProfile.onChange` listener re-entered on the stale pre-round bankroll and clobbered the win. Fixed by persisting the bankroll first and adding an `isPersistingOwnBankroll` re-entrancy guard around both profile writes; added `blackjack/tests/appBankrollSync.test.js` as a regression test. Also fixed a related bug found while testing this: `CasinoProfile.setBankroll`/`getBankroll` floored to whole dollars, silently discarding the $0.50 from every 3:2 blackjack payout on a $5/$25 bet — changed to round to the nearest cent (`shared/casino-profile.js`, `shared/tests/casino-profile.test.js`). — closed 2026-07-09
- (docs) Dropped the `/README.md` link from `docs/index.html`'s source-docs list; it 404s in production (confirmed `ARCHITECTURE.md`/`DEPLOY.md` at the same root level serve fine, so this is specific to that filename) and nothing else in the page depended on it. — closed 2026-07-09
- (stock research) `initMagneticButtons` in `stock-research/app.js` now excludes buttons inside `.site-nav` so the shared hamburger button no longer shifts/ghosts under the cursor. — closed 2026-07-09
- (bitcoin chat) The manual "chat" toggle now scrolls `#chatPanel` into view on stacked (≤920px) layouts when opening, matching the existing behavior in `askChat()`. — closed 2026-07-09
- (bitcoin chat) Fixed demo-mode intent routing in `backend/app/services/bitcoin_ai.py`: `_looks_conceptual` excluded any message containing "block"/"blocks" from being treated as conceptual, so "How does mining work? Who adds new blocks..." matched the block-lookup keyword branch and returned a block data card instead of the existing canned mining explanation. Moved the conceptual check ahead of the block/latest/height branch and dropped "block" from the exclusion list. — closed 2026-07-09
- (poker) `.opponent-personality` style labels ("LOOSE-PASSIVE", "STANDARD", etc.) now truncate with an ellipsis instead of clipping mid-word ("LOOSE-PA", "STANDARI") — the parent `.opponent-name`'s `text-overflow: ellipsis` didn't apply to this nested `display: block` child, so it needed its own overflow/ellipsis rule. — closed 2026-07-09
- (repo) Deleted the orphaned `resume/Resume2026.html`; every résumé link on the site already points at `/assets/Resume2026.pdf`. — closed 2026-07-09
