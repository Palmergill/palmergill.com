// The reader's league, under the NFL stats on the section's main page: their
// starters, the power rankings, and who is free. Each card opens the full
// board in the hub at /fantasy/my-league/. Members only: the API answers 403
// to anyone else, so a signed-out visitor gets a sign-in link and no request.
(function () {
    "use strict";

    const API = `${window.API_ORIGIN || ""}/api/fantasy/league`;
    const HUB = "/fantasy/my-league/";
    const SLOTS = { DST: "D/ST", FLEX: "Flex" };
    // Positions with a player page on this site.
    const LINKED = new Set(["QB", "RB", "WR", "TE", "K"]);
    const FREE_AGENTS = 10;

    const root = document.getElementById("league");

    function el(tag, className, ...children) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        node.append(...children.filter((child) => child != null));
        return node;
    }

    function link(href, className, ...children) {
        const node = el("a", className, ...children);
        node.href = href;
        return node;
    }

    async function getJson(path) {
        const response = await fetch(`${API}${path}`, { credentials: "include" });
        if (!response.ok) throw new Error(`Request failed with ${response.status}`);
        return response.json();
    }

    const points = (value) => (value == null ? "—" : Number(value).toFixed(1));
    const record = (team) => [team.wins, team.losses, team.ties || null].filter((n) => n != null).join("-");

    function heading(name, ...rest) {
        const title = el("h2", "league__title", name);
        title.id = "leagueTitle";
        return el("header", "league__head", title, ...rest);
    }

    function player(entry, team) {
        const body = [el("strong", "", entry.name || "—"), el("small", "", [entry.position, team].filter(Boolean).join(" · "))];
        return LINKED.has(entry.position)
            ? link(`?player=sleeper:${encodeURIComponent(entry.player_id)}`, "player-link", ...body)
            : el("span", "player-link", ...body);
    }

    // rows: [lead cell, ...the rest], drawn like the tables above.
    function table(columns, rows) {
        const cell = (tag, scope, content, lead) => {
            const node = el(tag, lead ? "lead" : "", content);
            if (scope) node.scope = scope;
            return node;
        };
        return el("div", "table-wrap", el("table", "data",
            el("thead", "", el("tr", "", ...columns.map((label, i) => cell("th", "col", label, i === 0)))),
            el("tbody", "", ...rows.map(({ cells, mine }) => el("tr", mine ? "is-mine" : "",
                ...cells.map((content, i) => (i === 0 ? cell("th", "row", content, true) : cell("td", null, content))))))));
    }

    function card(title, href, more, ...children) {
        return el("section", "card", el("h3", "", title), ...children, link(href, "league__more", `${more} →`));
    }

    function teamCard(me, power) {
        const team = power?.teams?.find((entry) => entry.espn_team_id === me.selected_team_id);
        if (!me.selected_team_id) {
            return card("My team", `${HUB}?team=me`, "Choose your team", el("p", "empty", "No team chosen."));
        }
        const { snapshot } = me;
        const facts = [record(snapshot.team), snapshot.opponent ? `Week ${me.week} vs ${snapshot.opponent.name}` : snapshot.is_bye ? "Bye" : null];
        // In the order the league lists its seats, best first within one.
        const seats = [...new Set(power?.slots || [])];
        const starters = (team?.players || []).filter((entry) => entry.slot)
            .sort((a, b) => seats.indexOf(a.slot) - seats.indexOf(b.slot) || b.ppg - a.ppg);
        return card(snapshot.team.name || "My team", `${HUB}?team=me`, "Start/sit and roster",
            el("p", "league__facts", facts.filter(Boolean).join(" · ")),
            starters.length ? table(["Best lineup", "Slot", "Pts/wk"], starters.map((entry) => ({
                cells: [player(entry, entry.pro_team), SLOTS[entry.slot] || entry.slot, points(entry.ppg)],
            }))) : null);
    }

    function powerCard(me, power) {
        return card("Power rankings", HUB, "All rankings", table(["Team", "Record", "Pts/wk"], power.teams.map((team) => ({
            mine: team.espn_team_id === me.selected_team_id,
            cells: [
                el("span", "league__team", el("span", "league__rank", String(team.rank)),
                    link(`${HUB}?team=${team.espn_team_id}`, "team-link", el("span", "", team.name || "—"))),
                record(team), points(team.expected),
            ],
        }))));
    }

    function freeAgentCard(payload) {
        return card("Free agents", `${HUB}?view=free-agents`, "All free agents",
            table(["Player", payload.week ? `Week ${payload.week} proj` : "Season proj"], payload.entries.map((entry) => ({
                cells: [player(entry, entry.team), points(entry.projected_points)],
            }))));
    }

    async function start() {
        // The site nav asks for the session once the document is ready.
        if (document.readyState === "loading") await new Promise((done) => document.addEventListener("DOMContentLoaded", done));
        const session = await window.SiteSession;
        if (!session?.authenticated) {
            const next = encodeURIComponent("/fantasy/#league");
            root.replaceChildren(heading("My league", link(`/login/?next=${next}`, "league__button", "Sign in")));
            root.hidden = false;
            return;
        }
        let overview, me;
        try {
            overview = await getJson("/overview");
            if (!overview.season) return; // nothing collected: no section
            me = await getJson("/me");
        } catch (_error) {
            root.replaceChildren(heading("My league"), el("p", "empty", "Unavailable right now."));
            root.hidden = false;
            return;
        }
        // Either board can be missing without costing the reader the other.
        const [power, free] = await Promise.all([
            getJson("/roster-power?scoring=half").catch(() => null),
            getJson(`/free-agents?scoring=half&limit=${FREE_AGENTS}`).catch(() => null),
        ]);
        const ranked = power?.available ? power : null;
        root.replaceChildren(
            heading(overview.name || "My league", link(HUB, "league__button", "Open league")),
            el("div", "league__cards", teamCard(me, ranked), ranked && powerCard(me, ranked),
                free?.available && free.entries.length ? freeAgentCard(free) : null));
        root.hidden = false;
        if (location.hash === "#league") root.scrollIntoView();
    }

    start();
})();
