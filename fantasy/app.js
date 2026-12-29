// The section's main page: NFL stats, with the reader's league below them
// (league.js). Five views (teams, players, matchups, games, injuries) and
// three detail pages (player, team, game), all addressed by the query string
// so any of them can be linked to. Data comes from /api/fantasy/nfl, which
// derives it from nflverse's files.
(function () {
    "use strict";

    const F = window.NflFormat;
    const C = window.NflCharts;
    const API = `${window.API_ORIGIN || ""}/api/fantasy/nfl`;
    const VIEWS = { teams: "Teams", players: "Players", matchups: "Matchups", games: "Games", injuries: "Injuries" };
    const WINDOWS = { season: "Season", last4: "Last 4 weeks" };
    const SCORING = { half: "Half PPR", ppr: "PPR", std: "Standard" };
    const PAGE = 40;
    const TEAMS = 10;

    const $ = (id) => document.getElementById(id);
    const viewEl = $("view");

    let overview = null; // { seasons, season, updated_at, teams }
    let params = new URLSearchParams();
    let routeSeq = 0;
    let everyTeam = false; // the teams table, opened up; survives a re-sort

    // ── small helpers ───────────────────────────────────────────────────

    // h("a.name", { href }, child, ...): text children are set as text, so
    // nothing fetched is ever parsed as markup.
    function h(spec, attrs, ...children) {
        const [tag, ...classes] = spec.split(".");
        const node = document.createElement(tag);
        if (classes.length) node.className = classes.join(" ");
        Object.entries(attrs || {}).forEach(([key, value]) => {
            if (value == null || value === false) return;
            if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else if (key === "style") node.style.cssText = value;
            else node.setAttribute(key, value === true ? "" : value);
        });
        children.flat(Infinity).forEach((child) => child != null && child !== false && node.append(child));
        return node;
    }

    async function getJson(path, query = {}) {
        const search = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== ""));
        const response = await fetch(`${API}${path}${search.size ? `?${search}` : ""}`);
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(typeof body.detail === "string" ? body.detail : `Request failed with ${response.status}`);
        }
        return response.json();
    }

    const get = (key, fallback) => params.get(key) || fallback;
    const pick = (key, options, fallback) => (params.get(key) in options ? params.get(key) : fallback);
    const season = () => Number(params.get("season")) || overview.season;
    const scoring = () => pick("scoring", SCORING, "half");

    // A link inside the page. Season and scoring travel with you.
    function href(next) {
        const search = new URLSearchParams();
        Object.entries(next).forEach(([k, v]) => v != null && search.set(k, v));
        ["season", "scoring"].forEach((k) => params.get(k) && !search.has(k) && search.set(k, params.get(k)));
        return `?${search}`;
    }

    // Change filters in place: no new history entry, no scroll.
    function setParams(changes) {
        Object.entries(changes).forEach(([k, v]) => (v == null ? params.delete(k) : params.set(k, v)));
        history.replaceState(null, "", `?${params}`);
        route(false);
    }

    const team = (abbr) => overview.teams[abbr] || { team: abbr, name: abbr, nick: abbr };
    const logo = (abbr, size = 22) => (team(abbr).logo
        ? h("img.logo", { src: team(abbr).logo, alt: "", width: size, height: size, loading: "lazy" }) : null);
    const teamLink = (abbr, text) => h("a.team-link", { href: href({ team: abbr }) }, logo(abbr), h("span", {}, text || abbr));
    const playerLink = (p) => h("a.player-link", { href: href({ player: p.id }) },
        h("strong", {}, p.name), h("small", {}, `${p.pos} · ${p.team}`));

    // ── shared pieces ───────────────────────────────────────────────────

    function chips(label, options, active, onPick) {
        return h("div.chips", { role: "group", "aria-label": label }, Object.entries(options).map(([key, text]) =>
            h("button.chip", { type: "button", "aria-pressed": String(key === active), onclick: () => onPick(key) }, text)));
    }

    function card(title, ...children) {
        return h("section.card", {}, title && h("h2", {}, title), ...children);
    }

    function legend(...items) {
        return h("p.legend", {}, items.map(([color, text]) => h("span", {}, h("i", { style: `background:${color}` }), text)));
    }

    // A sortable table. `lead` draws the first cell; the rest follow
    // `columns`, shaded by standing among `field` (the rows that count).
    function dataTable({ columns, rows, field = rows, lead, leadLabel, leadKey, sort, dir, limit, extra }) {
        const sorted = F.sortRows(rows, sort, dir);
        const shown = limit ? sorted.slice(0, limit) : sorted;
        const standings = new Map(columns.map((col) => [col.key, field.map((row) => row[col.key])]));
        const sortBy = (key, first) => setParams({ sort: key, dir: key === sort ? (dir > 0 ? "desc" : "asc") : first });
        const head = (key, label, first, cls) => h(`th${cls}`, {
            scope: "col", "aria-sort": key === sort ? (dir > 0 ? "ascending" : "descending") : "none",
        }, h("button", { type: "button", onclick: () => sortBy(key, first) }, label));
        return h("div.table-wrap", { tabindex: 0, role: "region", "aria-label": `${leadLabel} table` }, h("table.data", {},
            h("thead", {}, h("tr", {},
                h("th.rank", { scope: "col" }, "#"),
                head(leadKey, leadLabel, "asc", ".lead"),
                extra && h("th", { scope: "col" }, extra.label),
                columns.map((col) => head(col.key, col.label, col.dir < 0 ? "asc" : "desc", "")))),
            h("tbody", {}, shown.map((row, i) => h("tr", {},
                h("td.rank", {}, String(i + 1)),
                h("th.lead", { scope: "row" }, lead(row)),
                extra && h("td", {}, extra.cell(row)),
                columns.map((col) => {
                    const shade = F.heat(F.standing(standings.get(col.key), row[col.key], col.dir));
                    return h("td", { style: shade && `background:${shade}`, class: col.key === sort ? "is-sorted" : null }, col.format(row[col.key]));
                }))))));
    }

    // The sort in the URL if this table has that column, else its default.
    function sortFor(columns, leadKey) {
        const asked = params.get("sort");
        const col = columns.find((entry) => entry.key === asked);
        const key = col || asked === leadKey ? asked : columns[0].key;
        const natural = key === leadKey || columns.find((entry) => entry.key === key)?.dir < 0 ? "asc" : "desc";
        const dir = key === asked ? get("dir", natural) : natural;
        return { sort: key, dir: dir === "asc" ? 1 : -1 };
    }

    // Rank within the league as a bar: full is first.
    function rankRow(label, value, rank, of) {
        const good = 1 - (rank - 1) / Math.max(1, of - 1);
        return h("li.rank-row", {},
            h("span.rank-row__label", {}, label), h("span.rank-row__value", {}, value),
            h("span.rank-row__track", { "aria-hidden": "true" }, h("i", { style: `width:${Math.max(3, good * 100)}%` })),
            h("span.rank-row__rank", {}, F.ordinal(rank)));
    }

    const tile = (label, value, note) => h("div.tile", {}, h("span", {}, label), h("strong", {}, value), note && h("small", {}, note));

    // ── teams ───────────────────────────────────────────────────────────

    const PLAY_TYPES = { epa: "All plays", pepa: "Passing", repa: "Rushing" };

    async function teamsView() {
        const windowKey = pick("window", WINDOWS, "season");
        const kind = pick("plays", PLAY_TYPES, "epa");
        const set = pick("set", F.TEAM_SETS, "Overview");
        const data = await getJson("/teams", { season: season(), window: windowKey });
        const columns = F.TEAM_SETS[set].filter((col) => windowKey === "season" || col.key !== "srs");
        const { sort, dir } = params.get("sort") ? sortFor(columns, "name") : { sort: columns.some((col) => col.key === "srs") ? "srs" : columns[0].key, dir: set === "Defense" ? 1 : -1 };
        const placed = data.teams.filter((t) => t[`off_${kind}`] != null); // nobody, before a season's first game
        const chart = h("div.chart");
        const board = h("div");
        const paint = () => board.replaceChildren(...[
            dataTable({
                columns, rows: data.teams, sort, dir, limit: everyTeam ? null : TEAMS, leadLabel: "Team", leadKey: "name",
                lead: (row) => teamLink(row.team, row.nick),
                extra: { label: "Record", cell: (row) => F.record([row.wins, row.losses, row.ties]) },
            }),
            !everyTeam && data.teams.length > TEAMS && h("button.more", { type: "button", onclick: () => { everyTeam = true; paint(); } }, `Show all ${data.teams.length}`),
        ].filter(Boolean));
        paint();
        const page = [
            h("div.filters", {}, chips("Weeks", WINDOWS, windowKey, (key) => setParams({ window: key }))),
            placed.length > 1 && card("Team efficiency", chips("Plays", PLAY_TYPES, kind, (key) => setParams({ plays: key })), chart),
            card("Team stats",
                chips("Columns", Object.fromEntries(Object.keys(F.TEAM_SETS).map((k) => [k, k])), set, (key) => setParams({ set: key, sort: null, dir: null })),
                board),
        ];
        return [page, () => placed.length > 1 && C.scatter(chart, {
            points: placed.map((t) => ({
                x: t[`off_${kind}`], y: t[`def_${kind}`], name: t.name, logo: t.logo, href: href({ team: t.team }),
                lines: [`Offense ${F.signed(2)(t[`off_${kind}`])}`, `Defense ${F.signed(2)(t[`def_${kind}`])}`, F.record([t.wins, t.losses, t.ties])],
            })),
            xLabel: "Offense EPA per play → better", yLabel: "Defense EPA per play → better",
            flipY: true, means: true, format: F.signed(2),
        })];
    }

    // ── players ─────────────────────────────────────────────────────────

    async function playersView() {
        const group = pick("pos", F.GROUP_LABELS, "WR");
        const windowKey = pick("window", WINDOWS, "season");
        const everyone = params.get("show") === "all";
        const fantasy = F.FANTASY_GROUPS.includes(group);
        const data = await getJson("/players", { season: season(), group, window: windowKey, scoring: scoring() });
        const sets = F.setsFor(group, windowKey);
        const set = pick("set", sets, Object.keys(sets)[0]);
        const columns = sets[set];
        const regulars = data.players.filter((p) => p.regular);
        const rows = everyone ? data.players : regulars;
        const { sort, dir } = sortFor(columns, "name");
        const chart = h("div.chart");

        const board = h("div");
        let limit = PAGE;
        const paint = () => board.replaceChildren(...[
            dataTable({
                columns, rows, field: regulars, sort, dir, limit, leadLabel: "Player", leadKey: "name", lead: playerLink,
                extra: { label: "G", cell: (row) => String(row.g) },
            }),
            rows.length > limit && h("button.more", { type: "button", onclick: () => { limit = Infinity; paint(); } }, `Show all ${rows.length}`),
        ].filter(Boolean));
        paint();

        const page = [
            h("div.filters", {},
                chips("Position", F.GROUP_LABELS, group, (key) => setParams({ pos: key, set: null, sort: null, dir: null })),
                chips("Weeks", WINDOWS, windowKey, (key) => setParams({ window: key })),
                fantasy && chips("Scoring", SCORING, scoring(), (key) => setParams({ scoring: key }))),
            fantasy && regulars.length > 3 && card(`${group} points per game, actual and expected`, chart),
            card(`${F.GROUP_LABELS[group]} leaders`,
                h("div.card__bar", {},
                    Object.keys(sets).length > 1 ? chips("Columns", Object.fromEntries(Object.keys(sets).map((k) => [k, k])), set, (key) => setParams({ set: key, sort: null, dir: null })) : h("span"),
                    chips("Players", { regulars: "Regulars", all: "Everyone" }, everyone ? "all" : "regulars", (key) => setParams({ show: key === "all" ? "all" : null }))),
                rows.length ? board : h("p.empty", {}, "No players yet.")),
        ];
        return [page, () => {
            if (!chart.isConnected) return;
            const points = regulars.filter((p) => p.fpg != null && p.xfpg != null);
            if (points.length < 2) return;
            // Name the leaders and the biggest gaps either way.
            const named = new Set([
                ...F.sortRows(points, "fpg", -1).slice(0, 8), ...F.sortRows(points, "fpoe", -1).slice(0, 4),
                ...F.sortRows(points, "fpoe", 1).slice(0, 4),
            ]);
            C.scatter(chart, {
                points: points.map((p) => ({
                    x: p.xfpg, y: p.fpg, name: p.name, href: href({ player: p.id }),
                    label: named.has(p) ? p.name.split(" ").slice(1).join(" ") : null,
                    lines: [`${p.pos} · ${p.team}`, `Actual ${F.fixed(1)(p.fpg)}`, `Expected ${F.fixed(1)(p.xfpg)}`],
                })),
                xLabel: "Expected points per game", yLabel: "Actual points per game", diagonal: true, format: F.plain,
            });
        }];
    }

    // ── matchups ────────────────────────────────────────────────────────

    async function matchupsView() {
        const windowKey = pick("window", WINDOWS, "season");
        const data = await getJson("/matchups", { season: season(), window: windowKey, scoring: scoring() });
        const rows = data.defenses.map((d) => ({
            team: d.team, name: team(d.team).nick, next: d.next,
            ...Object.fromEntries(Object.entries(d.allowed).map(([pos, cell]) => [pos, cell.avg])),
        }));
        // Shaded from the point of view of the player facing them.
        const columns = F.FANTASY_GROUPS.map((pos) => ({ key: pos, label: pos, format: F.fixed(1), dir: 1 }));
        const { sort, dir } = sortFor(columns, "name");
        const live = rows.some((row) => row.next);
        return [[
            h("div.filters", {},
                chips("Weeks", WINDOWS, windowKey, (key) => setParams({ window: key })),
                chips("Scoring", SCORING, scoring(), (key) => setParams({ scoring: key }))),
            card("Fantasy points allowed per game", dataTable({
                columns, rows, sort, dir, leadLabel: "Defense", leadKey: "name",
                lead: (row) => teamLink(row.team, row.name),
                extra: live ? { label: `Week ${data.week} opponent`, cell: (row) => (row.next ? teamLink(row.next) : F.DASH) } : null,
            }), legend([C.COLORS.a, "Allows more"], [C.COLORS.b, "Allows less"])),
        ]];
    }

    // ── games ───────────────────────────────────────────────────────────

    function gameCard(game) {
        const done = game.hs != null;
        const side = (entry, score, implied, won) => h(`div.game__side${won ? ".is-winner" : ""}`, {},
            teamLink(entry.team, team(entry.team).nick), h("small", {}, F.record(entry.record)),
            h("strong", {}, done ? String(score) : implied == null ? "" : F.fixed(1)(implied)));
        const facing = (label, offense, defense, key) => h("tr", {},
            h("th", { scope: "row" }, label),
            [offense.ranks[`off_${key}`], defense.ranks[`def_${key}`]].map((rank) => h("td", {
                style: `background:${F.heat(rank ? 1 - (rank - 1) / 15.5 : 0)}`,
            }, rank ? F.ordinal(rank) : F.DASH)));
        return h("article.game", {},
            h("p.game__when", {}, h("span", {}, done ? `Final${game.ot ? " (OT)" : ""}` : F.gameDate(game.date, game.time)),
                done ? h("span", {}, F.gameDate(game.date)) : h("span", {}, "Implied pts")),
            side(game.away, game.as, game.implied_away, done && game.as > game.hs),
            side(game.home, game.hs, game.implied_home, done && game.hs > game.as),
            game.spread != null && h("p.game__line", {},
                `${game.spread >= 0 ? game.home.team : game.away.team} ${F.spread(Math.abs(game.spread))}`, h("span", {}, `Total ${game.total ?? F.DASH}`)),
            !done && h("table.game__ranks", {},
                h("thead", {}, h("tr", {}, h("td"), h("th", { scope: "col" }, "Offense"), h("th", { scope: "col" }, "Defense"))),
                h("tbody", {},
                    facing(`${game.away.team} pass`, game.away, game.home, "pepa"), facing(`${game.away.team} run`, game.away, game.home, "repa"),
                    facing(`${game.home.team} pass`, game.home, game.away, "pepa"), facing(`${game.home.team} run`, game.home, game.away, "repa"))),
            done && h("a.game__more", { href: href({ game: game.id }) }, "Game details"));
    }

    async function gamesView() {
        const data = await getJson("/games", { season: season(), week: params.get("week") });
        const index = data.weeks.findIndex((w) => w.w === data.week);
        const step = (offset, text, label) => h("button.chip", {
            type: "button", "aria-label": label, disabled: !data.weeks[index + offset],
            onclick: () => setParams({ week: data.weeks[index + offset].w }),
        }, text);
        const select = h("select.select", { "aria-label": "Week", onchange: (event) => setParams({ week: event.target.value }) },
            data.weeks.map((w) => h("option", { value: w.w, selected: w.w === data.week }, F.weekLabel(w.w, w.type))));
        return [[
            h("div.filters", {}, h("div.chips", {}, step(-1, "‹", "Previous week"), select, step(1, "›", "Next week"))),
            h("div.games", {}, data.games.map(gameCard)),
        ]];
    }

    // ── injuries ────────────────────────────────────────────────────────

    const STATUS_RANK = { Out: 0, Doubtful: 1, Questionable: 2 };

    function injuryList(players) {
        return h("div.table-wrap", { tabindex: 0, role: "region", "aria-label": "Injury report" }, h("table.data.data--text", {},
            h("thead", {}, h("tr", {}, ["Player", "Game status", "Injury", "Practice", "Snaps"].map((t) => h("th", { scope: "col" }, t)))),
            h("tbody", {}, players.map((p) => h("tr", {},
                h("th.lead", { scope: "row" }, !p.known ? h("span.player-link", {}, h("strong", {}, p.name), h("small", {}, `${p.pos} · ${p.team}`)) : playerLink(p)),
                h("td", {}, p.status ? h(`span.status.status--${p.status.toLowerCase()}`, {}, p.status) : F.DASH),
                h("td", {}, p.injury || F.DASH), h("td", {}, p.practice || F.DASH),
                h("td", {}, p.snap == null ? F.DASH : F.percent(p.snap)))))));
    }

    async function injuriesView() {
        const data = await getJson("/injuries", { season: season() });
        const groups = { fantasy: "QB, RB, WR, TE", all: "Everyone" };
        const group = pick("who", groups, "fantasy");
        const club = params.get("club") || "";
        const rows = data.players
            .filter((p) => group === "all" || F.FANTASY_GROUPS.includes(p.group || p.pos))
            .filter((p) => !club || p.team === club)
            .sort((a, b) => (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3) || (b.snap || 0) - (a.snap || 0));
        return [[
            h("div.filters", {}, chips("Players", groups, group, (key) => setParams({ who: key })),
                h("select.select", { "aria-label": "Team", onchange: (event) => setParams({ club: event.target.value || null }) },
                    h("option", { value: "" }, "All teams"),
                    Object.values(overview.teams).sort((a, b) => a.name.localeCompare(b.name))
                        .map((t) => h("option", { value: t.team, selected: t.team === club }, t.name)))),
            card(data.week ? `Injury report, week ${data.week}` : "Injury report",
                rows.length ? injuryList(rows) : h("p.empty", {}, "Nobody listed.")),
        ]];
    }

    // ── player page ─────────────────────────────────────────────────────

    const LOG = {
        QB: [["cmp", "Cmp"], ["att", "Att"], ["pyd", "Pass yds"], ["ptd", "Pass TD"], ["int", "INT"], ["sk", "Sacks"], ["car", "Car"], ["ryd", "Rush yds"], ["rtd", "Rush TD"]],
        RB: [["car", "Car"], ["ryd", "Rush yds"], ["rtd", "Rush TD"], ["tgt", "Tgt"], ["rec", "Rec"], ["recyd", "Rec yds"], ["rectd", "Rec TD"], ["rzc", "Red zone car"]],
        WR: [["tgt", "Tgt"], ["rec", "Rec"], ["recyd", "Yds"], ["rectd", "TD"], ["ray", "Air yds"], ["yac", "YAC"], ["rzt", "Red zone tgt"]],
        K: [["fgm", "FG"], ["fga", "Att"], ["fg50", "50+"], ["xpm", "XP"], ["xpa", "XP att"]],
        D: [["sn", "Snaps"], ["tkl", "Tackles"], ["solo", "Solo"], ["tfl", "TFL"], ["dsk", "Sacks"], ["qbh", "QB hits"], ["dint", "INT"], ["pd", "PD"], ["ff", "FF"]],
    };
    LOG.TE = LOG.WR;

    async function playerView(id) {
        const data = await getJson(`/players/${encodeURIComponent(id)}`, { season: season(), scoring: scoring() });
        const p = data.player, bio = p.bio, fantasy = F.FANTASY_GROUPS.includes(p.group);
        document.title = `${p.name} — NFL Stats`;
        const facts = [
            bio.number && `#${bio.number}`, F.age(bio.born) && `Age ${F.age(bio.born)}`, F.height(bio.height), bio.weight && `${bio.weight} lb`,
            bio.college, bio.draft_number ? `Pick ${bio.draft_number}, ${bio.rookie_year} (${bio.draft_club})` : bio.rookie_year && `Undrafted, ${bio.rookie_year}`,
        ].filter(Boolean);
        const chart = h("div.chart");
        const barKey = fantasy ? "fpts" : p.group === "K" ? "fgm" : "tkl";
        const barName = fantasy ? "Actual" : p.group === "K" ? "Field goals" : "Tackles";
        const ranks = Object.entries(data.ranks).sort((a, b) => a[1] - b[1]).map(([key, rank]) => {
            const col = F.columnFor(p.group, key);
            return col && rankRow(col.label, col.format(data.stats[key]), rank, data.ranked);
        }).filter(Boolean);
        const columns = LOG[p.group] || LOG.D;
        const tiles = fantasy
            ? [["Points per game", F.fixed(1)(data.stats.fpg), data.ranks.fpg && `${p.group} ${F.ordinal(data.ranks.fpg)}`],
                ["Expected per game", F.fixed(1)(data.stats.xfpg)], ["Snaps", F.percent(data.stats.snap)], ["Games", F.plain(data.stats.g)]]
            : [["Games", F.plain(data.stats.g)], ...Object.values(F.setsFor(p.group, "season"))[0].slice(0, 3).map((col) => [col.label, col.format(data.stats[col.key])])];
        const page = [
            h("header.detail", {},
                p.photo && h("img.detail__photo", { src: p.photo, alt: "", onerror: (event) => event.target.remove() }),
                h("div", {}, h("h2", {}, p.name), h("p", {}, teamLink(p.team, team(p.team).name), ` · ${p.pos}`), h("p.detail__facts", {}, facts.join(" · ")),
                    data.injury && h("p.detail__injury", {}, [data.injury.status || `Practice: ${data.injury.practice}`, data.injury.injury].filter(Boolean).join(", ")))),
            fantasy && h("div.filters", {}, chips("Scoring", SCORING, scoring(), (key) => setParams({ scoring: key }))),
            data.stats.g ? h("div.tiles", {}, tiles.map((t) => tile(...t))) : null,
            card(fantasy ? "Fantasy points by week" : `${barName} by week`, chart, fantasy && legend([C.COLORS.a, "Actual"], [C.COLORS.b, "Expected"])),
            h("div.split", {},
                ranks.length ? card(`Rank among ${data.ranked} ${F.GROUP_LABELS[p.group]} regulars`, h("ul.ranks", {}, ranks)) : null,
                data.upcoming.length ? card("Next games", h("table.data.data--text", {},
                    h("thead", {}, h("tr", {}, [["Week"], ["Opponent"], fantasy && [`Allowed to ${p.group}`], fantasy && ["Most allowed"]].filter(Boolean).map(([t]) => h("th", { scope: "col" }, t)))),
                    h("tbody", {}, data.upcoming.map((g) => h("tr", {}, h("td", {}, String(g.w)), h("td", {}, h("span.versus", {}, g.home ? "vs" : "at"), teamLink(g.opp)),
                        fantasy && h("td", { style: `background:${F.heat(g.rank ? 1 - (g.rank - 1) / 15.5 : 0)}` }, F.fixed(1)(g.allowed)), fantasy && h("td", {}, g.rank ? F.ordinal(g.rank) : F.DASH)))))) : null),
            card("Game log", h("div.table-wrap", { tabindex: 0, role: "region", "aria-label": "Game log" }, h("table.data", {},
                h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Week"), h("th", { scope: "col" }, "Opp"),
                    fantasy && [h("th", { scope: "col" }, "Pts"), h("th", { scope: "col" }, "Exp")], h("th", { scope: "col" }, "Snaps"), columns.map(([, label]) => h("th", { scope: "col" }, label)))),
                h("tbody", {}, data.log.slice().reverse().map((w) => h("tr", {},
                    h("td", {}, h("a", { href: href({ game: w.id }) }, String(w.w))), h("td", {}, w.opp),
                    fantasy && [h("td.is-sorted", {}, F.fixed(1)(w.fpts)), h("td", {}, F.fixed(1)(w.xfpts))],
                    h("td", {}, w.snp == null ? F.DASH : F.percent(w.snp * 100)),
                    columns.map(([key]) => h("td", {}, key === "dsk" ? String(w[key] || 0) : F.whole(w[key] || 0))))))))),
        ];
        return [page, () => C.columns(chart, {
            barName, format: F.plain,
            rows: data.log.map((w) => ({
                label: String(w.w), bar: w[barKey] || 0, dot: fantasy ? w.xfpts : null, href: href({ game: w.id }),
                lines: [`Week ${w.w}, ${w.opp}`, `${barName} ${w[barKey] || 0}`, fantasy && w.xfpts != null && `Expected ${F.fixed(1)(w.xfpts)}`],
            })),
        })];
    }

    // ── team page ───────────────────────────────────────────────────────

    async function teamView(abbr) {
        const data = await getJson(`/teams/${encodeURIComponent(abbr)}`, { season: season(), scoring: scoring() });
        const t = data.team, chart = h("div.chart");
        document.title = `${t.name} — NFL Stats`;
        const ranks = (set) => h("ul.ranks", {}, F.TEAM_SETS[set].filter((col) => t.ranks[col.key]).map((col) =>
            rankRow(col.label, col.format(t[col.key]), t.ranks[col.key], 32)));
        const results = data.schedule.filter((g) => g.pf != null);
        const page = [
            h("header.detail", {}, h("img.detail__logo", { src: t.logo, alt: "" }),
                h("div", {}, h("h2", {}, t.name), h("p", {}, `${F.record([t.wins, t.losses, t.ties])} · ${t.div}`))),
            h("div.tiles", {},
                tile("Points per game", F.fixed(1)(t.ppg), F.ordinal(t.ranks.ppg)), tile("Allowed per game", F.fixed(1)(t.papg), F.ordinal(t.ranks.papg)),
                tile("Vs spread", F.record(t.ats)), tile("Over-under", F.record(t.ou))),
            card("EPA per play by week", chart, legend([C.COLORS.a, "Offense"], [C.COLORS.b, "Allowed by defense"])),
            h("div.split", {}, card("Offense", ranks("Offense")), card("Defense", ranks("Defense"))),
            data.players.length ? card("Fantasy leaders", h("div.table-wrap", { tabindex: 0, role: "region", "aria-label": "Fantasy leaders" }, h("table.data", {},
                h("thead", {}, h("tr", {}, h("th.lead", { scope: "col" }, "Player"), ["G", "Pts/g", "Expected/g", "Snaps", "Carries", "Targets", "Target share", "TD"].map((x) => h("th", { scope: "col" }, x)))),
                h("tbody", {}, data.players.slice(0, 12).map((p) => h("tr", {}, h("th.lead", { scope: "row" }, playerLink(p)),
                    [String(p.g), F.fixed(1)(p.fpg), F.fixed(1)(p.xfpg), F.percent(p.snap), F.whole(p.car), F.whole(p.tgt), F.percent1(p.ts), F.whole(p.tds + (p.ptd || 0))].map((v) => h("td", {}, v)))))))) : null,
            h("div.split", {},
                card("Schedule", h("div.table-wrap", { tabindex: 0, role: "region", "aria-label": "Schedule" }, h("table.data.data--text", {},
                    h("thead", {}, h("tr", {}, ["Week", "Opponent", "Result", "Line"].map((x) => h("th", { scope: "col" }, x)))),
                    h("tbody", {}, data.schedule.map((g) => h("tr", {}, h("td", {}, String(g.w)), h("td", {}, h("span.versus", {}, g.home ? "vs" : "at"), teamLink(g.opp)),
                        h("td", {}, g.pf == null ? F.gameDate(g.date) : h("a", { href: href({ game: g.id }) }, `${g.pf > g.pa ? "W" : g.pf < g.pa ? "L" : "T"} ${g.pf}-${g.pa}`)),
                        h("td", {}, F.spread(g.line)))))))),
                card("Injuries", data.injuries.length ? injuryList(data.injuries) : h("p.empty", {}, "Nobody listed."))),
        ];
        return [page, () => results.length && C.lines(chart, {
            format: F.signed(1),
            series: [{ name: "Offense", color: C.COLORS.a, values: results.map((g) => g.off_epa) }, { name: "Defense", color: C.COLORS.b, values: results.map((g) => g.def_epa) }],
            rows: results.map((g) => ({
                label: String(g.w), href: href({ game: g.id }),
                lines: [`Week ${g.w} ${g.home ? "vs" : "at"} ${g.opp}, ${g.pf}-${g.pa}`, `Offense ${F.signed(2)(g.off_epa)}`, `Allowed ${F.signed(2)(g.def_epa)}`],
            })),
        })];
    }

    // ── game page ───────────────────────────────────────────────────────

    // The official description opens with the clock, which has its own column.
    const playText = (play) => (play.desc || "").replace(/^\([\d:]+\)\s*/, "");

    async function gameView(id) {
        const data = await getJson(`/games/${encodeURIComponent(id)}`, { scoring: scoring() });
        const g = data.game, away = data.box[g.away], home = data.box[g.home], chart = h("div.chart");
        document.title = `${g.away} at ${g.home} — NFL Stats`;
        const line = (p) => [
            p.att && `${p.cmp}/${p.att}, ${p.pyd} yds, ${p.ptd} TD, ${p.int} INT`, p.car && `${p.car} car, ${p.ryd} yds${p.rtd ? `, ${p.rtd} TD` : ""}`,
            p.tgt && `${p.rec}/${p.tgt} rec, ${p.recyd} yds${p.rectd ? `, ${p.rectd} TD` : ""}`,
        ].filter(Boolean).join(" · ");
        const rows = [
            ["Total yards", "yards", F.whole, 1], ["Plays", "plays", F.whole, 0], ["Yards per play", "ypp", F.fixed(1), 1], ["EPA per play", "epa", F.signed(2), 1],
            ["Pass EPA", "pepa", F.signed(2), 1], ["Rush EPA", "repa", F.signed(2), 1], ["Success", "succ", F.percent1, 1], ["Explosive plays", "xpl", F.percent1, 1],
            ["3rd down", "thirds", (v) => v.join("/"), 0], ["Sacked", "sacks", F.whole, -1], ["Turnovers", "to", F.whole, -1],
        ];
        const side = (abbr, score, won) => h(`div.score__side${won ? ".is-winner" : ""}`, {}, logo(abbr, 56), h("a", { href: href({ team: abbr }) }, team(abbr).nick), h("strong", {}, score == null ? "" : String(score)));
        const conditions = [F.weekLabel(g.w, g.type), F.gameDate(g.date, g.time), g.stadium, g.temp != null && `${g.temp}°F`, g.wind != null && `${g.wind} mph wind`,
            g.spread != null && `${g.spread >= 0 ? g.home : g.away} ${F.spread(Math.abs(g.spread))}`, g.total != null && `Total ${g.total}`].filter(Boolean);
        const page = [
            h("header.score", {}, h("h2.sr-only", {}, `${team(g.away).name} at ${team(g.home).name}`), side(g.away, g.as, g.as > g.hs),
                h("span.score__mid", {}, g.hs == null ? "at" : g.ot ? "Final (OT)" : "Final"), side(g.home, g.hs, g.hs > g.as)),
            h("p.conditions", {}, conditions.join(" · ")),
            data.flow.length ? card("Win probability", chart) : null,
            !data.leaders.length && !data.flow.length ? h("p.empty", {}, "Not played yet.") : null,
            h("div.split", {},
                away && home ? card("Team comparison", h("table.data.compare", {},
                    h("thead", {}, h("tr", {}, h("td"), h("th", { scope: "col" }, g.away), h("th", { scope: "col" }, g.home))),
                    h("tbody", {}, rows.map(([label, key, format, dir]) => h("tr", {}, h("th", { scope: "row" }, label), [[away, home], [home, away]].map(([mine, theirs]) =>
                        h("td", { class: dir && mine[key] != null && (mine[key] - theirs[key]) * dir > 0 ? "is-sorted" : null }, mine[key] == null ? F.DASH : format(mine[key]))))))) ) : null,
                data.leaders.length ? card(`Top fantasy scorers, ${SCORING[scoring()]}`, h("ul.leaders", {}, data.leaders.map((p) =>
                    h("li", {}, playerLink(p), h("strong", {}, F.fixed(1)(p.fpts)), h("small", {}, line(p)))))) : null),
            data.plays.length ? card("Biggest plays", h("ol.plays", {}, data.plays.map((p) => h("li", {},
                h("span.plays__when", {}, p.q > 4 ? "OT" : `Q${p.q}`, ` ${(p.clock || "").replace(/^0/, "")}`), logo(p.team), h("p", {}, playText(p)),
                h("strong", {}, `${F.signed(0)(p.wpa * 100)}%`))))) : null,
        ];
        return [page, () => data.flow.length && C.winProbability(chart, { flow: data.flow, plays: data.plays, home: g.home, away: g.away })];
    }

    // ── routing ─────────────────────────────────────────────────────────

    const RENDER = { teams: teamsView, players: playersView, matchups: matchupsView, games: gamesView, injuries: injuriesView };

    async function route(scroll) {
        const seq = ++routeSeq;
        params = new URLSearchParams(location.search);
        const detail = ["player", "team", "game"].find((key) => params.get(key));
        const view = pick("view", VIEWS, "teams");
        const parent = { player: "players", team: "teams", game: "games" }[detail] || view;
        document.title = "NFL Stats — Fantasy Football";
        C.hideTip();
        $("tabs").replaceChildren(...Object.entries(VIEWS).map(([key, label]) =>
            h("a.tab", { href: href({ view: key }), "aria-current": key === parent ? "page" : null }, label)));
        $("seasonSelect").value = String(season());
        // The league sits under the lists, not under one player or game.
        $("league").classList.toggle("is-off", Boolean(detail));
        viewEl.setAttribute("aria-busy", "true");
        try {
            const [page, after] = await (detail
                ? { player: playerView, team: teamView, game: gameView }[detail](params.get(detail)) : RENDER[view]());
            if (seq !== routeSeq) return;
            $("errorBanner").hidden = true;
            viewEl.replaceChildren(...page.flat().filter(Boolean));
            if (after) after();
            if (scroll) window.scrollTo(0, 0);
        } catch (error) {
            if (seq !== routeSeq) return;
            viewEl.replaceChildren();
            $("errorBanner").textContent = error.message === "Player not found" ? `No stats for that player in ${season()}.` : error.message;
            $("errorBanner").hidden = false;
        } finally {
            if (seq === routeSeq) viewEl.removeAttribute("aria-busy");
        }
    }

    document.addEventListener("click", (event) => {
        const link = event.target.closest?.("a[href]");
        if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = link.getAttribute("href");
        if (!target.startsWith("?")) return;
        event.preventDefault();
        history.pushState(null, "", target);
        route(true);
    });
    window.addEventListener("popstate", () => route(false));

    function setUpSearch() {
        const input = $("playerSearch"), list = $("searchResults");
        let timer = null, active = -1, seq = 0;
        const close = () => {
            list.hidden = true;
            active = -1;
            input.setAttribute("aria-expanded", "false");
            input.removeAttribute("aria-activedescendant");
        };
        const move = (next) => {
            const options = [...list.querySelectorAll("a")];
            if (!options.length) return;
            active = (next + options.length) % options.length;
            options.forEach((node, i) => node.setAttribute("aria-selected", String(i === active)));
            input.setAttribute("aria-activedescendant", options[active].id);
        };
        const run = async () => {
            const q = input.value.trim(), mine = ++seq;
            if (q.length < 2) return close();
            const { players } = await getJson("/players/search", { q, season: season() }).catch(() => ({ players: [] }));
            if (mine !== seq) return;
            const clubs = Object.values(overview.teams).filter((t) => t.name.toLowerCase().includes(q.toLowerCase())).slice(0, 3);
            const items = [
                ...clubs.map((t) => [href({ team: t.team }), logo(t.team), t.name, ""]),
                ...players.map((p) => [href({ player: p.id }), logo(p.team), p.name, `${p.pos} · ${p.team}`]),
            ];
            active = -1;
            list.replaceChildren(...(items.length
                ? items.map(([to, image, name, note], i) => h("li", { role: "presentation" },
                    h("a", { id: `hit${i}`, href: to, role: "option", "aria-selected": "false", tabindex: -1 }, image, h("strong", {}, name), h("small", {}, note))))
                : [h("li.empty", {}, "No matches")]));
            list.hidden = false;
            input.setAttribute("aria-expanded", "true");
        };
        input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 160); });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Escape") close();
            else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                move(event.key === "ArrowDown" ? active + 1 : active < 0 ? -1 : active - 1);
            } else if (event.key === "Enter") {
                (list.querySelectorAll("a")[Math.max(0, active)])?.click();
            }
        });
        list.addEventListener("click", (event) => {
            if (!event.target.closest("a")) return;
            input.value = "";
            seq += 1;
            close();
        });
        document.addEventListener("click", (event) => { if (!event.target.closest(".search")) close(); });
    }

    async function start() {
        try {
            overview = await getJson("/overview");
        } catch (error) {
            $("errorBanner").textContent = error.message;
            $("errorBanner").hidden = false;
            return;
        }
        if (!overview.season) {
            $("seasonSelect").hidden = true;
            viewEl.replaceChildren(h("p.empty", {}, "No NFL stats yet."));
            return;
        }
        const select = $("seasonSelect");
        select.replaceChildren(...overview.seasons.map((s) => h("option", { value: s.season }, String(s.season))));
        // A week number belongs to the season it was picked in.
        select.addEventListener("change", () => setParams({ season: Number(select.value) === overview.season ? null : select.value, week: null }));
        const current = overview.seasons[0];
        const updated = new Date(overview.updated_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        $("freshness").textContent = `${current.season} through week ${current.week} · Updated ${updated}`;
        setUpSearch();
        route(false);
    }

    start();
})();
