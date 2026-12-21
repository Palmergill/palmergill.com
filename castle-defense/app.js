// Castle Defense page: draws the engine's state on a canvas and forwards
// clicks and keys to it. All rules live in castleDefenseGame.js.
(function () {
    const G = window.CastleDefenseGame;
    const STEP = G.STEP;
    const TYPES = [...G.TOWER_TYPES, ...G.TRAP_TYPES];
    const SHARE_ICON = { archer: "🏹", cannon: "💣", frost: "❄️", mage: "🔮", flame: "🔥", sniper: "🔭", spikes: "🔱", tar: "🛢️", mine: "💥" };

    const $ = (id) => document.getElementById(id);
    const canvas = $("board");
    const D = window.CastleDefenseDraw;
    const draw = D.create(canvas);
    const { roundRect, iconCanvas } = D;
    const wrap = $("canvasWrap");
    const overlay = $("overlay");

    // ?date=YYYY-MM-DD replays another day's map; otherwise it's today's.
    const requested = new URLSearchParams(location.search).get("date");
    const today = G.localDateString();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(requested || "") && !Number.isNaN(Date.parse(requested)) ? requested : today;
    const map = G.dailyMap(date);
    const storeKey = `castle-defense:v5:${date}`;

    let record = readRecord();
    let state = G.createGame(map);
    let speed = 1;
    let selectedType = null;
    let hover = null;
    let lastFrame = 0;
    let acc = 0;
    let toastTimer = 0;
    // Today's tier cut-offs, from the server: [0, tier 2, … tier 5] once
    // they load, or null if there are none yet. bestFound is the day's best
    // known score.
    const TIER_NAMES = ["Are you undead??", "Zombie food", "Novice hunter", "Zombie slayer", "Zombie King"];
    let cuts = null;
    let bestFound = null;
    let shownTier = 0;

    // ---------- storage ----------
    // A record is stamped with the engine's RULES: a best scored under other
    // rules isn't one this engine can match, so it's dropped (the layout
    // you were planning stays).
    function readRecord() {
        const blank = { best: null, bestLayout: null, runs: 0, layout: null, pending: null, rules: G.RULES };
        let saved;
        try {
            saved = JSON.parse(localStorage.getItem(storeKey) || "{}");
        } catch {
            return blank;
        }
        if (saved.rules != null && saved.rules !== G.RULES) {
            saved = { ...saved, best: null, bestLayout: null, rules: G.RULES };
        }
        return { ...blank, ...saved };
    }

    function writeRecord() {
        record.rules = G.RULES;
        try {
            localStorage.setItem(storeKey, JSON.stringify(record));
        } catch {
            /* private mode: today's best just doesn't persist */
        }
    }

    function layoutOf(s) {
        return s.defenses.map((d) => ({ type: d.type, x: d.x, y: d.y }));
    }

    function applyLayout(s, layout) {
        (layout || []).forEach((d) => G.place(s, d.type, d.x, d.y));
    }

    // Keep the layout across reloads while you're still planning.
    function saveLayout() {
        record.layout = layoutOf(state);
        writeRecord();
    }

    // The layout behind today's best, from this browser or your account,
    // whichever scored higher.
    function keepBestLayout(kills, layout) {
        if (!layout || !layout.length || (record.bestLayout && record.bestLayout.kills >= kills)) return;
        record.bestLayout = { kills, layout };
        if (record.best == null || kills > record.best) record.best = kills;
        writeRecord();
        refreshPanel();
    }

    function clearBoard() {
        if (state.phase !== "setup" || !state.defenses.length) return;
        state = G.createGame(map);
        shownTier = 0;
        selectedType = null;
        saveLayout();
        refreshPanel();
    }

    function loadBestLayout() {
        if (state.phase !== "setup" || !record.bestLayout) return;
        state = G.createGame(map);
        shownTier = 0;
        applyLayout(state, record.bestLayout.layout);
        selectedType = null;
        saveLayout();
        refreshPanel();
        toast(`Loaded your best layout (${record.bestLayout.kills.toLocaleString()})`);
    }

    // ---------- leaderboard ----------
    // Only today's map is ranked; ?date= replays are for practice.
    const ranked = date === today;
    const API = `${window.API_ORIGIN || ""}/api/castle-defense`;
    // The latest post of this run: { kills, best, players } or { signedOut }.
    let placement = null;
    let posting = null;

    async function api(path, options = {}) {
        const response = await fetch(`${API}${path}`, {
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            ...options,
            body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const err = new Error(typeof data.detail === "string" ? data.detail : "The leaderboard didn't answer.");
            err.status = response.status;
            throw err;
        }
        return data;
    }

    function ordinal(n) {
        const tens = n % 100;
        if (tens >= 11 && tens <= 13) return `${n}th`;
        return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"}`;
    }

    function placeText(best, players) {
        return `${ordinal(best.rank)} of ${players} today`;
    }

    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    }

    // Rows for a board: the top `limit`, plus your own row if you're further down.
    function boardRows(board, limit) {
        const shown = board.entries.slice(0, limit);
        const row = (e) => `<li class="${e.you ? "is-you" : ""}"><span class="cd-board__rank">${e.rank}</span><span class="cd-board__name">${escapeHtml(e.name)}${e.you ? " (you)" : ""}</span><span class="cd-board__kills">${e.kills.toLocaleString()} <small>w${e.wave}</small></span></li>`;
        let html = shown.map(row).join("");
        if (board.you && !shown.some((e) => e.you)) html += `<li class="is-gap">…</li>${row(board.you)}`;
        return html;
    }

    async function loadBoard() {
        const note = $("boardNote");
        if (!ranked) {
            $("boardTitle").textContent = "Leaderboard";
            $("board-list").innerHTML = "";
            note.innerHTML = `Replaying ${escapeHtml(prettyDate(date))} · <a href="/castle-defense/">Play today's</a>`;
            return;
        }
        try {
            const board = await api(`/leaderboard?day=${date}`);
            renderBoard(board);
            if (board.you) keepBestLayout(board.you.kills, board.you.layout);
            return board;
        } catch {
            note.textContent = "The leaderboard couldn't be loaded right now.";
            return null;
        }
    }

    function renderBoard(board) {
        $("board-list").innerHTML = boardRows(board, 10);
        $("boardCount").textContent = board.players ? `${board.players} ${board.players === 1 ? "player" : "players"}` : "";
        const note = $("boardNote");
        if (!board.players) note.textContent = "No scores yet today.";
        else if (board.you) note.textContent = `You're ${placeText(board.you, board.players)}.`;
        else note.innerHTML = `<a href="${signInHref()}">Sign in</a> to get on the board.`;
    }

    // The full board, open any time from the header: today's scores (only
    // today's map is ranked, so it's always today's, whatever day is loaded),
    // or all time — a medal table of every day's 1st, 2nd and 3rd places.
    let boardRequest = 0;
    function allTimeRows(board) {
        const row = (e) => `<li class="${e.you ? "is-you" : ""}"><span class="cd-board__rank">${e.rank}</span><span class="cd-board__name">${escapeHtml(e.name)}${e.you ? " (you)" : ""}</span><span class="cd-board__kills cd-medals">🥇 ${e.gold} 🥈 ${e.silver} 🥉 ${e.bronze}</span></li>`;
        let html = board.entries.map(row).join("");
        if (board.you && !board.entries.some((e) => e.you)) html += `<li class="is-gap">…</li>${row(board.you)}`;
        return html;
    }

    async function showLeaderboard(period = "today") {
        const tab = (attr, value, label, on) => `<button class="cd-chip" type="button" data-${attr}="${value}" aria-pressed="${on}">${label}</button>`;
        showOverlay({
            eyebrow: period === "today" ? prettyDate(today) : "Every day so far",
            title: period === "today" ? "Today's leaderboard" : "All-time leaderboard",
            body: `
                <div class="cd-board-tabs" role="group" aria-label="When">
                    ${tab("period", "today", "Today", period === "today")}${tab("period", "all", "All time", period === "all")}
                </div>
                <p class="cd-note" id="fullBoardNote">Loading…</p>
                <ol class="cd-board cd-board--full" id="fullBoard"></ol>`,
            actions: [{ label: "Close", primary: true, onClick: hideOverlay }]
        });
        document.querySelectorAll("[data-period]").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (btn.dataset.period !== period) showLeaderboard(btn.dataset.period);
            });
        });
        const request = ++boardRequest;
        let board;
        try {
            board = await api(period === "today" ? `/leaderboard?day=${today}` : "/all-time");
        } catch {
            if (request === boardRequest) $("fullBoardNote").textContent = "The leaderboard couldn't be loaded right now.";
            return;
        }
        // A tab clicked while this was loading has the overlay now.
        if (request !== boardRequest || overlay.hidden) return;
        const note = $("fullBoardNote");
        const players = `${board.players} ${board.players === 1 ? "player" : "players"}`;
        const session = await Promise.resolve(window.SiteSession).catch(() => null);
        if (request !== boardRequest || overlay.hidden) return;
        const join = session && session.authenticated
            ? ""
            : ` · <a href="${signInHref()}">Sign in</a> to get on the board.`;
        if (period === "all") {
            $("fullBoard").innerHTML = allTimeRows(board);
            if (!board.players) note.textContent = "No scores yet.";
            else note.innerHTML = `${players} over ${board.days} ${board.days === 1 ? "day" : "days"}${board.you ? "" : join}`;
            return;
        }
        $("fullBoard").innerHTML = boardRows(board, 50);
        if (!board.players) note.textContent = "No scores yet today.";
        else if (board.you) note.textContent = `${players} · you're ${placeText(board.you, board.players)}.`;
        else note.innerHTML = `${players}${join}`;
    }

    // ---------- rules ----------
    // Every number comes from the engine, so the rules can't drift from the
    // game they describe.
    const RULE_TABS = [["play", "How to play"], ["defenses", "Defenses"], ["zombies", "Zombies"], ["scoring", "Scoring"]];

    const DEFENSE_RULES = {
        archer: "Quick single shots at long range. Arrows home in on their target.",
        cannon: "Slow shells that burst on landing and hit everything in the blast. A shell flies to where its target stood when it fired, so fast zombies can outrun it.",
        frost: "Icy shards that chip at everything in a small burst and slow it down.",
        mage: "Lightning that strikes one zombie and jumps to the nearest ones, losing 20% of its damage each jump. Every second level adds a jump.",
        flame: "A short spray that hits everything around its target and sets it alight. Burning zombies take damage every second, but run faster while they burn.",
        sniper: "One heavy shot at a time from very long range, slow to reload. It always shoots the zombie in range with the most HP left.",
        spikes: "Hurts everything standing on it, every moment it stands there.",
        tar: "Slows everything that wades through and hurts it a little.",
        mine: "Blows up when a zombie steps on it, hitting everything nearby, then takes a few seconds to re-arm."
    };

    const pct = (v) => `${Math.round(v * 100)}%`;
    const num = (v) => (Math.round(v * 100) / 100).toLocaleString();
    const tiles = (v) => `${num(v)} ${v === 1 ? "tile" : "tiles"}`;

    // A defense's numbers at level 1 and level 10.
    function defenseStats(type) {
        const a = G.stats(type, 1);
        const b = G.stats(type, G.MAX_LEVEL);
        const row = (label, fmt, key) => (a[key] == null ? "" : `<tr><th>${label}</th><td>${fmt(a[key])}</td><td>${fmt(b[key])}</td></tr>`);
        return `<table class="cd-rules__stats"><thead><tr><th></th><th>Lv 1</th><th>Lv ${G.MAX_LEVEL}</th></tr></thead><tbody>
            ${row("Damage", num, "damage")}
            ${row("Damage / sec", num, "dps")}
            ${row("Range", tiles, "range")}
            ${row("Attacks / sec", num, "rate")}
            ${row("Blast radius", tiles, "splash")}
            ${row("Jumps", num, "chains")}
            ${row("Slow", pct, "slow")}
            ${row("Slow lasts", (v) => `${num(v)}s`, "slowFor")}
            ${row("Burn / sec", num, "burn")}
            ${row("Burn lasts", (v) => `${num(v)}s`, "burnFor")}
            ${row("Burning speed", (v) => `+${pct(v)}`, "haste")}
            ${row("Re-arms in", (v) => `${num(v)}s`, "rearm")}
        </tbody></table>`;
    }

    function rulesBody(tab) {
        if (tab === "play") {
            return `
                <h3>The daily puzzle</h3>
                <ul class="cd-howto">
                    <li>Everyone gets the same map, the same horde and the same pieces each day. A new day brings a new puzzle at local midnight.</li>
                    <li>The day gives you 0–${G.MAX_EACH} of each tower and trap. You don't have to place them all.</li>
                    <li>Towers go on grass. Traps go on the road.</li>
                    <li>Until you press Play, click anything you've placed to pick it back up.</li>
                    <li>Once the run starts, nothing can be moved, added or sold. Change the speed if you like and watch.</li>
                </ul>
                <h3>The run</h3>
                <ul class="cd-howto">
                    <li>Zombies walk the road to your castle, which has ${G.START_HP} HP. Each one that reaches it takes HP off.</li>
                    <li>The horde never ends. A new wave starts ${G.WAVE_BREAK} seconds after the last zombie of the previous one appears, cleared or not.</li>
                    <li>The run ends when the castle falls. Your score is how many zombies died first.</li>
                </ul>
                <h3>Targeting</h3>
                <ul class="cd-howto">
                    <li>A tower attacks the zombie in range that is furthest along the road. The Sniper instead shoots the one with the most HP left.</li>
                    <li>Range is measured from the centre of the tower's tile.</li>
                </ul>`;
        }
        if (tab === "defenses") {
            const card = (type) => `
                <section class="cd-rules__defense">
                    <div class="cd-rules__head"><span data-icon="${type}"></span><h3>${G.DEFENSES[type].name}</h3></div>
                    <p>${DEFENSE_RULES[type]}</p>
                    ${defenseStats(type)}
                </section>`;
            return `
                <h3 class="cd-rules__group">Towers</h3>${G.TOWER_TYPES.map(card).join("")}
                <h3 class="cd-rules__group">Traps</h3>${G.TRAP_TYPES.map(card).join("")}
                <h3>Slows and burns</h3>
                <ul class="cd-howto">
                    <li>Frost, Tar and burning each work on their own. They multiply together: a zombie slowed ${pct(G.stats("frost", 1).slow)} by Frost while wading through Tar (${pct(G.stats("tar", 1).slow)}) moves at ${pct((1 - G.stats("frost", 1).slow) * (1 - G.stats("tar", 1).slow))} speed.</li>
                    <li>The same source never stacks with itself. Two Frost towers hitting one zombie slow it once: the stronger slow wins, and the longer timer sets how long it lasts.</li>
                    <li>Burns work the same way. The hottest burn wins, and the longest timer sets how long it lasts.</li>
                </ul>
                <h3>Levels</h3>
                <ul class="cd-howto">
                    <li>Every defense levels up on its own during the run, up to level ${G.MAX_LEVEL}.</li>
                    <li>The defense that lands the killing blow earns 1 XP for every ${num(1 / G.XP_PER_HP)} HP the zombie started with, so tougher zombies, later waves and Zombie Kings are worth more.</li>
                    <li>Every other defense that hurt that zombie earns ${pct(G.ASSIST_SHARE)} as much for the assist.</li>
                    <li>Levels need ${G.LEVEL_XP.map((x) => x.toLocaleString()).join(", ")} XP in total.</li>
                    <li>Each level adds ${pct(0.45)} of the level-1 damage, plus a little range, attack speed and blast radius. Slows and burns get stronger and last longer, and Mines re-arm faster.</li>
                </ul>`;
        }
        if (tab === "zombies") {
            const rows = Object.entries(G.ZOMBIES).map(([, z]) => `<tr><th>${z.name}</th><td>${z.hp.toLocaleString()}</td><td>${num(z.speed)}</td><td>${z.damage}</td></tr>`).join("");
            return `
                <table class="cd-rules__stats cd-rules__stats--zombies"><thead><tr><th></th><th>HP</th><th>Tiles / sec</th><th>Castle damage</th></tr></thead><tbody>${rows}</tbody></table>
                <ul class="cd-howto">
                    <li>Wave <i>n</i> brings 5 + 2<i>n</i> zombies.</li>
                    <li>Zombies get 28% more HP with every wave. The HP above is wave 1.</li>
                    <li>Runners join from wave 2 and Brutes from wave 4. Each day leans toward one kind, but every day's waves carry about the same total HP.</li>
                    <li>A Zombie King comes at the end of every ${G.KING_EVERY}th wave.</li>
                </ul>`;
        }
        return `
            <h3>Tiers</h3>
            <ul class="cd-howto">
                <li>Each day's tiers come from 300 trial layouts of that day's pieces.</li>
                <li>${escapeHtml(TIER_NAMES[1])} beats 40% of them, ${escapeHtml(TIER_NAMES[2])} 60%, ${escapeHtml(TIER_NAMES[3])} 80% and ${escapeHtml(TIER_NAMES[4])} 90%.</li>
                <li>Best found is the highest score known for the day. It comes from a search for the strongest layout, or from a player's run if that scored higher.</li>
            </ul>
            <h3>Leaderboard</h3>
            <ul class="cd-howto">
                <li>Sign in to put runs on today's board. Only your best run of the day counts, and you can play as often as you like.</li>
                <li>The server replays your layout to score it, so every score on the board is real.</li>
                <li>Tied scores share a place.</li>
                <li>Older days can be replayed for practice, but only today's map is ranked.</li>
                <li>The all-time board gives a 🥇, 🥈 or 🥉 for finishing a day 1st, 2nd or 3rd. Players rank by golds, then silvers, then bronzes.</li>
            </ul>`;
    }

    function showRules(tab = "play") {
        const chip = ([value, label]) => `<button class="cd-chip" type="button" data-rules="${value}" aria-pressed="${value === tab}">${label}</button>`;
        showOverlay({
            eyebrow: "Castle Defense",
            title: "Rules",
            wide: true,
            body: `
                <div class="cd-board-tabs cd-rules__tabs" role="group" aria-label="Rules">${RULE_TABS.map(chip).join("")}</div>
                <div class="cd-rules">${rulesBody(tab)}</div>`,
            actions: [{ label: "Close", primary: true, onClick: hideOverlay }]
        });
        document.querySelectorAll("[data-icon]").forEach((el) => el.append(iconCanvas(el.dataset.icon, 32)));
        document.querySelectorAll("[data-rules]").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (btn.dataset.rules !== tab) showRules(btn.dataset.rules);
            });
        });
    }

    function signInHref() {
        return `/login/?next=${encodeURIComponent("/castle-defense/")}`;
    }

    // Post a finished run. The server replays the layout and keeps the
    // account's best; anything signed out is kept to post after sign-in.
    function postRun(layout) {
        if (!ranked) return Promise.resolve(null);
        posting = api("/runs", { method: "POST", body: { day: date, layout } })
            .then(async (res) => {
                placement = res;
                if (record.pending) {
                    record.pending = null;
                    writeRecord();
                }
                res.board = await loadBoard();
                // A run past the best found becomes the new best found.
                if (cuts && res.kills > bestFound) loadTiers();
                return res;
            })
            .catch((err) => {
                if (err.status === 403) {
                    record.pending = layout;
                    writeRecord();
                    placement = { signedOut: true };
                } else {
                    placement = { error: err.message };
                }
                return placement;
            });
        return posting;
    }

    // ---------- daily tiers ----------
    // The server works each day's tiers out from hundreds of trial layouts
    // of the day's allotment: tier 2 beats 40% of them, tier 3 60%, tier 4
    // 80% and tier 5 90%. The best found is the best layout its search
    // turned up, or the day's top run if that's higher. A day nobody has
    // asked about yet takes a minute or so, so keep asking until it's ready.
    async function loadTiers(attempt = 0) {
        let data;
        try {
            data = await api(`/tiers?day=${date}`);
        } catch {
            return; /* no tiers: the page plays the same without them */
        }
        if (!data.ready) {
            if (attempt < 30) setTimeout(() => loadTiers(attempt + 1), attempt < 10 ? 3000 : 15000);
            return;
        }
        cuts = [0, ...data.cuts];
        bestFound = data.best;
        const best = `<li class="cd-tiers__best" data-best="1"><span>Best found</span><span>${bestFound.toLocaleString()}</span></li>`;
        $("tiers").innerHTML = best + TIER_NAMES.map((name, i) => `<li data-tier="${i}"><span>${escapeHtml(name)}</span><span>${i ? `${cuts[i].toLocaleString()}+` : "any"}</span></li>`).reverse().join("");
        $("tiersPanel").hidden = false;
        $("tierName").hidden = false;
        lastHud = "";
    }

    // 0 (worst) to 4 (best).
    function tierOf(kills) {
        let tier = 0;
        while (tier < 4 && kills >= cuts[tier + 1]) tier += 1;
        return tier;
    }

    // ---------- sizing ----------
    function resize() {
        draw.resize(wrap.clientWidth);
    }

    // ---------- frame ----------
    function render() {
        const setup = state.phase === "setup";
        const clock = performance.now() / 1000;
        draw.scene(state, setup ? clock : state.time, {
            under(ctx) {
                if (!setup) return;
                // While choosing, outline every tile the selected item could go on.
                if (selectedType) {
                    for (let x = 0; x < G.SIZE; x++) {
                        for (let y = 0; y < G.SIZE; y++) {
                            const problem = G.placementProblem(state, selectedType, x, y);
                            if (problem && !/left/.test(problem)) continue;
                            ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
                            ctx.lineWidth = 0.02;
                            roundRect(ctx, x + 0.05, y + 0.05, 0.9, 0.9, 0.1);
                            ctx.stroke();
                        }
                    }
                }
                // While planning, every tower shows its reach.
                state.defenses.forEach((d) => {
                    if (d.kind !== "tower") return;
                    const strong = hover && hover.x === d.x && hover.y === d.y;
                    draw.drawRange(d.x + 0.5, d.y + 0.5, G.stats(d.type, 1).range, strong);
                });
            },
            over(ctx) {
                if (!setup || !hover) return;
                if (G.defenseAt(state, hover.x, hover.y)) {
                    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
                    ctx.lineWidth = 0.04;
                    roundRect(ctx, hover.x + 0.06, hover.y + 0.06, 0.88, 0.88, 0.14);
                    ctx.stroke();
                } else if (selectedType) {
                    const ok = G.canPlace(state, selectedType, hover.x, hover.y);
                    const ghost = { type: selectedType, x: hover.x, y: hover.y, level: 1, angle: -Math.PI / 2 };
                    if (G.DEFENSES[selectedType].kind === "tower") draw.drawRange(hover.x + 0.5, hover.y + 0.5, G.stats(selectedType, 1).range, true, ok);
                    draw.drawDefense(ctx, state, ghost, clock, ok ? 0.75 : 0.35);
                }
            }
        });
    }

    function frame(t) {
        const real = Math.min(0.25, (t - (lastFrame || t)) / 1000);
        lastFrame = t;
        if (state.phase === "running") {
            acc += real * speed;
            while (acc >= STEP && state.phase === "running") {
                G.step(state, STEP);
                acc -= STEP;
            }
        }
        handleEvents();
        render();
        updateUi();
        requestAnimationFrame(frame);
    }

    // ---------- toast & events ----------
    function toast(message, bad = false) {
        const el = $("toast");
        el.textContent = message;
        el.classList.toggle("is-bad", bad);
        el.classList.add("is-on");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("is-on"), 1800);
    }

    function handleEvents() {
        for (const e of G.drainEvents(state)) {
            if (e.type === "wave") {
                toast(e.wave % G.KING_EVERY === 0 ? `Wave ${e.wave} — the Zombie King walks` : `Wave ${e.wave}`);
            } else if (e.type === "level-up") {
                const d = G.findDefense(state, e.id);
                if (d && e.level % 2 === 0) toast(`${G.DEFENSES[d.type].name} reached level ${e.level}`);
            } else if (e.type === "king-down") {
                toast("The Zombie King falls");
            } else if (e.type === "breach") {
                const el = document.querySelector(".cd-stat--hp");
                el.classList.remove("is-hit");
                void el.offsetWidth;
                el.classList.add("is-hit");
            } else if (e.type === "end") {
                finishRun(e);
            }
        }
    }

    // ---------- overlay ----------
    function showOverlay({ eyebrow, title, body, actions, wide = false }) {
        overlay.querySelector(".cd-overlay__card").classList.toggle("cd-overlay__card--wide", wide);
        $("overlayEyebrow").textContent = eyebrow;
        $("overlayTitle").textContent = title;
        $("overlayBody").innerHTML = body;
        const box = $("overlayActions");
        box.innerHTML = "";
        actions.forEach(({ label, primary, onClick }) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `cd-btn${primary ? " cd-btn--primary" : ""}`;
            btn.textContent = label;
            btn.addEventListener("click", () => onClick(btn));
            box.append(btn);
        });
        overlay.hidden = false;
        box.querySelector(".cd-btn--primary")?.focus({ preventScroll: true });
    }

    function hideOverlay() {
        overlay.hidden = true;
    }

    overlay.addEventListener("keydown", (e) => {
        if (e.key === "Escape") hideOverlay();
    });

    function prettyDate(str) {
        const [y, m, d] = str.split("-").map(Number);
        return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    }

    function untilTomorrow() {
        const now = new Date();
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const mins = Math.max(1, Math.round((next - now) / 60000));
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return h ? `${h}h ${m}m` : `${m}m`;
    }

    // Plain text, one fact a line: the score, how it stacks up (tier, place,
    // best found), then how the run went.
    function shareText(kills, wave) {
        const lines = [`🧟 Castle Defense #${map.day} · ${kills.toLocaleString()} kills`];
        if (cuts) lines.push(`🏅 ${TIER_NAMES[tierOf(kills)]} · tier ${tierOf(kills) + 1} of 5`);
        if (placement && placement.best) {
            const medal = { 1: " 🥇", 2: " 🥈", 3: " 🥉" }[placement.best.rank] || "";
            lines.push(`🏆 ${placeText(placement.best, placement.players)}${medal}${placement.improved ? "" : " (my best today)"}`);
        }
        if (bestFound) {
            lines.push(kills >= bestFound
                ? `🎯 Matched the best found (${bestFound.toLocaleString()})`
                : `🎯 ${Math.floor((kills / bestFound) * 100)}% of the best found (${bestFound.toLocaleString()})`);
        }
        lines.push(`🏰 Fell on wave ${wave}`);
        const mvp = state.defenses.slice().sort((a, b) => b.kills - a.kills)[0];
        if (mvp && mvp.kills) lines.push(`${SHARE_ICON[mvp.type]} MVP: ${G.DEFENSES[mvp.type].name}, level ${mvp.level}, ${mvp.kills.toLocaleString()} kills`);
        lines.push("https://palmergill.com/castle-defense/");
        return lines.join("\n");
    }


    async function copyText(str) {
        try {
            await navigator.clipboard.writeText(str);
            return true;
        } catch {
            // Older browsers, or a page without clipboard permission.
            const area = document.createElement("textarea");
            area.value = str;
            area.setAttribute("readonly", "");
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.append(area);
            area.select();
            let ok = false;
            try {
                ok = document.execCommand("copy");
            } catch {
                ok = false;
            }
            area.remove();
            return ok;
        }
    }

    // Phones get the share sheet; everywhere else copies, and the button
    // itself says so — a toast would sit underneath this card.
    async function share(str, btn) {
        if (navigator.share && matchMedia("(pointer: coarse)").matches) {
            try {
                await navigator.share({ text: str });
                return;
            } catch (err) {
                if (err && err.name === "AbortError") return;
            }
        }
        if (await copyText(str)) {
            btn.textContent = "Copied!";
            setTimeout(() => { btn.textContent = "Share result"; }, 2000);
            return;
        }
        if (!$("shareFallback")) {
            const area = document.createElement("textarea");
            area.id = "shareFallback";
            area.className = "cd-share-fallback";
            area.readOnly = true;
            area.value = str;
            area.setAttribute("aria-label", "Your result — copy it from here");
            $("overlayBody").append(area);
        }
        $("shareFallback").select();
        btn.textContent = "Copy the text above";
    }

    function tierLine(kills) {
        const tier = tierOf(kills);
        const next = tier < 4 ? `${(cuts[tier + 1] - kills).toLocaleString()} more for ${escapeHtml(TIER_NAMES[tier + 1])}` : "Today's top tier";
        return `<p class="cd-final__tier"><b>${escapeHtml(TIER_NAMES[tier])}</b><span>Tier ${tier + 1} of 5 · ${next}</span></p>`;
    }

    function finishRun({ kills, wave }) {
        const isBest = record.best == null || kills > record.best;
        record.runs += 1;
        window.pgAnalytics?.track?.("game_played", { game: "castle-defense" });
        if (isBest) record.best = kills;
        writeRecord();
        keepBestLayout(kills, layoutOf(state));

        const badge = isBest
            ? `<span class="cd-final__best">${record.runs > 1 ? "New best today" : "Today's score"}</span>`
            : `<span class="cd-final__best">Best ${record.best.toLocaleString()}</span>`;
        const top = state.defenses.slice().sort((a, b) => b.kills - a.kills).slice(0, 4);
        showOverlay({
            eyebrow: `Day ${map.day}`,
            title: `The castle fell on wave ${wave}`,
            body: `
                <div class="cd-final">
                    <span class="cd-final__score">${kills.toLocaleString()}</span>
                    <span class="cd-final__label">zombies killed</span>
                    ${badge}
                </div>
                ${cuts ? tierLine(kills) : ""}
                <p class="cd-place is-muted" id="placeLine"${ranked ? "" : " hidden"}>Posting to today's leaderboard…</p>
                <div class="cd-result-towers" id="resultTowers"></div>
                <section class="cd-result-board" id="resultBoard" hidden>
                    <h3 class="cd-group">Today's top 10 <span class="cd-result-board__count"></span></h3>
                    <ol class="cd-board"></ol>
                </section>
                <p class="cd-next">${date === today ? `New map in ${untilTomorrow()}` : `Replaying ${prettyDate(date)}`}</p>`,
            actions: [
                {
                    label: "Share result",
                    primary: true,
                    onClick: async (btn) => {
                        // The place belongs in the message, so let the post land first.
                        if (posting) await posting;
                        share(shareText(kills, wave), btn);
                    }
                },
                { label: "Try again", onClick: resetRun }
            ]
        });
        const list = $("resultTowers");
        top.forEach((d) => {
            const row = document.createElement("div");
            row.className = "cd-result-tower";
            row.append(iconCanvas(d.type, 30));
            row.insertAdjacentHTML("beforeend", `<span><b>${G.DEFENSES[d.type].name}</b> · level ${d.level}</span><span>${d.kills} kills · ${d.assists} assists</span>`);
            list.append(row);
        });
        placement = null;
        postRun(layoutOf(state)).then(async (res) => {
            showPlacement(res);
            if (!ranked) return;
            // Signed out or not, the day's top 10 is public.
            showResultBoard(res && res.board ? res.board : await loadBoard());
        });
    }

    function showResultBoard(board) {
        const box = $("resultBoard");
        if (!box || !board || !board.entries.length) return;
        box.hidden = false;
        box.querySelector("ol").innerHTML = boardRows(board, 10);
        box.querySelector(".cd-result-board__count").textContent = `${board.players} ${board.players === 1 ? "player" : "players"}`;
    }

    function showPlacement(res) {
        const line = $("placeLine");
        if (!line || !res) return;
        line.classList.toggle("is-muted", !res.best);
        if (res.best) {
            const best = res.improved
                ? `You're <b>${placeText(res.best, res.players)}</b>.`
                : `Your best today (${res.best.kills.toLocaleString()}) still stands — <b>${placeText(res.best, res.players)}</b>.`;
            line.innerHTML = best;
        } else if (res.signedOut) {
            line.innerHTML = `<a href="${signInHref()}">Sign in</a> to post this run.`;
        } else {
            line.textContent = `Couldn't post this run: ${res.error}`;
        }
    }

    // Same map, same layout, fresh levels and a full purse.
    function resetRun() {
        const layout = layoutOf(state);
        state = G.createGame(map);
        shownTier = 0;
        applyLayout(state, layout);
        selectedType = null;
        acc = 0;
        hideOverlay();
        refreshPanel();
    }

    // ---------- shop & roster ----------
    const cards = {};

    function buildShop() {
        TYPES.forEach((type, i) => {
            const def = G.DEFENSES[type];
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "cd-tower";
            btn.setAttribute("aria-pressed", "false");
            btn.setAttribute("aria-keyshortcuts", String(i + 1));
            btn.append(iconCanvas(type, 40));
            btn.insertAdjacentHTML(
                "beforeend",
                `<span class="cd-tower__name">${def.name}</span><span class="cd-tower__state"><span class="cd-tower__count"></span></span>`
            );
            btn.addEventListener("click", () => chooseType(type));
            $(def.kind === "tower" ? "shopTowers" : "shopTraps").append(btn);
            cards[type] = btn;
        });
    }

    let lastPanel = "";
    function refreshPanel() {
        lastPanel = "";
        updatePanel();
    }

    function updatePanel() {
        const setup = state.phase === "setup";
        const sig = setup
            ? `s|${selectedType}|${layoutOf(state).map((d) => `${d.type}@${d.x},${d.y}`).join(",")}`
            : `r|${state.defenses.map((d) => `${d.level}:${d.xp}:${d.kills}:${d.assists}`).join(",")}`;
        if (sig === lastPanel) return;
        lastPanel = sig;

        $("shop").hidden = !setup;
        $("roster").hidden = setup;
        const left = TYPES.reduce((n, t) => n + state.stock[t], 0);
        $("shopTitle").textContent = setup ? "Today's defenses" : "Your defenses";
        const count = $("pieceCount");
        count.textContent = setup ? `${left} to place` : `${state.defenses.length} built`;
        count.classList.toggle("is-out", setup && left === 0);

        const clear = $("clearButton");
        clear.hidden = !setup;
        clear.disabled = !state.defenses.length;
        const best = $("bestLayoutButton");
        best.hidden = !setup || !record.bestLayout;
        if (setup && record.bestLayout) {
            const key = (layout) => layout.map((d) => `${d.type}@${d.x},${d.y}`).sort().join(",");
            best.disabled = key(layoutOf(state)) === key(record.bestLayout.layout);
            $("bestLayoutKills").textContent = record.bestLayout.kills.toLocaleString();
        }

        if (setup) {
            TYPES.forEach((type) => {
                const btn = cards[type];
                const given = map.allotment[type];
                const remaining = state.stock[type];
                btn.setAttribute("aria-pressed", String(selectedType === type));
                btn.classList.toggle("is-poor", remaining === 0);
                btn.disabled = given === 0;
                btn.querySelector(".cd-tower__count").textContent = given ? `${remaining} of ${given} left` : "None today";
            });
        } else {
            renderRoster();
        }
    }

    function renderRoster() {
        const box = $("roster");
        box.innerHTML = "";
        state.defenses
            .slice()
            .sort((a, b) => b.kills + b.assists - (a.kills + a.assists))
            .forEach((d) => {
                const def = G.DEFENSES[d.type];
                const need = G.xpForNext(d);
                const floor = d.level > 1 ? G.LEVEL_XP[d.level - 2] : 0;
                const pct = need == null ? 100 : Math.min(100, ((d.xp - floor) / (need - floor)) * 100);
                const row = document.createElement("div");
                row.className = "cd-tower is-placed";
                row.append(iconCanvas(d.type, 40));
                row.insertAdjacentHTML(
                    "beforeend",
                    `<span class="cd-tower__name">${def.name}</span><span class="cd-tower__blurb">${def.kind === "tower" ? "Tower" : "Trap"} at ${"ABCDEFGH"[d.x]}${d.y + 1}</span><span class="cd-tower__state"><span class="cd-tower__level">Lv ${d.level}${need == null ? " · max" : ""}</span><span class="cd-xp"><span style="width:${pct}%"></span></span>${d.kills} K · ${d.assists} A</span>`
                );
                box.append(row);
            });
    }

    function chooseType(type) {
        if (state.phase !== "setup") return;
        selectedType = selectedType === type ? null : type;
        refreshPanel();
    }

    // ---------- HUD ----------
    let lastHud = "";
    function updateUi() {
        updatePanel();
        const hud = `${state.hp}|${state.wave}|${state.kills}|${state.phase}|${state.defenses.length}|${record.best}|${cuts}|${bestFound}`;
        if (hud === lastHud) return;
        lastHud = hud;
        if (cuts) updateTier();
        $("hpValue").textContent = state.hp;
        $("hpMax").textContent = state.maxHp;
        $("hpBar").style.width = `${(state.hp / state.maxHp) * 100}%`;
        $("hpBar").classList.toggle("is-low", state.hp / state.maxHp < 0.35);
        $("waveValue").textContent = state.wave;
        $("scoreValue").textContent = state.kills.toLocaleString();
        $("bestValue").textContent = record.best == null ? "—" : record.best.toLocaleString();

        const play = $("playButton");
        if (state.phase === "setup") {
            play.disabled = !state.defenses.length;
            $("playLabel").textContent = "Play";
            $("playHint").textContent = "";
        } else if (state.phase === "running") {
            play.disabled = true;
            $("playLabel").textContent = "Defending…";
            $("playHint").textContent = `wave ${state.wave}`;
        } else {
            play.disabled = false;
            $("playLabel").textContent = "Try again";
            $("playHint").textContent = "";
        }
    }

    // The kill count reads against the next tier up, with the tier you're in
    // underneath; reaching a new one mid-run gets a toast.
    function updateTier() {
        const tier = tierOf(state.kills);
        $("tierName").textContent = TIER_NAMES[tier];
        // In the top tier, the best found is the next mark to beat.
        const next = tier < 4 ? cuts[tier + 1] : state.kills < bestFound ? bestFound : null;
        $("nextOf").hidden = next == null;
        if (next != null) $("nextValue").textContent = next.toLocaleString();
        $("scoreLabel").textContent = tier < 4 ? "Kills · next tier" : next != null ? "Kills · best found" : "Kills";
        $("scoreStat").classList.toggle("is-top", tier === 4);
        document.querySelectorAll("#tiers li").forEach((li) => {
            const i = Number(li.dataset.tier);
            if (li.dataset.best) {
                li.classList.toggle("is-reached", state.phase !== "setup" && state.kills >= bestFound);
                return;
            }
            li.classList.toggle("is-reached", state.phase !== "setup" && i <= tier);
            li.classList.toggle("is-current", state.phase !== "setup" && i === tier);
        });
        if (state.phase === "running" && tier > shownTier) toast(`${TIER_NAMES[tier]} — tier ${tier + 1} of 5`);
        shownTier = tier;
    }

    // ---------- input ----------
    function tileFromEvent(e) {
        const rect = canvas.getBoundingClientRect();
        const x = Math.floor(((e.clientX - rect.left) / rect.width) * G.SIZE);
        const y = Math.floor(((e.clientY - rect.top) / rect.height) * G.SIZE);
        if (x < 0 || y < 0 || x >= G.SIZE || y >= G.SIZE) return null;
        return { x, y };
    }

    canvas.addEventListener("pointermove", (e) => {
        if (e.pointerType === "mouse") hover = tileFromEvent(e);
    });
    canvas.addEventListener("pointerleave", () => { hover = null; });
    canvas.addEventListener("click", (e) => {
        if (state.phase !== "setup") return;
        const tile = tileFromEvent(e);
        if (!tile) return;
        const existing = G.defenseAt(state, tile.x, tile.y);
        if (existing) {
            const res = G.remove(state, existing.id);
            selectedType = existing.type;
            toast(`Picked up the ${G.DEFENSES[existing.type].name}`);
            saveLayout();
            refreshPanel();
            return;
        }
        if (!selectedType) {
            toast("Pick a tower or trap first", true);
            return;
        }
        const res = G.place(state, selectedType, tile.x, tile.y);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        if (!state.stock[selectedType]) selectedType = null;
        saveLayout();
        refreshPanel();
    });

    $("playButton").addEventListener("click", startOrRetry);
    $("leaderboardButton").addEventListener("click", () => showLeaderboard());
    $("rulesButton").addEventListener("click", () => showRules());
    $("bestLayoutButton").addEventListener("click", loadBestLayout);
    $("clearButton").addEventListener("click", clearBoard);

    function startOrRetry() {
        if (state.phase === "over") {
            resetRun();
            return;
        }
        const res = G.startRun(state);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        selectedType = null;
        hover = null;
        saveLayout();
        refreshPanel();
    }

    document.querySelectorAll("[data-speed]").forEach((btn) => {
        btn.addEventListener("click", () => {
            speed = Number(btn.dataset.speed);
            document.querySelectorAll("[data-speed]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || !overlay.hidden) return;
        const key = e.key.toLowerCase();
        const n = Number(key);
        if (n >= 1 && n <= TYPES.length) {
            chooseType(TYPES[n - 1]);
        } else if (key === "enter" && e.target.tagName !== "BUTTON") {
            startOrRetry();
        } else if (key === "escape") {
            selectedType = null;
            refreshPanel();
        }
    });

    // ---------- patch notes ----------
    // Shown once per patch, the first time the game loads after it ships.
    const PATCH = "2.0";
    const PATCH_NOTES = [
        "New tower: the <b>Sniper</b>. Long range and heavy damage, but slow to fire. It always shoots the zombie in range with the most HP.",
        "XP now comes from the HP of the zombie you kill. Tougher zombies and later waves are worth more, and a <b>Zombie King</b> is worth a lot. Assists still earn half.",
        "Levels take more XP to make up for it."
    ];

    function showPatchNotes() {
        try {
            if (localStorage.getItem("castle-defense:patch") === PATCH) return;
            localStorage.setItem("castle-defense:patch", PATCH);
        } catch {
            return;
        }
        showOverlay({
            eyebrow: "Castle Defense",
            title: `Patch ${PATCH}`,
            body: `<ul class="cd-howto cd-patch">${PATCH_NOTES.map((note) => `<li>${note}</li>`).join("")}</ul>`,
            actions: [
                { label: "Rules", onClick: () => showRules() },
                { label: "Play", primary: true, onClick: hideOverlay }
            ]
        });
    }

    // ---------- boot ----------
    function describeHorde() {
        const lean = { walker: "Walkers", runner: "Runners", brute: "Brutes" }[map.lean];
        const first = G.waveSpawns(map, 1).length;
        $("horde").innerHTML = `Heavy on <b>${lean}</b> · ${first} in wave 1 · <b>Zombie King</b> every ${G.KING_EVERY}th wave`;
    }

    $("dayLabel").textContent = `Daily puzzle · Day ${map.day}${date !== today ? ` · ${date}` : ""}`;
    $("hpMax").textContent = G.START_HP;
    describeHorde();
    loadTiers();
    buildShop();
    applyLayout(state, record.layout);
    refreshPanel();
    loadBoard();
    showPatchNotes();
    // A run finished while signed out posts itself once you're signed in.
    // The nav publishes window.SiteSession on DOMContentLoaded, which is
    // after this script runs, so wait for it.
    const siteSession = () => new Promise((resolve) => {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", () => resolve(window.SiteSession), { once: true });
        } else {
            resolve(window.SiteSession);
        }
    });
    if (ranked && record.pending) {
        siteSession().then((session) => {
            if (!session || !session.authenticated) return;
            postRun(record.pending).then((res) => {
                if (res && res.best) toast(`Posted your run — ${placeText(res.best, res.players)}`);
            });
        });
    }
    draw.setMap(map);
    new ResizeObserver(resize).observe(wrap);
    resize();
    requestAnimationFrame(frame);
})();
