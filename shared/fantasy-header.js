// Shared fantasy section nav: the one menu for everything under /fantasy/.
//
// Three slots and Tools. NFL is the section's main page at /fantasy/; League
// is the hub at /fantasy/my-league/; My team is your own team page there.
// The league's own pages (views of the hub, and the two recaps) are a second
// row that only shows inside the league, so nobody else reads past them.
//
// Usage:
//   <link rel="stylesheet" href="/shared/fantasy-header.css?v=5">
//   <div id="fantasy-header-mount"></div>
//   <script src="/shared/fantasy-header.js?v=11"></script>
//   <script>FantasyHeader.mount({ page: 'home' });</script>
//
// `page` may be omitted — the current section is inferred from the path — but
// passing it keeps the nav correct if a page ever moves.
(function () {
    if (window.FantasyHeader) return;

    const BRAND = "Fantasy";
    const HUB = "/fantasy/my-league/";

    let mounted = null;

    const PRIMARY = [
        { key: "nfl", label: "NFL", href: "/fantasy/" },
        { key: "league", label: "League", href: HUB },
        // `team=me` rather than a team id: the header has no idea which team
        // is yours and should not have to fetch to find out. The hub already
        // reads /league/me for the ledger highlight, so it resolves this.
        { key: "my-team", label: "My team", href: `${HUB}?team=me` },
    ];

    // On the hub these switch views in place (its app.js catches the click);
    // from the recaps they are ordinary links back to it.
    const LEAGUE = [
        { key: "home", label: "Power rankings", href: HUB },
        { key: "stats", label: "Stats", href: `${HUB}?view=stats` },
        { key: "rosters", label: "Rosters", href: `${HUB}?view=rosters` },
        { key: "free-agents", label: "Free agents", href: `${HUB}?view=free-agents` },
        { key: "week", label: "Weekly recap", href: "/fantasy/week/" },
        { key: "draft-recap", label: "Draft recap", href: "/fantasy/draft-recap/" },
        { key: "history", label: "History", href: `${HUB}?view=history` },
    ];

    // The pages that are the same for every league.
    const TOOLS = [
        { key: "market", label: "Implied Value", href: "/fantasy/market/", note: "Player value from the betting markets" },
        { key: "rankings", label: "My Rankings", href: "/fantasy/rankings/", note: "Your own board, kept all season" },
        { key: "draft-order", label: "Fourth & Fortune", href: "/fantasy/draft-order/", note: "Draft-order game for draft night" },
    ];

    const LEAGUE_KEYS = LEAGUE.map((item) => item.key);
    const TOOL_KEYS = TOOLS.map((item) => item.key);

    // Longest path first: every fantasy path starts with /fantasy/, so a
    // plain find() would call every page the main page.
    const ROUTES = [
        { key: "home", href: HUB },
        ...TOOLS,
        { key: "draft-recap", href: "/fantasy/draft-recap/" },
        { key: "week", href: "/fantasy/week/" },
        { key: "nfl", href: "/fantasy/" },
    ];

    function resolveMount(target) {
        if (!target) return document.getElementById("fantasy-header-mount");
        return typeof target === "string" ? document.querySelector(target) : target;
    }

    function inferPage(path) {
        const match = ROUTES.find((route) => path.startsWith(route.href));
        return match ? match.key : null;
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    // Always a link, so the hub can switch views from it; the current one
    // is marked rather than turned into text.
    function primarySlot(item) {
        const link = el("a", "fantasy-header__link", item.label);
        link.href = item.href;
        link.dataset.key = item.key;
        return link;
    }

    // `null` is someone else's team page: in the league, on none of its tabs.
    function markCurrent(root, page) {
        const inLeague = page === null || LEAGUE_KEYS.includes(page);
        root.querySelector(".fantasy-header__league").hidden = !inLeague;
        root.querySelectorAll("[data-key]").forEach((node) => {
            const current = node.dataset.key === page || (inLeague && node.dataset.key === "league");
            node.classList.toggle("is-current", current);
            if (current) node.setAttribute("aria-current", "page");
            else node.removeAttribute("aria-current");
        });
        // On a phone the league row scrolls; bring the current tab into it.
        const row = root.querySelector(".fantasy-header__league");
        const tab = row.querySelector(".is-current");
        if (tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
        const tools = root.querySelector(".fantasy-header__tools-button");
        if (tools) tools.classList.toggle("is-current", TOOL_KEYS.includes(page));
    }

    function buildToolsMenu(menuId) {
        const wrap = el("div", "fantasy-header__tools");

        const button = el("button", "fantasy-header__link fantasy-header__tools-button");
        button.type = "button";
        button.id = `${menuId}-button`;
        button.setAttribute("aria-expanded", "false");
        button.setAttribute("aria-haspopup", "true");
        button.setAttribute("aria-controls", menuId);
        button.append("Tools");
        const caret = el("span", "fantasy-header__caret", "▾");
        caret.setAttribute("aria-hidden", "true");
        button.appendChild(caret);

        const menu = el("ul", "fantasy-header__menu");
        menu.id = menuId;
        menu.hidden = true;
        menu.setAttribute("aria-labelledby", button.id);

        TOOLS.forEach((entry) => {
            const item = el("li", "fantasy-header__menu-item");
            const link = el("a", "fantasy-header__menu-link");
            link.href = entry.href;
            link.dataset.key = entry.key;
            link.appendChild(el("strong", "fantasy-header__menu-label", entry.label));
            link.appendChild(el("span", "fantasy-header__menu-note", entry.note));
            link.addEventListener("click", () => close(false));
            item.appendChild(link);
            menu.appendChild(item);
        });

        function close(refocus) {
            if (menu.hidden) return;
            menu.hidden = true;
            button.setAttribute("aria-expanded", "false");
            if (refocus) button.focus();
        }

        function open() {
            menu.hidden = false;
            button.setAttribute("aria-expanded", "true");
        }

        button.addEventListener("click", () => {
            if (menu.hidden) open();
            else close(false);
        });

        // Escape from anywhere inside the menu, and a click anywhere else,
        // both mean "I am done here".
        wrap.addEventListener("keydown", (event) => {
            if (event.key === "Escape") close(true);
        });
        document.addEventListener("click", (event) => {
            if (!wrap.contains(event.target)) close(false);
        });
        // Tabbing past the last item should close it too, or the menu hangs
        // open behind whatever you moved on to.
        wrap.addEventListener("focusout", (event) => {
            if (!wrap.contains(event.relatedTarget)) close(false);
        });

        wrap.appendChild(button);
        wrap.appendChild(menu);
        return { wrap, button, menu, close };
    }

    const FantasyHeader = {
        mount(options) {
            const root = resolveMount(options && options.mount);
            if (!root) return null;
            const page = (options && options.page) || inferPage(window.location.pathname);

            root.className = "fantasy-header";
            const nav = document.createElement("nav");
            nav.className = "fantasy-header__inner";
            nav.setAttribute("aria-label", "Fantasy sections");

            // A label, not a link: "NFL" beside it already goes there, and two
            // controls to the same place is one more thing to read past.
            nav.appendChild(el("span", "fantasy-header__brand", BRAND));

            const links = el("div", "fantasy-header__links");
            PRIMARY.forEach((item) => links.appendChild(primarySlot(item)));
            const tools = buildToolsMenu("fantasy-tools-menu");
            links.appendChild(tools.wrap);
            nav.appendChild(links);
            const league = el("div", "fantasy-header__league");
            LEAGUE.forEach((item) => league.appendChild(primarySlot(item)));
            nav.appendChild(league);
            root.replaceChildren(nav);
            markCurrent(nav, page);
            mounted = { root, nav, page };
            return { root, page, closeTools: tools.close };
        },

        // The hub is one URL with several views and a team page, and it
        // switches between them without a page load, so it tells the nav
        // which one it is on. `null` marks nothing — someone else's team.
        setPage(page) {
            if (!mounted || mounted.page === page) return;
            mounted.page = page;
            markCurrent(mounted.nav, page);
        },
    };

    window.FantasyHeader = FantasyHeader;
})();
