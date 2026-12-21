// Castle Defense: Siege, the full game. Draws the engine's Siege state and
// forwards input; the rules (gold, prices, waves) live in
// castleDefenseGame.js and the drawing in castleDefenseDraw.js.
(function () {
    const G = window.CastleDefenseGame;
    const D = window.CastleDefenseDraw;
    const S = G.SIEGE;
    const STEP = G.STEP;
    const TYPES = [...G.TOWER_TYPES, ...G.TRAP_TYPES];
    const STORE = "castle-defense:siege:v1";
    const DIFFICULTIES = Object.keys(S.difficulties);
    const WAVE_KINDS = { mixed: "Mixed", rush: "Runner rush", brutes: "Brute wall", king: "Zombie King" };

    const $ = (id) => document.getElementById(id);
    const canvas = $("board");
    const wrap = $("canvasWrap");
    const overlay = $("overlay");
    const draw = D.create(canvas);

    let saved = readStore();
    let state = null;
    let speed = 1;
    let paused = false;
    let auto = !!saved.auto;
    let selectedType = null;
    let pickedId = null;
    let hover = null;
    let lastFrame = 0;
    let acc = 0;
    let toastTimer = 0;
    // Game time at which Auto-send sends the next wave.
    let autoAt = null;
    // True while the board behind the New game card is only for show.
    let previewing = false;

    // ---------- storage ----------
    // One game in progress (saved between waves), plus records per difficulty.
    function readStore() {
        try {
            const data = JSON.parse(localStorage.getItem(STORE) || "{}");
            return { game: data.game || null, records: data.records || {}, auto: !!data.auto };
        } catch {
            return { game: null, records: {}, auto: false };
        }
    }

    function writeStore() {
        try {
            localStorage.setItem(STORE, JSON.stringify(saved));
        } catch {
            /* private mode: the game just doesn't persist */
        }
    }

    // Saved whenever there's a break between waves to save.
    function saveGame() {
        const snap = state && G.siegeSnapshot(state);
        if (!snap) return;
        saved.game = snap;
        writeStore();
    }

    function record(difficulty) {
        if (!saved.records[difficulty]) saved.records[difficulty] = { best: 0, wins: 0 };
        return saved.records[difficulty];
    }

    // ---------- helpers ----------
    const pct = (v) => `${Math.round(v * 100)}%`;
    const num = (v) => (Math.round(v * 100) / 100).toLocaleString();
    const tiles = (v) => `${num(v)} ${v === 1 ? "tile" : "tiles"}`;
    const secs = (v) => `${num(v)}s`;
    const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
    const cell = (x, y) => `${"ABCDEFGH"[x]}${y + 1}`;

    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    }

    function picked() {
        return pickedId == null ? null : G.findDefense(state, pickedId);
    }

    function toast(message, bad = false) {
        const el = $("toast");
        el.textContent = message;
        el.classList.toggle("is-bad", bad);
        el.classList.add("is-on");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("is-on"), 1800);
    }

    // ---------- overlay ----------
    function showOverlay({ eyebrow, title, body, actions, wide = false, dismiss = true }) {
        overlay.querySelector(".cd-overlay__card").classList.toggle("cd-overlay__card--wide", wide);
        overlay.dataset.dismiss = dismiss ? "1" : "";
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
        if (e.key === "Escape" && overlay.dataset.dismiss) hideOverlay();
    });

    // ---------- games ----------
    function startGame(difficulty, id = Math.floor(Math.random() * 1e9)) {
        state = G.createSiege({ id, difficulty });
        previewing = false;
        resetView();
        saveGame();
        hideOverlay();
        toast(`${S.difficulties[difficulty].name} · build, then send wave 1`);
    }

    function resetView() {
        selectedType = null;
        pickedId = null;
        hover = null;
        acc = 0;
        autoAt = null;
        draw.setMap(state.map);
        resize();
        $("modeLabel").textContent = `Full game · ${S.difficulties[state.difficulty].name}`;
        refresh();
    }

    function showNewGame(canCancel) {
        const options = DIFFICULTIES.map((key) => {
            const d = S.difficulties[key];
            const rec = record(key);
            const best = rec.wins ? `Won ${plural(rec.wins, "time", "times")}` : rec.best ? `Best: wave ${rec.best}` : "Not played yet";
            return `<button class="cd-tower cd-diff" type="button" data-difficulty="${key}">
                <span class="cd-tower__name">${d.name}</span>
                <span class="cd-tower__blurb">${d.hp} castle HP · ${d.gold} gold to start${d.toughness !== 1 ? ` · zombies ${d.toughness > 1 ? "+" : "−"}${Math.round(Math.abs(d.toughness - 1) * 100)}% HP` : ""}</span>
                <span class="cd-tower__state">${best}</span>
            </button>`;
        }).join("");
        showOverlay({
            eyebrow: "Castle Defense · Full game",
            title: "New game",
            body: `
                <p>Hold the castle through ${S.waves} waves. Every kill pays gold: spend it on towers and traps, and upgrade them up to level ${S.maxLevel}. Each game is on a fresh map.</p>
                <div class="cd-towers">${options}</div>`,
            actions: canCancel ? [{ label: "Back to my game", onClick: hideOverlay }] : [],
            dismiss: canCancel
        });
        document.querySelectorAll("[data-difficulty]").forEach((btn) => {
            btn.addEventListener("click", () => startGame(btn.dataset.difficulty));
        });
        overlay.querySelector("[data-difficulty='normal']")?.focus({ preventScroll: true });
    }

    function topDefenses(n) {
        return state.defenses.slice().sort((a, b) => b.kills - a.kills).slice(0, n);
    }

    function resultBody(headline) {
        const rows = topDefenses(4).map((d) => `<div class="cd-result-tower" data-icon="${d.type}"><span><b>${G.DEFENSES[d.type].name}</b> · level ${d.level}</span><span>${d.kills} kills · ${d.assists} assists</span></div>`).join("");
        return `
            <div class="cd-final">
                <span class="cd-final__score">${state.wave}</span>
                <span class="cd-final__label">${headline}</span>
            </div>
            <dl class="cd-breakdown">
                <dt>Zombies killed</dt><dd>${state.kills.toLocaleString()}</dd>
                <dt>Gold earned</dt><dd>${state.earned.toLocaleString()}</dd>
                <dt>Defenses standing</dt><dd>${state.defenses.length}</dd>
            </dl>
            <div class="cd-result-towers">${rows}</div>`;
    }

    function addIcons() {
        overlay.querySelectorAll("[data-icon]").forEach((el) => el.prepend(D.iconCanvas(el.dataset.icon, 30)));
    }

    function gameOver() {
        const rec = record(state.difficulty);
        const isBest = state.wave > rec.best;
        if (isBest) rec.best = state.wave;
        saved.game = null;
        writeStore();
        window.pgAnalytics?.track?.("game_played", { game: "castle-defense-siege" });
        const again = { id: state.map.id, difficulty: state.difficulty };
        showOverlay({
            eyebrow: `${S.difficulties[state.difficulty].name}${isBest ? " · new best" : ` · best wave ${rec.best}`}`,
            title: state.endless ? `The castle fell on wave ${state.wave}, past the end` : `The castle fell on wave ${state.wave}`,
            body: resultBody("waves reached"),
            actions: [
                { label: "New game", primary: true, onClick: () => showNewGame(false) },
                { label: "Same map again", onClick: () => startGame(again.difficulty, again.id) }
            ],
            dismiss: false
        });
        addIcons();
    }

    function victory() {
        const rec = record(state.difficulty);
        rec.wins += 1;
        rec.best = Math.max(rec.best, state.wave);
        writeStore();
        saveGame();
        window.pgAnalytics?.track?.("game_played", { game: "castle-defense-siege" });
        showVictory();
    }

    function showVictory() {
        showOverlay({
            eyebrow: `${S.difficulties[state.difficulty].name} · victory`,
            title: `The castle held all ${S.waves} waves`,
            body: resultBody("waves held") + `<p class="cd-next">Play on and the horde keeps coming, tougher every wave.</p>`,
            actions: [
                {
                    label: "Play on",
                    primary: true,
                    onClick: () => {
                        G.continueEndless(state);
                        saveGame();
                        hideOverlay();
                    }
                },
                { label: "New game", onClick: () => showNewGame(false) }
            ],
            dismiss: false
        });
        addIcons();
    }

    // ---------- rules ----------
    const RULE_TABS = [["play", "How to play"], ["defenses", "Defenses"], ["zombies", "Zombies"]];
    const BLURBS = {
        archer: "Quick single shots at long range. Arrows home in on their target.",
        cannon: "Slow shells that burst on landing and hit everything in the blast. Fast zombies can outrun a shell.",
        frost: "Icy shards that chip at everything in a small burst and slow it down.",
        mage: "Lightning that jumps from zombie to zombie, losing 20% each jump.",
        flame: "A short spray that sets everything around its target alight. Burning zombies run faster.",
        sniper: "One heavy shot at a time from very long range. Always shoots the zombie with the most HP.",
        spikes: "Hurts everything standing on it.",
        tar: "Slows everything that wades through and hurts it a little.",
        mine: "Blows up under a zombie, hitting everything nearby, then re-arms."
    };
    const STAT_ROWS = [
        ["damage", "Damage", num],
        ["dps", "Damage / sec", num],
        ["range", "Range", tiles],
        ["rate", "Attacks / sec", num],
        ["splash", "Blast radius", tiles],
        ["chains", "Jumps", num],
        ["slow", "Slow", pct],
        ["burn", "Burn / sec", num],
        ["rearm", "Re-arms in", secs]
    ];

    function levelStats(type, level) {
        return G.stats(type, S.statLevel[level]);
    }

    function priceOf(type, level) {
        return level === 1 ? S.cost[type] : Math.round(S.cost[type] * S.upgrade[level - 2]);
    }

    function defenseTable(type) {
        const levels = Array.from({ length: S.maxLevel }, (_, i) => i + 1);
        const all = levels.map((l) => levelStats(type, l));
        const rows = STAT_ROWS.filter(([key]) => all[0][key] != null)
            .map(([key, label, fmt]) => `<tr><th>${label}</th>${all.map((s) => `<td>${fmt(s[key])}</td>`).join("")}</tr>`).join("");
        return `<table class="cd-rules__stats"><thead><tr><th></th>${levels.map((l) => `<th>Lv ${l}</th>`).join("")}</tr></thead><tbody>
            <tr><th>Price</th>${levels.map((l) => `<td>${priceOf(type, l)}</td>`).join("")}</tr>${rows}</tbody></table>`;
    }

    function rulesBody(tab) {
        if (tab === "play") {
            const d = S.difficulties.normal;
            return `
                <h3>Build</h3>
                <ul class="cd-howto">
                    <li>Towers go on grass and traps go on the road. Pick one from Build, then click a tile.</li>
                    <li>You can build, upgrade and sell at any time, even mid-wave or while paused.</li>
                    <li>Click something you built to see its numbers, upgrade it (up to level ${S.maxLevel}) or sell it.</li>
                    <li>Selling pays back everything you spent if the defense hasn't faced a wave yet, and ${pct(S.sellBack)} after that.</li>
                </ul>
                <h3>Gold</h3>
                <ul class="cd-howto">
                    <li>You start with ${d.gold} gold on Normal.</li>
                    <li>Every kill pays: a Walker ${S.bounty.walker}, a Runner ${S.bounty.runner}, a Brute ${S.bounty.brute} and a Zombie King ${S.bounty.king}, plus 5% more each wave.</li>
                    <li>Clearing a wave pays a bonus: ${G.siegeWaveBonus(1)} gold after wave 1, rising ${G.siegeWaveBonus(2) - G.siegeWaveBonus(1)} each wave.</li>
                    <li>Send the next wave before the last one is cleared for an early bonus (${G.earlyBonus(2)} gold for wave 2, one more each wave).</li>
                </ul>
                <h3>Waves</h3>
                <ul class="cd-howto">
                    <li>You send each wave when you're ready, with the button under the board. Auto-send sends the next one by itself once the road is clear.</li>
                    <li>Hold all ${S.waves} waves to win. Then you can play on, against a horde that keeps getting tougher.</li>
                    <li>Each zombie that reaches the castle takes HP off it. The game ends when the castle falls.</li>
                    <li>The game saves between waves. Leave mid-wave and you pick up from the start of that wave.</li>
                </ul>`;
        }
        if (tab === "defenses") {
            const card = (type) => `
                <section class="cd-rules__defense">
                    <div class="cd-rules__head"><span data-icon="${type}"></span><h3>${G.DEFENSES[type].name}</h3></div>
                    <p>${BLURBS[type]}</p>
                    ${defenseTable(type)}
                </section>`;
            return `
                <p>Prices for level 2 and up are the cost of that upgrade.</p>
                <h3 class="cd-rules__group">Towers</h3>${G.TOWER_TYPES.map(card).join("")}
                <h3 class="cd-rules__group">Traps</h3>${G.TRAP_TYPES.map(card).join("")}
                <h3>Targeting</h3>
                <ul class="cd-howto">
                    <li>A tower attacks the zombie in range that is furthest along the road. The Sniper shoots the one with the most HP left.</li>
                    <li>Frost, Tar and burning each slow or speed a zombie on their own and multiply together. The same source never stacks with itself.</li>
                </ul>`;
        }
        const rows = Object.values(G.ZOMBIES).map((z) => `<tr><th>${z.name}</th><td>${z.hp.toLocaleString()}</td><td>${num(z.speed)}</td><td>${z.damage}</td></tr>`).join("");
        return `
            <table class="cd-rules__stats cd-rules__stats--zombies"><thead><tr><th></th><th>HP</th><th>Tiles / sec</th><th>Castle damage</th></tr></thead><tbody>${rows}</tbody></table>
            <ul class="cd-howto">
                <li>The HP above is wave 1. Zombies get tougher every wave: ${growth(10)}× that HP on wave 10 and ${growth(S.waves)}× on wave ${S.waves}, on Normal. Easy zombies have ${pct(1 - S.difficulties.easy.toughness)} less HP and Hard ones ${pct(S.difficulties.hard.toughness - 1)} more.</li>
                <li>Runners join from wave 3 and Brutes from wave 5.</li>
                <li>In every ten waves, the 4th is a Runner rush, the 7th a Brute wall, and the 10th ends with a Zombie King.</li>
                <li>The Next wave panel shows what's coming.</li>
            </ul>`;
    }

    function growth(wave) {
        const n = wave - 1;
        return Math.round(1 + S.growth[0] * n + S.growth[1] * n * n);
    }

    function showRules(tab = "play") {
        const chip = ([value, label]) => `<button class="cd-chip" type="button" data-rules="${value}" aria-pressed="${value === tab}">${label}</button>`;
        showOverlay({
            eyebrow: "Castle Defense · Full game",
            title: "Rules",
            wide: true,
            body: `
                <div class="cd-board-tabs cd-rules__tabs" role="group" aria-label="Rules">${RULE_TABS.map(chip).join("")}</div>
                <div class="cd-rules">${rulesBody(tab)}</div>`,
            actions: [{ label: "Close", primary: true, onClick: hideOverlay }]
        });
        overlay.querySelectorAll("[data-icon]").forEach((el) => el.append(D.iconCanvas(el.dataset.icon, 32)));
        overlay.querySelectorAll("[data-rules]").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (btn.dataset.rules !== tab) showRules(btn.dataset.rules);
            });
        });
    }

    // ---------- shop ----------
    const cards = {};

    function buildShop() {
        TYPES.forEach((type, i) => {
            const def = G.DEFENSES[type];
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "cd-tower";
            btn.dataset.type = type;
            btn.setAttribute("aria-pressed", "false");
            btn.setAttribute("aria-keyshortcuts", String(i + 1));
            btn.append(D.iconCanvas(type, 40));
            btn.insertAdjacentHTML("beforeend", `<span class="cd-tower__name">${def.name}</span><span class="cd-tower__state"><span class="cd-tower__cost">${S.cost[type]} gold</span></span>`);
            btn.addEventListener("click", () => chooseType(type));
            $(def.kind === "tower" ? "shopTowers" : "shopTraps").append(btn);
            cards[type] = btn;
        });
    }

    function chooseType(type) {
        if (!state || state.phase === "over") return;
        selectedType = selectedType === type ? null : type;
        if (selectedType) pickedId = null;
        refresh();
    }

    // ---------- the picked defense ----------
    function renderPicked() {
        const box = $("picked");
        const d = picked();
        box.hidden = !d;
        if (!d) return;
        const def = G.DEFENSES[d.type];
        const now = levelStats(d.type, d.level);
        const cost = G.upgradeCost(d);
        const next = cost == null ? null : levelStats(d.type, d.level + 1);
        const rows = STAT_ROWS.filter(([key]) => now[key] != null).map(([key, label, fmt]) => {
            const up = next && next[key] !== now[key] ? `<td class="cd-picked__up">→ ${fmt(next[key])}</td>` : "<td></td>";
            return `<tr><th>${label}</th><td>${fmt(now[key])}</td>${up}</tr>`;
        }).join("");
        const sell = G.sellValue(state, d);
        box.innerHTML = `
            <div class="cd-panel__row">
                <h2 class="cd-panel__title">${def.kind === "tower" ? "Tower" : "Trap"} at ${cell(d.x, d.y)}</h2>
                <span class="cd-panel__count">${d.kills} K · ${d.assists} A</span>
            </div>
            <div class="cd-picked__head"><span data-icon="${d.type}"></span><b>${def.name}</b><span class="cd-picked__level">Level ${d.level} of ${S.maxLevel}</span></div>
            <table class="cd-rules__stats cd-picked__stats"><tbody>${rows}</tbody></table>
            <div class="cd-picked__actions">
                <button class="cd-btn cd-btn--primary" type="button" id="upgradeButton" aria-keyshortcuts="U"${cost == null || state.gold < cost || state.phase === "over" ? " disabled" : ""}>${cost == null ? "Top level" : `Upgrade · ${cost} gold`}</button>
                <button class="cd-btn" type="button" id="sellButton"${state.phase === "over" ? " disabled" : ""}>Sell · +${sell}</button>
            </div>`;
        box.querySelector("[data-icon]").append(D.iconCanvas(d.type, 30));
        $("upgradeButton").addEventListener("click", upgradePicked);
        $("sellButton").addEventListener("click", sellPicked);
    }

    function upgradePicked() {
        const d = picked();
        if (!d) return;
        const res = G.upgrade(state, d.id);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        saveGame();
        refresh();
    }

    function sellPicked() {
        const d = picked();
        if (!d) return;
        const res = G.sell(state, d.id);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        pickedId = null;
        toast(`Sold the ${G.DEFENSES[d.type].name} for ${res.value} gold`);
        saveGame();
        refresh();
    }

    // ---------- next wave ----------
    function renderNextWave() {
        const wave = state.wave + 1;
        const spawns = G.siegeWaveSpawns(state.map, wave, state.difficulty);
        const counts = {};
        spawns.forEach((s) => { counts[s.type] = (counts[s.type] || 0) + 1; });
        const parts = Object.keys(G.ZOMBIES).filter((t) => counts[t]).map((t) => {
            const z = G.ZOMBIES[t];
            const name = counts[t] === 1 ? z.name : t === "king" ? "Zombie Kings" : `${z.name}s`;
            const hp = spawns.find((s) => s.type === t).hp;
            return `<b>${counts[t]} ${name}</b> <span class="cd-muted">(${hp.toLocaleString()} HP)</span>`;
        });
        $("nextTitle").textContent = `Next: wave ${wave}${!state.endless && wave <= S.waves ? ` of ${S.waves}` : ""}`;
        $("nextWave").innerHTML = `<span class="cd-wave-kind cd-wave-kind--${G.siegeWaveKind(wave)}">${WAVE_KINDS[G.siegeWaveKind(wave)]}</span> ${parts.join(" · ")}`;
    }

    function renderRecords() {
        $("records").innerHTML = DIFFICULTIES.map((key) => {
            const rec = record(key);
            const text = rec.wins ? `${plural(rec.wins, "win", "wins")} · best wave ${rec.best}` : rec.best ? `best wave ${rec.best}` : "—";
            return `<li${state && state.difficulty === key ? ' class="is-current"' : ""}><span>${S.difficulties[key].name}</span><span>${text}</span></li>`;
        }).join("");
    }

    // ---------- HUD ----------
    let lastSig = "";
    function refresh() {
        lastSig = "";
        updateUi();
    }

    function updateUi() {
        if (!state) return;
        const d = picked();
        const sig = [state.gold, state.hp, state.wave, state.kills, state.phase, state.waveActive, state.queue.length > 0, selectedType, pickedId, d && `${d.level}:${d.kills}:${d.assists}:${d.refundable}`, state.defenses.length, auto, paused].join("|");
        if (sig === lastSig) return;
        lastSig = sig;

        $("hpValue").textContent = state.hp;
        $("hpMax").textContent = state.maxHp;
        $("hpBar").style.width = `${(state.hp / state.maxHp) * 100}%`;
        $("hpBar").classList.toggle("is-low", state.hp / state.maxHp < 0.35);
        $("waveValue").textContent = state.wave;
        $("waveOf").textContent = state.endless ? "" : `/${S.waves}`;
        $("goldValue").textContent = state.gold.toLocaleString();
        $("shopGold").textContent = `${state.gold.toLocaleString()} gold`;
        $("killsValue").textContent = state.kills.toLocaleString();

        TYPES.forEach((type) => {
            const btn = cards[type];
            btn.setAttribute("aria-pressed", String(selectedType === type));
            btn.classList.toggle("is-poor", state.gold < S.cost[type]);
            btn.disabled = state.phase === "over";
        });

        const button = $("waveButton");
        const label = $("waveLabel");
        const hint = $("waveHint");
        const next = state.wave + 1;
        if (state.phase === "over") {
            button.disabled = true;
            label.textContent = "The castle has fallen";
            hint.textContent = "";
        } else if (state.phase === "won") {
            button.disabled = true;
            label.textContent = "Victory";
            hint.textContent = "";
        } else if (state.queue.length) {
            button.disabled = true;
            label.textContent = `Wave ${state.wave} arriving…`;
            hint.textContent = "";
        } else if (state.waveActive) {
            button.disabled = false;
            label.textContent = `Send wave ${next} early`;
            hint.textContent = `+${G.earlyBonus(next)} gold`;
        } else {
            button.disabled = !state.defenses.length && state.wave === 0;
            label.textContent = `Send wave ${next}`;
            hint.textContent = auto && state.wave > 0 ? "auto" : "";
        }
        $("autoButton").setAttribute("aria-pressed", String(auto));
        $("pauseButton").setAttribute("aria-pressed", String(paused));
        $("pauseButton").textContent = paused ? "▶" : "⏸";
        $("pauseButton").setAttribute("aria-label", paused ? "Resume" : "Pause");

        renderPicked();
        renderNextWave();
        renderRecords();
    }

    function sendWave() {
        if (!state || previewing) return;
        const res = G.nextWave(state);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        autoAt = null;
        if (paused) setPaused(false);
        refresh();
    }

    function setPaused(on) {
        paused = on;
        refresh();
    }

    // ---------- events ----------
    function handleEvents() {
        for (const e of G.drainEvents(state)) {
            if (e.type === "wave") {
                const kind = G.siegeWaveKind(e.wave);
                toast(`Wave ${e.wave}${kind === "mixed" ? "" : ` — ${WAVE_KINDS[kind]}`}${e.early ? ` · +${e.early} early` : ""}`);
            } else if (e.type === "wave-clear") {
                toast(`Wave ${e.wave} cleared · +${e.bonus} gold`);
                saveGame();
                if (auto && state.phase === "running") autoAt = state.time + 3;
            } else if (e.type === "king-down") {
                toast("The Zombie King falls");
            } else if (e.type === "breach") {
                const el = document.querySelector(".cd-stat--hp");
                el.classList.remove("is-hit");
                void el.offsetWidth;
                el.classList.add("is-hit");
            } else if (e.type === "end") {
                selectedType = null;
                gameOver();
            } else if (e.type === "victory") {
                victory();
            }
        }
    }

    // ---------- frame ----------
    function resize() {
        draw.resize(wrap.clientWidth);
    }

    function render() {
        const sel = selectedType;
        const d = picked();
        draw.scene(state, state.time, {
            under(ctx) {
                if (sel) {
                    for (let x = 0; x < G.SIZE; x++) {
                        for (let y = 0; y < G.SIZE; y++) {
                            const problem = G.placementProblem(state, sel, x, y);
                            if (problem && !/gold/.test(problem)) continue;
                            ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
                            ctx.lineWidth = 0.02;
                            D.roundRect(ctx, x + 0.05, y + 0.05, 0.9, 0.9, 0.1);
                            ctx.stroke();
                        }
                    }
                    // Every tower's reach, so the new one can fill the gaps.
                    state.defenses.forEach((t) => {
                        if (t.kind === "tower") draw.drawRange(t.x + 0.5, t.y + 0.5, G.statsOf(state, t).range, false);
                    });
                }
                if (d) {
                    if (d.kind === "tower") draw.drawRange(d.x + 0.5, d.y + 0.5, G.statsOf(state, d).range, true);
                    ctx.strokeStyle = "rgba(255, 216, 102, 0.95)";
                    ctx.lineWidth = 0.05;
                    D.roundRect(ctx, d.x + 0.05, d.y + 0.05, 0.9, 0.9, 0.14);
                    ctx.stroke();
                }
            },
            over(ctx) {
                if (!hover || state.phase === "over") return;
                const there = G.defenseAt(state, hover.x, hover.y);
                if (there) {
                    if (there === d) return;
                    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
                    ctx.lineWidth = 0.04;
                    D.roundRect(ctx, hover.x + 0.06, hover.y + 0.06, 0.88, 0.88, 0.14);
                    ctx.stroke();
                } else if (sel) {
                    const ok = G.canPlace(state, sel, hover.x, hover.y);
                    const ghost = { type: sel, x: hover.x, y: hover.y, level: 1, angle: -Math.PI / 2 };
                    if (G.DEFENSES[sel].kind === "tower") draw.drawRange(hover.x + 0.5, hover.y + 0.5, G.statsOf(state, ghost).range, true, ok);
                    draw.drawDefense(ctx, state, ghost, state.time, ok ? 0.75 : 0.35);
                }
            }
        });
    }

    function frame(t) {
        const real = Math.min(0.25, (t - (lastFrame || t)) / 1000);
        lastFrame = t;
        if (state) {
            if (state.phase === "running" && !paused) {
                acc += real * speed;
                while (acc >= STEP && state.phase === "running") {
                    G.step(state, STEP);
                    acc -= STEP;
                }
                if (auto && autoAt != null && state.time >= autoAt && !state.waveActive && state.phase === "running") sendWave();
            }
            handleEvents();
            render();
            updateUi();
        }
        requestAnimationFrame(frame);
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
        if (!state || state.phase === "over") return;
        const tile = tileFromEvent(e);
        if (!tile) return;
        const existing = G.defenseAt(state, tile.x, tile.y);
        if (existing) {
            selectedType = null;
            pickedId = pickedId === existing.id ? null : existing.id;
            refresh();
            return;
        }
        if (!selectedType) {
            if (pickedId != null) {
                pickedId = null;
                refresh();
            } else {
                toast("Pick a tower or trap to build", true);
            }
            return;
        }
        const res = G.place(state, selectedType, tile.x, tile.y);
        if (!res.ok) {
            toast(res.reason, true);
            return;
        }
        saveGame();
        refresh();
    });

    $("waveButton").addEventListener("click", sendWave);
    $("rulesButton").addEventListener("click", () => showRules());
    $("newGameButton").addEventListener("click", () => showNewGame(!!state && !previewing && state.phase !== "over"));
    $("pauseButton").addEventListener("click", () => setPaused(!paused));
    $("autoButton").addEventListener("click", () => {
        auto = !auto;
        saved.auto = auto;
        writeStore();
        if (auto && state && !state.waveActive && state.wave > 0 && state.phase === "running") autoAt = state.time + 1;
        refresh();
    });
    document.querySelectorAll("[data-speed]").forEach((btn) => {
        btn.addEventListener("click", () => {
            speed = Number(btn.dataset.speed);
            document.querySelectorAll("[data-speed]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        });
    });

    document.addEventListener("keydown", (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || !overlay.hidden || !state) return;
        if (e.target.closest && e.target.closest("input, textarea, select")) return;
        const key = e.key.toLowerCase();
        const n = Number(key);
        if (n >= 1 && n <= TYPES.length) {
            chooseType(TYPES[n - 1]);
        } else if (key === "u") {
            upgradePicked();
        } else if (key === "p") {
            setPaused(!paused);
        } else if ((key === "enter" || key === " ") && e.target.tagName !== "BUTTON") {
            e.preventDefault();
            sendWave();
        } else if (key === "escape") {
            selectedType = null;
            pickedId = null;
            refresh();
        }
    });

    // ---------- boot ----------
    buildShop();
    new ResizeObserver(resize).observe(wrap);
    const resumed = saved.game && G.restoreSiege(saved.game);
    if (resumed) {
        state = resumed;
        resetView();
        if (state.phase === "won") showVictory();
        else if (state.wave) toast(`Welcome back · wave ${state.wave} of ${S.waves} done`);
    } else {
        saved.game = null;
        // A board to look at behind the card.
        state = G.createSiege({ id: "preview" });
        previewing = true;
        resetView();
        showNewGame(false);
    }
    requestAnimationFrame(frame);
})();
