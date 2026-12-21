// Castle Defense engine: a daily puzzle. Each date seeds one 8×8 map, one
// endless horde, and one allotment of 0–3 of each tower and trap. The player
// places what they're given — towers beside the road, traps on it — presses
// play, and the run goes untouched until the castle falls. The score is how
// many zombies died first. Every defense levels itself up from kills and
// assists.
//
// The same engine also runs Siege, the full game (state.mode "siege"): a
// fresh map, gold from every kill, defenses bought, upgraded and sold at
// any time, and waves sent by the player, 30 of them to win. Everything
// Siege adds is behind that mode, so a daily run plays exactly as before.
//
// Pure state + step(): no DOM, so the page (app.js) only draws and forwards
// input, and node can drive it for balance runs. Positions are in tile units;
// a tile's centre is (x + 0.5, y + 0.5).
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.CastleDefenseGame = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    const SIZE = 8;
    // Bumped whenever a change makes old scores incomparable; the leaderboard
    // only ranks runs played under the current rules. 1 was the gold budget,
    // 2 the seven defenses before the Flamethrower, 3 a flat 2 XP a kill.
    const RULES = 4;
    const MAX_EACH = 3;
    // Limits on a day's allotment, checked by simulation (see dailyAllotment).
    const ALLOT_MIN_TOWERS = 3;
    const ALLOT_MIN_TOTAL = 7;
    const ALLOT_MAX_TOTAL = 14;
    const START_HP = 10;
    const WAVE_BREAK = 4;
    const KING_EVERY = 10;
    // The page and the server's replay both advance in this fixed step, so
    // a layout plays out identically in either place.
    const STEP = 1 / 60;
    // A run that somehow never ends stops here (90 minutes of game time).
    const MAX_STEPS = 60 * 60 * 90;
    // Day #1 of the daily map.
    const EPOCH = "2026-10-18";

    // Total XP needed to reach level 2, 3, … 10. A kill is worth XP_PER_HP
    // of the zombie's full HP, so tougher zombies, later waves and Kings are
    // worth more; an assist is worth ASSIST_SHARE of that.
    const LEVEL_XP = [25, 80, 220, 550, 1300, 3000, 6500, 14000, 30000];
    const MAX_LEVEL = LEVEL_XP.length + 1;
    const XP_PER_HP = 0.1;
    const ASSIST_SHARE = 0.5;

    // Towers stand on grass and shoot; traps sit on a road tile and act on
    // whatever walks over them.
    const DEFENSES = {
        archer: {
            kind: "tower",
            name: "Archer",
            plural: "Archers",
            base: { damage: 22, range: 2.3, rate: 2.0 },
            projectile: { kind: "arrow", speed: 11, homing: true }
        },
        cannon: {
            kind: "tower",
            name: "Cannon",
            plural: "Cannons",
            base: { damage: 20, range: 1.7, rate: 0.5, splash: 0.75 },
            projectile: { kind: "shell", speed: 6, homing: false }
        },
        frost: {
            kind: "tower",
            name: "Frost",
            plural: "Frost towers",
            base: { damage: 4, range: 1.7, rate: 1.0, splash: 0.7, slow: 0.28, slowGrowth: 0.04, slowCap: 0.45, slowFor: 1.6 },
            projectile: { kind: "shard", speed: 9, homing: true }
        },
        mage: {
            kind: "tower",
            name: "Mage",
            plural: "Mages",
            base: { damage: 23, range: 2.0, rate: 0.75, chains: 2, chainRange: 1.6 },
            projectile: null
        },
        // Sprays everything near its target and sets it alight. Burning
        // zombies take damage over time but run faster while they burn.
        flame: {
            kind: "tower",
            name: "Flamethrower",
            plural: "Flamethrowers",
            base: { damage: 4, range: 1.3, rate: 3.0, splash: 0.55, burn: 6, burnFor: 2.0, haste: 0.3 },
            projectile: null
        },
        // Picks off the toughest zombie in its long reach, one slow shot at a time.
        sniper: {
            kind: "tower",
            name: "Sniper",
            plural: "Snipers",
            base: { damage: 260, range: 3.5, rate: 0.3 },
            targets: "toughest",
            projectile: null
        },
        spikes: {
            kind: "trap",
            name: "Spikes",
            plural: "Spikes",
            base: { dps: 16 }
        },
        tar: {
            kind: "trap",
            name: "Tar pit",
            plural: "Tar pits",
            base: { dps: 4, slow: 0.5, slowGrowth: 0.02, slowCap: 0.6, slowFor: 1.3 }
        },
        mine: {
            kind: "trap",
            name: "Mine",
            plural: "Mines",
            base: { damage: 55, splash: 0.9, rearm: 5 }
        }
    };
    const TOWER_TYPES = Object.keys(DEFENSES).filter((t) => DEFENSES[t].kind === "tower");
    const TRAP_TYPES = Object.keys(DEFENSES).filter((t) => DEFENSES[t].kind === "trap");

    const ZOMBIES = {
        walker: { name: "Walker", hp: 34, speed: 0.85, damage: 1, radius: 0.2 },
        runner: { name: "Runner", hp: 20, speed: 1.6, damage: 1, radius: 0.16 },
        brute: { name: "Brute", hp: 140, speed: 0.5, damage: 2, radius: 0.27 },
        king: { name: "Zombie King", hp: 1200, speed: 0.38, damage: 5, radius: 0.34 }
    };

    // ---------- Siege, the full game ----------
    // Bought levels run 1–5; each one is worth two of the daily game's
    // earned levels, so level 5 fights like a daily level 9.
    const SIEGE = {
        waves: 30,
        road: [20, 7],
        maxLevel: 5,
        statLevel: [0, 1, 3, 5, 7, 9],
        sellBack: 0.7,
        // Zombie HP grows by 1 + a·n + b·n² over wave 1's (n = wave − 1),
        // and past the last wave by a further `endless` a wave.
        growth: [0.7, 0.115],
        endless: 1.1,
        cost: { archer: 80, cannon: 50, frost: 45, mage: 85, flame: 45, sniper: 120, spikes: 70, tar: 60, mine: 80 },
        // Upgrade to level 2, 3, 4, 5, as a share of the defense's price.
        upgrade: [0.7, 1.0, 1.4, 1.9],
        bounty: { walker: 4, runner: 3, brute: 10, king: 120 },
        difficulties: {
            easy: { name: "Easy", hp: 30, gold: 260, toughness: 0.85 },
            normal: { name: "Normal", hp: 20, gold: 220, toughness: 1 },
            hard: { name: "Hard", hp: 15, gold: 200, toughness: 1.12 }
        }
    };

    // ---------- seeded randomness ----------
    function hashString(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function mulberry32(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function shuffle(rng, list) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    }

    // ---------- dates ----------
    function localDateString(date = new Date()) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function dayNumber(dateStr) {
        const [y, m, d] = dateStr.split("-").map(Number);
        const [ey, em, ed] = EPOCH.split("-").map(Number);
        return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ey, em - 1, ed)) / 86400000) + 1;
    }

    // ---------- map generation ----------
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    function inGrid(x, y) {
        return x >= 0 && y >= 0 && x < SIZE && y < SIZE;
    }

    // A self-avoiding road that never runs alongside itself, so every bend
    // leaves grass between the lanes for towers.
    function carveRoad(rng, shortest = 15, spread = 7) {
        const target = shortest + Math.floor(rng() * spread);
        const side = Math.floor(rng() * 4);
        const along = 1 + Math.floor(rng() * (SIZE - 2));
        const start = [[0, along], [SIZE - 1, along], [along, 0], [along, SIZE - 1]][side];
        const entry = [[-1, along], [SIZE, along], [along, -1], [along, SIZE]][side];
        const path = [start];
        const used = new Set([`${start[0]},${start[1]}`]);
        let budget = 4000;

        function touches(x, y, prev) {
            for (const [dx, dy] of DIRS) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx === prev[0] && ny === prev[1]) continue;
                if (used.has(`${nx},${ny}`)) return true;
            }
            return false;
        }

        function extend() {
            if (path.length === target) return true;
            if (--budget <= 0) return false;
            const last = path[path.length - 1];
            const prev = path.length > 1 ? path[path.length - 2] : entry;
            const heading = [last[0] - prev[0], last[1] - prev[1]];
            // Prefer to keep going straight: roads read better with runs.
            const options = shuffle(rng, DIRS.slice())
                .map((d) => ({ d, k: d[0] === heading[0] && d[1] === heading[1] ? rng() * 0.8 : rng() }))
                .sort((a, b) => a.k - b.k)
                .map((o) => o.d);
            for (const [dx, dy] of options) {
                const nx = last[0] + dx;
                const ny = last[1] + dy;
                const key = `${nx},${ny}`;
                if (!inGrid(nx, ny) || used.has(key) || touches(nx, ny, last)) continue;
                // The castle can't sit on the border: it needs grass around it.
                if (path.length + 1 === target && (nx === 0 || ny === 0 || nx === SIZE - 1 || ny === SIZE - 1)) continue;
                path.push([nx, ny]);
                used.add(key);
                if (extend()) return true;
                path.pop();
                used.delete(key);
            }
            return false;
        }

        return extend() ? { path, entry } : null;
    }

    // How much road (in tiles) the three best grass tiles can reach between
    // them. Below MIN_COVERAGE, a day played far harder in simulation.
    const MIN_COVERAGE = 16.5;
    const COVERAGE_RANGE = 2.0;

    function roadCoverage(road) {
        const onRoad = new Set(road.path.map(([x, y]) => `${x},${y}`));
        const fake = { segments: buildSegments([road.entry, ...road.path].map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }))) };
        fake.length = fake.segments[fake.segments.length - 1].end;
        const samples = [];
        for (let d = 0; d < fake.length; d += 0.1) {
            const p = pointAt(fake, d);
            if (p.x >= 0 && p.y >= 0 && p.x <= SIZE && p.y <= SIZE) samples.push(p);
        }
        const reach = [];
        for (let x = 0; x < SIZE; x++) {
            for (let y = 0; y < SIZE; y++) {
                if (onRoad.has(`${x},${y}`)) continue;
                reach.push(samples.filter((p) => Math.hypot(p.x - x - 0.5, p.y - y - 0.5) < COVERAGE_RANGE).length * 0.1);
            }
        }
        reach.sort((a, b) => b - a);
        return reach[0] + reach[1] + reach[2];
    }

    function dailyMap(dateStr) {
        const seed = hashString(`castle-defense:${dateStr}`);
        const map = buildMap(seed);
        map.date = dateStr;
        map.day = dayNumber(dateStr);
        map.allotment = dailyAllotment(seed);
        return map;
    }

    // A Siege map: a longer road, so there's room for a whole army.
    function siegeMap(id) {
        const map = buildMap(hashString(`castle-defense:siege:${id}`), SIEGE.road);
        map.id = String(id);
        return map;
    }

    function buildMap(seed, roadLength = null) {
        const rng = mulberry32(seed);
        // Reroll roads that towers can barely reach — ones hugging the edge
        // leave half of every tower's range off the board.
        let road = null;
        while (!road || roadCoverage(road) < MIN_COVERAGE) road = roadLength ? carveRoad(rng, roadLength[0], roadLength[1]) : carveRoad(rng);

        const pathSet = new Set(road.path.map(([x, y]) => `${x},${y}`));
        const castle = road.path[road.path.length - 1];
        const free = [];
        for (let x = 0; x < SIZE; x++) {
            for (let y = 0; y < SIZE; y++) if (!pathSet.has(`${x},${y}`)) free.push([x, y]);
        }
        // Trees and rocks are mostly scenery: at most one may sit beside the
        // road. Several there can wall off the only good tower spots.
        const besideRoad = ([x, y]) => {
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) if (pathSet.has(`${x + dx},${y + dy}`)) return true;
            }
            return false;
        };
        const want = 3 + Math.floor(rng() * 3);
        const spots = shuffle(rng, free);
        const near = spots.filter(besideRoad).slice(0, 1);
        const far = spots.filter((t) => !besideRoad(t)).slice(0, want - near.length);
        const obstacles = [...near, ...far].map(([x, y], i) => ({ x, y, kind: i % 3 === 2 ? "rock" : "tree" }));

        // Each day leans on one kind of zombie, so the best mix of defenses changes.
        const leans = ["walker", "runner", "brute"];
        const lean = leans[Math.floor(rng() * leans.length)];

        const map = {
            seed,
            path: road.path,
            entry: road.entry,
            castle: { x: castle[0], y: castle[1] },
            obstacles,
            lean
        };
        map.waypoints = [road.entry, ...road.path].map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }));
        map.segments = buildSegments(map.waypoints);
        map.length = map.segments[map.segments.length - 1].end;
        map.pathSet = pathSet;
        map.obstacleSet = new Set(obstacles.map((o) => `${o.x},${o.y}`));
        return map;
    }

    // What everyone gets to place today: 0–3 of each defense, from its own
    // seeded stream so the map itself is unchanged. Rerolled until it's a
    // fair day to play — enough towers to fight with, and neither a handful
    // of pieces nor a bottomless pile.
    function dailyAllotment(seed) {
        const rng = mulberry32(hashString(`${seed}:allotment`));
        for (;;) {
            const out = {};
            Object.keys(DEFENSES).forEach((type) => { out[type] = Math.floor(rng() * (MAX_EACH + 1)); });
            const towers = TOWER_TYPES.reduce((n, t) => n + out[t], 0);
            const total = Object.values(out).reduce((n, c) => n + c, 0);
            if (towers >= ALLOT_MIN_TOWERS && total >= ALLOT_MIN_TOTAL && total <= ALLOT_MAX_TOTAL) return out;
        }
    }

    function buildSegments(points) {
        const out = [];
        let total = 0;
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const b = points[i + 1];
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, start: total, end: total + len, len });
            total += len;
        }
        return out;
    }

    function pointAt(map, dist) {
        const segs = map.segments;
        for (const s of segs) {
            if (dist <= s.end) {
                const t = (dist - s.start) / s.len;
                return { x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t, dx: (s.bx - s.ax) / s.len, dy: (s.by - s.ay) / s.len };
            }
        }
        const last = segs[segs.length - 1];
        return { x: last.bx, y: last.by, dx: (last.bx - last.ax) / last.len, dy: (last.by - last.ay) / last.len };
    }

    // ---------- the horde ----------
    function hpScale(wave) {
        return Math.pow(1.28, wave - 1);
    }

    function spawnOdds(wave, lean) {
        return {
            runner: wave >= 2 ? (lean === "runner" ? 0.4 : 0.2) : 0,
            brute: wave >= 4 ? (lean === "brute" ? 0.25 : 0.12) : 0
        };
    }

    // Waves never run out; each is generated from the day's seed and its
    // number, so wave 23 is the same for everyone that day.
    function waveSpawns(map, wave) {
        const rng = mulberry32(hashString(`${map.seed}:wave:${wave}`));
        const list = [];
        const count = 5 + wave * 2;
        const gap = Math.max(0.45, 1.05 - wave * 0.05);
        let t = 0;
        for (let i = 0; i < count; i++) {
            let type = "walker";
            const r = rng();
            const odds = spawnOdds(wave, map.lean);
            if (r < odds.brute) type = "brute";
            else if (r < odds.brute + odds.runner) type = "runner";
            list.push({ type, at: t, wave });
            t += type === "runner" ? gap * 0.55 : type === "brute" ? gap * 1.6 : gap;
        }
        // Every day's wave carries the same total HP as a walker-day wave of
        // the same size, so a Brute day means fewer, tougher zombies — not a
        // harder day. Clamped so a type still feels like itself.
        const neutral = spawnOdds(wave, "walker");
        const perZombie = ZOMBIES.brute.hp * neutral.brute + ZOMBIES.runner.hp * neutral.runner + ZOMBIES.walker.hp * (1 - neutral.brute - neutral.runner);
        const actual = list.reduce((sum, s) => sum + ZOMBIES[s.type].hp, 0);
        const hpMul = Math.min(1.3, Math.max(0.7, (perZombie * count) / actual));
        list.forEach((s) => { s.hpMul = hpMul; });
        if (wave % KING_EVERY === 0) list.push({ type: "king", at: t + 1.5, wave, hpMul: 1 });
        return list;
    }

    // ---------- game state ----------
    function createGame(map) {
        return {
            map,
            phase: "setup",
            time: 0,
            stock: { ...map.allotment },
            hp: START_HP,
            maxHp: START_HP,
            wave: 0,
            kills: 0,
            leaked: 0,
            defenses: [],
            zombies: [],
            projectiles: [],
            effects: [],
            events: [],
            queue: [],
            nextWaveAt: 0,
            nextId: 1
        };
    }

    function stats(type, level) {
        const b = DEFENSES[type].base;
        const up = level - 1;
        const grow = (v) => +(v * (1 + 0.45 * up)).toFixed(2);
        const s = {};
        if (b.damage != null) s.damage = Math.round(grow(b.damage));
        if (b.dps != null) s.dps = grow(b.dps);
        if (b.range != null) s.range = +(b.range + 0.08 * up).toFixed(2);
        if (b.rate != null) s.rate = +(b.rate * (1 + 0.06 * up)).toFixed(2);
        if (b.splash != null) s.splash = +(b.splash + 0.05 * up).toFixed(2);
        if (b.slow != null) {
            s.slow = Math.min(b.slowCap, +(b.slow + b.slowGrowth * up).toFixed(2));
            s.slowFor = +(b.slowFor + 0.1 * up).toFixed(2);
        }
        if (b.burn != null) {
            s.burn = grow(b.burn);
            s.burnFor = +(b.burnFor + 0.1 * up).toFixed(2);
            s.haste = b.haste;
        }
        if (b.chains != null) {
            s.chains = b.chains + Math.floor(level / 2);
            s.chainRange = b.chainRange;
        }
        if (b.rearm != null) s.rearm = +(b.rearm * Math.pow(0.92, up)).toFixed(2);
        return s;
    }

    // A placed defense's numbers: its earned level in the daily game, its
    // bought level in Siege.
    function statsOf(state, d) {
        return stats(d.type, state.mode === "siege" ? SIEGE.statLevel[d.level] : d.level);
    }

    function xpForNext(d) {
        return d.level < MAX_LEVEL ? LEVEL_XP[d.level - 1] : null;
    }

    function defenseAt(state, x, y) {
        return state.defenses.find((d) => d.x === x && d.y === y) || null;
    }

    function findDefense(state, id) {
        return state.defenses.find((d) => d.id === id) || null;
    }

    function isRoad(map, x, y) {
        return map.pathSet.has(`${x},${y}`) && !(x === map.castle.x && y === map.castle.y);
    }

    function isGrass(map, x, y) {
        return inGrid(x, y) && !map.pathSet.has(`${x},${y}`) && !map.obstacleSet.has(`${x},${y}`);
    }

    // Why `type` can't go on (x, y), or null if it can.
    function placementProblem(state, type, x, y) {
        const def = DEFENSES[type];
        if (!def) return "Unknown defense.";
        const siege = state.mode === "siege";
        if (siege ? state.phase === "over" : state.phase !== "setup") return siege ? "The castle has fallen." : "The run has started.";
        if (!Number.isInteger(x) || !Number.isInteger(y) || !inGrid(x, y)) return "That's off the map.";
        if (defenseAt(state, x, y)) return "Something is already there.";
        if (x === state.map.castle.x && y === state.map.castle.y) return "That's the castle.";
        if (def.kind === "tower" && !isGrass(state.map, x, y)) {
            return state.map.pathSet.has(`${x},${y}`) ? "Towers go on the grass — traps go on the road." : "You can't build there.";
        }
        if (def.kind === "trap" && !isRoad(state.map, x, y)) return "Traps go on the road.";
        if (siege) {
            return state.gold >= SIEGE.cost[type] ? null : `Not enough gold — ${def.plural} cost ${SIEGE.cost[type]}.`;
        }
        if (!(state.stock[type] > 0)) {
            return state.map.allotment[type] ? `No ${def.plural} left — that's all of today's.` : `There are no ${def.plural} today.`;
        }
        return null;
    }

    function canPlace(state, type, x, y) {
        return placementProblem(state, type, x, y) === null;
    }

    function place(state, type, x, y) {
        const problem = placementProblem(state, type, x, y);
        if (problem) return { ok: false, reason: problem };
        const def = DEFENSES[type];
        const d = { id: state.nextId++, type, kind: def.kind, x, y, level: 1, xp: 0, kills: 0, assists: 0, cooldown: 0, angle: -Math.PI / 2 };
        if (state.mode === "siege") {
            state.gold -= SIEGE.cost[type];
            d.spent = SIEGE.cost[type];
            d.refundable = !state.waveActive;
        } else {
            state.stock[type] -= 1;
        }
        state.defenses.push(d);
        return { ok: true, defense: d };
    }

    // Before the run, anything can be picked back up and placed again.
    function remove(state, id) {
        if (state.mode === "siege") return sell(state, id);
        if (state.phase !== "setup") return { ok: false, reason: "The run has started." };
        const d = findDefense(state, id);
        if (!d) return { ok: false, reason: "Nothing there." };
        state.defenses = state.defenses.filter((x) => x !== d);
        state.stock[d.type] += 1;
        return { ok: true, defense: d };
    }

    function startRun(state) {
        if (state.phase !== "setup") return { ok: false, reason: "Already running." };
        if (!state.defenses.length) return { ok: false, reason: "Build something first." };
        // Renumber in board order. Ids feed into each zombie's lane, so the
        // same layout must play the same however it was built or rearranged.
        state.defenses.sort((a, b) => a.y - b.y || a.x - b.x);
        state.defenses.forEach((d, i) => { d.id = i + 1; });
        state.nextId = state.defenses.length + 1;
        state.phase = "running";
        state.time = 0;
        state.nextWaveAt = 0;
        return { ok: true };
    }

    // ---------- combat ----------
    function spawnZombie(state, spawn) {
        const def = ZOMBIES[spawn.type];
        const hp = spawn.hp != null ? spawn.hp : Math.round(def.hp * hpScale(spawn.wave) * spawn.hpMul);
        const id = state.nextId++;
        const z = {
            id,
            type: spawn.type,
            wave: spawn.wave,
            hp,
            maxHp: hp,
            speed: def.speed * (spawn.speedMul || 1),
            radius: def.radius,
            damage: def.damage,
            bounty: spawn.bounty || 0,
            dist: 0,
            // Sideways offset from the road's centre line, so a crowd walks
            // abreast instead of stacking into one blob.
            lane: (mulberry32(id * 7919 + state.map.seed)() - 0.5) * 0.36,
            // One slow per source, keyed "frost" or "tar".
            slows: {},
            burnUntil: 0,
            burnDps: 0,
            burnBy: 0,
            haste: 0,
            hitFlash: 0,
            hitBy: new Set(),
            gone: false,
            x: 0,
            y: 0,
            dx: 1,
            dy: 0
        };
        placeZombie(state.map, z);
        state.zombies.push(z);
    }

    function placeZombie(map, z) {
        const p = pointAt(map, z.dist);
        z.x = p.x - p.dy * z.lane;
        z.y = p.y + p.dx * z.lane;
        z.dx = p.dx;
        z.dy = p.dy;
    }

    function addXp(state, d, amount) {
        d.xp += amount;
        // Siege levels are bought, not earned.
        if (state.mode === "siege") return;
        while (d.level < MAX_LEVEL && d.xp >= LEVEL_XP[d.level - 1]) {
            d.level += 1;
            state.effects.push({ kind: "levelup", x: d.x + 0.5, y: d.y + 0.5, text: `Level ${d.level}`, ttl: 1.2, life: 1.2 });
            state.events.push({ type: "level-up", id: d.id, level: d.level });
        }
    }

    // Every defense that hurt a zombie shares the credit: the killing blow
    // earns XP for the zombie's HP, every other one that hit it half that.
    // A burn ticks every step, so it doesn't flash the zombie white.
    function damageZombie(state, z, amount, d, flash = true) {
        if (z.gone) return;
        z.hp -= amount;
        if (flash) z.hitFlash = 0.12;
        z.hitBy.add(d.id);
        if (z.hp > 0) return;
        z.gone = true;
        state.kills += 1;
        d.kills += 1;
        const xp = z.maxHp * XP_PER_HP;
        addXp(state, d, xp);
        for (const id of z.hitBy) {
            if (id === d.id) continue;
            const helper = findDefense(state, id);
            if (!helper) continue;
            helper.assists += 1;
            addXp(state, helper, xp * ASSIST_SHARE);
        }
        if (state.mode === "siege") {
            state.gold += z.bounty;
            state.earned += z.bounty;
            state.effects.push({ kind: "points", gold: true, x: z.x, y: z.y, text: `+${z.bounty}`, ttl: 0.7, life: 0.7 });
        } else {
            state.effects.push({ kind: "points", x: z.x, y: z.y, text: "+1", ttl: 0.7, life: 0.7 });
        }
        state.effects.push({ kind: "splat", x: z.x, y: z.y, r: z.radius, ttl: 0.5, life: 0.5 });
        if (z.type === "king") state.events.push({ type: "king-down" });
    }

    // A source's slows don't stack with each other — the stronger one wins
    // and the longer one sets how long it lasts — but Frost, Tar and a
    // burn's haste all multiply together.
    function slowZombie(state, z, source, amount, duration) {
        const cur = z.slows[source];
        if (!cur || cur.until < state.time) {
            z.slows[source] = { amt: amount, until: state.time + duration };
            return;
        }
        if (amount >= cur.amt) cur.amt = amount;
        cur.until = Math.max(cur.until, state.time + duration);
    }

    function isSlowed(state, z) {
        return Object.values(z.slows).some((sl) => sl.until > state.time);
    }

    function speedFactor(state, z) {
        let f = z.burnUntil > state.time ? 1 + z.haste : 1;
        for (const sl of Object.values(z.slows)) if (sl.until > state.time) f *= 1 - sl.amt;
        return f;
    }

    // Like slows, burns don't stack: the hotter one wins and the longer one
    // sets how long it lasts. The burn's damage is credited to its tower.
    function burnZombie(state, z, s, tower) {
        if (s.burn >= z.burnDps || z.burnUntil < state.time) {
            z.burnDps = s.burn;
            z.burnBy = tower.id;
            z.haste = s.haste;
        }
        z.burnUntil = Math.max(z.burnUntil, state.time + s.burnFor);
    }

    function live(state) {
        return state.zombies.filter((z) => !z.gone);
    }

    function onTile(z, d) {
        return Math.floor(z.x) === d.x && Math.floor(z.y) === d.y;
    }

    // Most towers shoot whoever is furthest along the road; a "toughest"
    // tower shoots whoever has the most HP left, furthest along on a tie.
    function pickTarget(state, x, y, range, targets) {
        let best = null;
        for (const z of live(state)) {
            if (Math.hypot(z.x - x, z.y - y) > range + z.radius * 0.5) continue;
            if (!best) best = z;
            else if (targets === "toughest" ? z.hp > best.hp || (z.hp === best.hp && z.dist > best.dist) : z.dist > best.dist) best = z;
        }
        return best;
    }

    function splashAt(state, x, y, radius, fn) {
        for (const z of live(state)) {
            if (Math.hypot(z.x - x, z.y - y) <= radius + z.radius) fn(z);
        }
    }

    function fireTower(state, tower, target) {
        const s = statsOf(state, tower);
        const cx = tower.x + 0.5;
        const cy = tower.y + 0.5;
        tower.angle = Math.atan2(target.y - cy, target.x - cx);
        if (tower.type === "mage") {
            const hit = [target];
            let last = target;
            let damage = s.damage;
            const points = [{ x: cx, y: cy - 0.2 }, { x: target.x, y: target.y }];
            damageZombie(state, target, damage, tower);
            for (let i = 1; i < s.chains; i++) {
                let next = null;
                let nextD = Infinity;
                for (const z of live(state)) {
                    if (hit.includes(z)) continue;
                    const dd = Math.hypot(z.x - last.x, z.y - last.y);
                    if (dd < s.chainRange && dd < nextD) {
                        next = z;
                        nextD = dd;
                    }
                }
                if (!next) break;
                damage *= 0.8;
                hit.push(next);
                points.push({ x: next.x, y: next.y });
                damageZombie(state, next, damage, tower);
                last = next;
            }
            state.effects.push({ kind: "bolt", points, ttl: 0.18, life: 0.18 });
            return;
        }
        if (tower.type === "sniper") {
            damageZombie(state, target, s.damage, tower);
            state.effects.push({ kind: "shot", x: cx, y: cy, tx: target.x, ty: target.y, ttl: 0.2, life: 0.2 });
            return;
        }
        if (tower.type === "flame") {
            splashAt(state, target.x, target.y, s.splash, (z) => {
                burnZombie(state, z, s, tower);
                damageZombie(state, z, s.damage, tower);
            });
            state.effects.push({ kind: "flame", x: cx, y: cy, tx: target.x, ty: target.y, r: s.splash, ttl: 0.3, life: 0.3 });
            return;
        }
        const proj = DEFENSES[tower.type].projectile;
        state.projectiles.push({
            kind: proj.kind,
            speed: proj.speed,
            homing: proj.homing,
            x: cx,
            y: cy,
            tx: target.x,
            ty: target.y,
            targetId: target.id,
            ownerId: tower.id,
            damage: s.damage,
            splash: s.splash || 0,
            slow: s.slow || 0,
            slowFor: s.slowFor || 0,
            done: false
        });
    }

    function landProjectile(state, p) {
        const owner = findDefense(state, p.ownerId);
        if (!owner) return;
        if (p.kind === "arrow") {
            const target = state.zombies.find((z) => z.id === p.targetId && !z.gone);
            if (target) damageZombie(state, target, p.damage, owner);
            return;
        }
        if (p.kind === "shell") {
            splashAt(state, p.x, p.y, p.splash, (z) => damageZombie(state, z, p.damage, owner));
            state.effects.push({ kind: "boom", x: p.x, y: p.y, r: p.splash, ttl: 0.35, life: 0.35 });
            return;
        }
        splashAt(state, p.x, p.y, p.splash, (z) => {
            slowZombie(state, z, "frost", p.slow, p.slowFor);
            damageZombie(state, z, p.damage, owner);
        });
        state.effects.push({ kind: "frost", x: p.x, y: p.y, r: p.splash, ttl: 0.4, life: 0.4 });
    }

    function runTrap(state, trap, dt) {
        const s = statsOf(state, trap);
        const here = live(state).filter((z) => onTile(z, trap));
        if (trap.type === "mine") {
            trap.cooldown -= dt;
            if (trap.cooldown > 0 || !here.length) return;
            const cx = trap.x + 0.5;
            const cy = trap.y + 0.5;
            splashAt(state, cx, cy, s.splash, (z) => damageZombie(state, z, s.damage, trap));
            state.effects.push({ kind: "boom", x: cx, y: cy, r: s.splash, ttl: 0.45, life: 0.45 });
            trap.cooldown = s.rearm;
            return;
        }
        for (const z of here) {
            if (trap.type === "tar") slowZombie(state, z, "tar", s.slow, s.slowFor);
            damageZombie(state, z, s.dps * dt, trap);
        }
        trap.active = here.length > 0;
    }

    function step(state, dt) {
        if (state.phase !== "running" || dt <= 0) return;
        state.time += dt;

        // The next wave rolls in a short break after the last one finished
        // arriving, whether or not you've cleared it. In Siege the player
        // sends each wave.
        if (state.mode !== "siege" && state.time >= state.nextWaveAt) {
            state.wave += 1;
            const spawns = waveSpawns(state.map, state.wave);
            spawns.forEach((s) => state.queue.push({ ...s, at: s.at + state.time }));
            state.nextWaveAt = state.time + spawns[spawns.length - 1].at + WAVE_BREAK;
            state.events.push({ type: "wave", wave: state.wave });
        }
        while (state.queue.length && state.queue[0].at <= state.time) spawnZombie(state, state.queue.shift());

        for (const z of state.zombies) {
            if (z.gone) continue;
            const burning = z.burnUntil > state.time;
            if (burning) {
                const by = findDefense(state, z.burnBy);
                if (by) damageZombie(state, z, z.burnDps * dt, by, false);
                if (z.gone) continue;
            }
            z.dist += z.speed * speedFactor(state, z) * dt;
            z.hitFlash = Math.max(0, z.hitFlash - dt);
            placeZombie(state.map, z);
            if (z.dist >= state.map.length) {
                z.gone = true;
                state.leaked += 1;
                state.hp = Math.max(0, state.hp - z.damage);
                state.effects.push({ kind: "breach", x: state.map.castle.x + 0.5, y: state.map.castle.y + 0.1, text: `-${z.damage}`, ttl: 0.9, life: 0.9 });
                state.events.push({ type: "breach", damage: z.damage });
            }
        }

        for (const d of state.defenses) {
            if (d.kind === "trap") {
                runTrap(state, d, dt);
                continue;
            }
            d.cooldown -= dt;
            if (d.cooldown > 0) continue;
            const s = statsOf(state, d);
            const target = pickTarget(state, d.x + 0.5, d.y + 0.5, s.range, DEFENSES[d.type].targets);
            if (!target) {
                d.cooldown = 0;
                continue;
            }
            fireTower(state, d, target);
            d.cooldown = 1 / s.rate;
        }

        for (const p of state.projectiles) {
            // Shells fly to where the target stood when fired, so fast
            // zombies can outrun the blast; arrows and shards home in.
            const target = p.homing && state.zombies.find((z) => z.id === p.targetId && !z.gone);
            if (target) {
                p.tx = target.x;
                p.ty = target.y;
            }
            const dist = Math.hypot(p.tx - p.x, p.ty - p.y);
            const move = p.speed * dt;
            if (dist <= move) {
                p.x = p.tx;
                p.y = p.ty;
                p.done = true;
                landProjectile(state, p);
            } else {
                p.x += ((p.tx - p.x) / dist) * move;
                p.y += ((p.ty - p.y) / dist) * move;
            }
        }

        state.zombies = state.zombies.filter((z) => !z.gone);
        state.projectiles = state.projectiles.filter((p) => !p.done);
        for (const e of state.effects) e.ttl -= dt;
        state.effects = state.effects.filter((e) => e.ttl > 0);

        if (state.hp <= 0) {
            state.phase = "over";
            state.events.push({ type: "end", kills: state.kills, wave: state.wave });
        } else if (state.mode === "siege") {
            settleWaves(state);
        }
    }

    // ---------- Siege ----------
    // How much tougher than wave 1 a Siege wave's zombies are. Past the
    // last wave the horde keeps going, and grows faster.
    function siegeHp(wave) {
        const n = wave - 1;
        let f = 1 + SIEGE.growth[0] * n + SIEGE.growth[1] * n * n;
        if (wave > SIEGE.waves) f *= Math.pow(SIEGE.endless, wave - SIEGE.waves);
        return f;
    }

    // Most waves are a mix. In every ten, the 4th is a rush of Runners, the
    // 7th a wall of Brutes, and the 10th ends with a Zombie King.
    function siegeWaveKind(wave) {
        if (wave % 10 === 0) return "king";
        if (wave >= 4 && wave % 10 === 4) return "rush";
        if (wave >= 7 && wave % 10 === 7) return "brutes";
        return "mixed";
    }

    function siegeSpawn(type, at, wave, tough, bountyMul) {
        return { type, at, wave, hp: Math.round(ZOMBIES[type].hp * tough), bounty: Math.round(SIEGE.bounty[type] * bountyMul) };
    }

    // A Siege wave, the same every time for its map, number and difficulty.
    function siegeWaveSpawns(map, wave, difficulty = "normal") {
        const rng = mulberry32(hashString(`${map.seed}:siege:${wave}`));
        const tough = (SIEGE.difficulties[difficulty] || SIEGE.difficulties.normal).toughness * siegeHp(wave);
        const bountyMul = 1 + 0.05 * (wave - 1);
        const kind = siegeWaveKind(wave);
        let count = 6 + Math.floor(wave * 1.4);
        let gap = Math.max(0.4, 1.0 - wave * 0.018);
        if (kind === "rush") {
            count = Math.round(count * 1.2);
            gap *= 0.7;
        }
        if (kind === "brutes") count = Math.round(count * 0.45);
        const runnerOdds = wave >= 3 ? 0.22 : 0;
        const bruteOdds = wave >= 5 ? Math.min(0.25, 0.08 + wave * 0.006) : 0;
        const list = [];
        let t = 0;
        for (let i = 0; i < count; i++) {
            const r = rng();
            let type = "walker";
            if (kind === "rush") type = "runner";
            else if (kind === "brutes") type = r < 0.6 ? "brute" : "walker";
            else if (r < bruteOdds) type = "brute";
            else if (r < bruteOdds + runnerOdds) type = "runner";
            list.push(siegeSpawn(type, t, wave, tough, bountyMul));
            t += type === "runner" ? gap * 0.55 : type === "brute" ? gap * 1.6 : gap;
        }
        if (kind === "king") list.push(siegeSpawn("king", t + 1.5, wave, tough, bountyMul));
        return list;
    }

    // Paid when the field is clear of a wave.
    function siegeWaveBonus(wave) {
        return 20 + wave * 4;
    }

    // Paid for sending a wave while the last one is still on the road.
    function earlyBonus(wave) {
        return 5 + wave;
    }

    function createSiege({ id, difficulty = "normal" } = {}) {
        const diff = SIEGE.difficulties[difficulty] ? difficulty : "normal";
        const state = createGame(siegeMap(id != null ? id : Math.floor(Math.random() * 1e9)));
        // The clock runs from the start, so build effects play out before wave 1.
        state.phase = "running";
        state.mode = "siege";
        state.difficulty = diff;
        state.stock = {};
        state.hp = SIEGE.difficulties[diff].hp;
        state.maxHp = state.hp;
        state.gold = SIEGE.difficulties[diff].gold;
        state.earned = 0;
        state.waveActive = false;
        state.paidWave = 0;
        state.endless = false;
        return state;
    }

    function upgradeCost(d) {
        return d.level < SIEGE.maxLevel ? Math.round(SIEGE.cost[d.type] * SIEGE.upgrade[d.level - 1]) : null;
    }

    // Everything spent on a defense comes back if it's sold before it has
    // seen a wave; after that, SIEGE.sellBack of it.
    function sellValue(state, d) {
        return d.refundable ? d.spent : Math.floor(d.spent * SIEGE.sellBack);
    }

    function siegeProblem(state) {
        if (state.mode !== "siege") return "That's for the full game.";
        if (state.phase === "over") return "The castle has fallen.";
        return null;
    }

    function upgrade(state, id) {
        const problem = siegeProblem(state);
        if (problem) return { ok: false, reason: problem };
        const d = findDefense(state, id);
        if (!d) return { ok: false, reason: "Nothing there." };
        const cost = upgradeCost(d);
        if (cost == null) return { ok: false, reason: `That ${DEFENSES[d.type].name} is at its top level.` };
        if (state.gold < cost) return { ok: false, reason: `Not enough gold — the upgrade costs ${cost}.` };
        state.gold -= cost;
        d.spent += cost;
        d.level += 1;
        if (state.waveActive) d.refundable = false;
        state.effects.push({ kind: "levelup", x: d.x + 0.5, y: d.y + 0.5, text: `Level ${d.level}`, ttl: 1.2, life: 1.2 });
        return { ok: true, defense: d, cost };
    }

    function sell(state, id) {
        const problem = siegeProblem(state);
        if (problem) return { ok: false, reason: problem };
        const d = findDefense(state, id);
        if (!d) return { ok: false, reason: "Nothing there." };
        const value = sellValue(state, d);
        state.gold += value;
        state.defenses = state.defenses.filter((x) => x !== d);
        return { ok: true, defense: d, value };
    }

    function nextWave(state) {
        const problem = siegeProblem(state);
        if (problem) return { ok: false, reason: problem };
        if (state.phase === "won") return { ok: false, reason: "You've won. Play on to keep going." };
        if (!state.defenses.length && state.wave === 0) return { ok: false, reason: "Build something first." };
        if (state.queue.length) return { ok: false, reason: "This wave is still arriving." };
        const early = state.waveActive ? earlyBonus(state.wave + 1) : 0;
        state.gold += early;
        state.earned += early;
        state.wave += 1;
        siegeWaveSpawns(state.map, state.wave, state.difficulty).forEach((sp) => state.queue.push({ ...sp, at: sp.at + state.time }));
        state.waveActive = true;
        state.defenses.forEach((d) => { d.refundable = false; });
        state.events.push({ type: "wave", wave: state.wave, early });
        return { ok: true, early };
    }

    // Once the road is clear, pay each finished wave's bonus, and after the
    // last wave, the game is won.
    function settleWaves(state) {
        if (!state.waveActive || state.queue.length || state.zombies.length) return;
        state.waveActive = false;
        let bonus = 0;
        while (state.paidWave < state.wave) {
            state.paidWave += 1;
            bonus += siegeWaveBonus(state.paidWave);
        }
        state.gold += bonus;
        state.earned += bonus;
        state.events.push({ type: "wave-clear", wave: state.wave, bonus });
        if (state.wave >= SIEGE.waves && !state.endless) {
            state.phase = "won";
            state.events.push({ type: "victory", wave: state.wave, kills: state.kills });
        }
    }

    function playOn(state) {
        if (state.mode !== "siege" || state.phase !== "won") return { ok: false, reason: "Nothing to play on from." };
        state.phase = "running";
        state.endless = true;
        return { ok: true };
    }

    // A Siege game between waves, to save and pick up later. Mid-wave
    // there's nothing to save: a reload goes back to the last break.
    function siegeSnapshot(state) {
        if (state.mode !== "siege" || state.waveActive || state.queue.length || state.phase === "over") return null;
        return {
            v: 1,
            id: state.map.id,
            difficulty: state.difficulty,
            gold: state.gold,
            hp: state.hp,
            wave: state.wave,
            kills: state.kills,
            leaked: state.leaked,
            earned: state.earned,
            paidWave: state.paidWave,
            endless: state.endless,
            won: state.phase === "won",
            defenses: state.defenses.map((d) => ({ type: d.type, x: d.x, y: d.y, level: d.level, spent: d.spent, kills: d.kills, assists: d.assists, refundable: !!d.refundable }))
        };
    }

    function restoreSiege(snap) {
        if (!snap || snap.v !== 1 || snap.id == null) return null;
        const state = createSiege({ id: snap.id, difficulty: snap.difficulty });
        state.gold = Infinity;
        for (const s of Array.isArray(snap.defenses) ? snap.defenses : []) {
            const res = place(state, s.type, s.x, s.y);
            if (!res.ok) return null;
            const d = res.defense;
            d.level = Math.min(SIEGE.maxLevel, Math.max(1, Math.floor(s.level) || 1));
            d.spent = Number(s.spent) || SIEGE.cost[s.type];
            d.kills = Number(s.kills) || 0;
            d.assists = Number(s.assists) || 0;
            d.refundable = !!s.refundable;
        }
        const n = (v, min = 0) => Math.max(min, Math.floor(Number(v)) || 0);
        state.gold = n(snap.gold);
        state.hp = Math.min(state.maxHp, n(snap.hp, 1));
        state.wave = n(snap.wave);
        state.kills = n(snap.kills);
        state.leaked = n(snap.leaked);
        state.earned = n(snap.earned);
        state.paidWave = Math.min(state.wave, n(snap.paidWave));
        state.endless = !!snap.endless;
        if (snap.won && !state.endless) state.phase = "won";
        return state;
    }

    // The official result of a layout on a date. The server replays this to
    // rank a run, so a posted score can't claim more than the layout earns.
    function replay(dateStr, layout) {
        const state = createGame(dailyMap(dateStr));
        if (!Array.isArray(layout) || !layout.length) return { ok: false, reason: "Build something first." };
        for (const d of layout) {
            const res = place(state, d && d.type, d && d.x, d && d.y);
            if (!res.ok) return { ok: false, reason: res.reason };
        }
        const started = startRun(state);
        if (!started.ok) return started;
        let steps = 0;
        while (state.phase === "running" && steps < MAX_STEPS) {
            step(state, STEP);
            steps += 1;
        }
        return { ok: true, kills: state.kills, wave: state.wave, rules: RULES };
    }

    function drainEvents(state) {
        const out = state.events;
        state.events = [];
        return out;
    }

    return {
        SIZE,
        RULES,
        SIEGE,
        MAX_EACH,
        START_HP,
        WAVE_BREAK,
        KING_EVERY,
        STEP,
        MAX_LEVEL,
        LEVEL_XP,
        XP_PER_HP,
        ASSIST_SHARE,
        DEFENSES,
        TOWER_TYPES,
        TRAP_TYPES,
        ZOMBIES,
        canPlace,
        continueEndless: playOn,
        createGame,
        createSiege,
        earlyBonus,
        nextWave,
        restoreSiege,
        sell,
        sellValue,
        siegeMap,
        siegeSnapshot,
        siegeWaveBonus,
        siegeWaveKind,
        siegeWaveSpawns,
        statsOf,
        upgrade,
        upgradeCost,
        dailyMap,
        dayNumber,
        defenseAt,
        drainEvents,
        findDefense,
        isGrass,
        isSlowed,
        isRoad,
        localDateString,
        place,
        placementProblem,
        pointAt,
        remove,
        replay,
        startRun,
        stats,
        step,
        waveSpawns,
        xpForNext
    };
});
