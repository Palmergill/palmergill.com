// Pure pieces of the NFL pages: number formats, table columns, and the heat
// scale. No DOM and no fetching, so it can be loaded and checked on its own.
(function () {
    "use strict";

    const DASH = "—";

    function fixed(places) {
        return (v) => (v == null ? DASH : Number(v).toFixed(places));
    }
    function signed(places) {
        return (v) => {
            if (v == null) return DASH;
            const text = Math.abs(v).toFixed(places);
            return Number(text) === 0 ? text : `${v > 0 ? "+" : "−"}${text}`; // never "−0.00"
        };
    }
    const whole = (v) => (v == null ? DASH : Math.round(v).toLocaleString("en-US"));
    const plain = (v) => (v == null ? DASH : String(v));
    const percent = (v) => (v == null ? DASH : `${Number(v).toFixed(0)}%`);
    const percent1 = (v) => (v == null ? DASH : `${Number(v).toFixed(1)}%`);
    const triple = (v) => (v ? (v[2] ? v.join("-") : `${v[0]}-${v[1]}`) : DASH);

    // key, label, format, and which way is good: 1 high, -1 low, 0 neither
    // (a style, like depth of target). Zero-direction columns are not shaded.
    const c = (key, label, format, dir = 1) => ({ key, label, format, dir });

    const TEAM_SETS = {
        Overview: [
            c("ppg", "Pts/g", fixed(1)), c("papg", "Allowed/g", fixed(1), -1), c("diff", "Diff", signed(0)),
            c("srs", "Schedule-adj. rating", signed(1)), c("off_epa", "Off EPA/play", signed(2)),
            c("def_epa", "Def EPA/play", signed(2), -1), c("ats", "Vs spread", triple, 0), c("ou", "Over-under", triple, 0),
        ],
        Offense: [
            c("off_epa", "EPA/play", signed(2)), c("off_pepa", "Pass EPA", signed(2)), c("off_repa", "Rush EPA", signed(2)),
            c("off_succ", "Success", percent1), c("off_ypp", "Yds/play", fixed(1)), c("off_xpl", "Explosive", percent1),
            c("off_third", "3rd down", percent1), c("off_rz", "Red zone TD", percent1), c("off_sack", "Sacked", percent1, -1),
            c("off_to", "Turnovers", whole, -1), c("off_proe", "Pass over expected", signed(1), 0),
        ],
        Defense: [
            c("def_epa", "EPA/play", signed(2), -1), c("def_pepa", "Pass EPA", signed(2), -1), c("def_repa", "Rush EPA", signed(2), -1),
            c("def_succ", "Success", percent1, -1), c("def_ypp", "Yds/play", fixed(1), -1), c("def_xpl", "Explosive", percent1, -1),
            c("def_third", "3rd down", percent1, -1), c("def_rz", "Red zone TD", percent1, -1), c("def_sack", "Sack rate", percent1),
            c("def_to", "Takeaways", whole),
        ],
    };

    const FANTASY = [
        c("fpg", "Pts/g", fixed(1)), c("xfpg", "Expected/g", fixed(1)), c("fpoe", "Over expected", signed(1)),
        c("fpts", "Total", fixed(1)),
    ];
    const RECEIVING = [
        c("tgt", "Targets", whole), c("rec", "Rec", whole), c("recyd", "Yards", whole), c("rectd", "TD", whole),
        c("ypr", "Yds/rec", fixed(1)), c("ypt", "Yds/target", fixed(1)), c("catch", "Catch", percent),
        c("recepa", "EPA/target", signed(2)),
    ];
    const RECEIVER_USAGE = [
        c("snap", "Snaps", percent), c("ts", "Target share", percent1), c("ays", "Air yard share", percent1),
        c("wopr", "WOPR", fixed(2)), c("tadot", "Target depth", fixed(1), 0), c("rzt", "Red zone tgt", whole),
        c("ezt", "End zone tgt", whole),
    ];
    // `season` columns are published as season totals, so the last-4 view
    // has nothing to put in them and drops them.
    const s = (...args) => ({ ...c(...args), season: true });
    const TACKLING = [
        c("tkl", "Tackles", whole), c("solo", "Solo", whole), c("tfl", "TFL", whole),
        c("dsk", "Sacks", fixed(1)), c("qbh", "QB hits", whole), s("prss", "Pressures", whole),
        c("dint", "INT", whole), c("pd", "Passes def.", whole), c("ff", "Forced fum.", whole), c("dtd", "TD", whole),
        s("miss", "Missed tkl", percent1, -1), c("sn", "Snaps", whole),
    ];
    // The first column is the default sort, and linemen are read by sacks.
    const PASS_RUSH = [...TACKLING].sort((a, b) => (b.key === "dsk") - (a.key === "dsk"));

    const PLAYER_SETS = {
        QB: {
            Fantasy: [...FANTASY, c("ptd", "Pass TD", whole), c("ryd", "Rush yds", whole), c("rtd", "Rush TD", whole)],
            Passing: [
                c("cmp", "Cmp", whole), c("att", "Att", whole), c("cmpp", "Cmp %", percent1), c("pyd", "Yards", whole),
                c("ypa", "Yds/att", fixed(1)), c("ptd", "TD", whole), c("int", "INT", whole, -1), c("sk", "Sacks", whole, -1),
            ],
            Efficiency: [
                c("epadb", "EPA/dropback", signed(2)), c("cpoe", "Cmp over expected", signed(1)), s("qbr", "QBR", fixed(1)),
                c("adot", "Pass depth", fixed(1), 0), s("ttt", "Time to throw", fixed(2), 0), s("press", "Pressured", percent1, -1),
                s("bad", "Bad throws", percent1, -1), s("ontgt", "On target", percent1), s("agg", "Tight window", percent1, 0),
            ],
        },
        RB: {
            Fantasy: [...FANTASY, c("opp", "Carries + tgt/g", fixed(1)), c("tds", "TD", whole)],
            Usage: [
                c("snap", "Snaps", percent), c("car", "Carries", whole), c("tgt", "Targets", whole), c("ts", "Target share", percent1),
                c("rzc", "Red zone car", whole), c("i5c", "Inside-5 car", whole), c("rzt", "Red zone tgt", whole),
            ],
            Rushing: [
                c("ryd", "Yards", whole), c("ypc", "Yds/car", fixed(1)), c("rtd", "TD", whole), c("rx", "12+ yd runs", whole),
                c("rushepa", "EPA/car", signed(2)), s("ryoe", "Yds over exp./car", signed(2)), s("ybc", "Before contact", fixed(1)),
                s("yaco", "After contact", fixed(1)), s("brk", "Broken tkl", whole), s("box8", "8+ in box", percent, 0),
            ],
            Receiving: RECEIVING,
        },
        WR: {
            Fantasy: [...FANTASY, c("tgt", "Targets", whole), c("tds", "TD", whole)],
            Usage: RECEIVER_USAGE,
            Receiving: RECEIVING,
            Tracking: [
                s("sep", "Separation", fixed(1)), s("cush", "Cushion", fixed(1), 0), c("yacr", "YAC/rec", fixed(1)),
                s("yacoe", "YAC over exp.", signed(1)), s("drop", "Drops", whole, -1), s("dropp", "Drop rate", percent1, -1),
            ],
        },
        K: {
            Kicking: [
                c("kpts", "Points", whole), c("fgm", "FG", whole), c("fga", "Att", whole), c("fgp", "FG %", percent1),
                c("fg50", "50+ yds", whole), c("xpm", "XP", whole), c("xpa", "XP att", whole),
            ],
        },
        DL: { Defense: PASS_RUSH }, LB: { Defense: TACKLING }, DB: { Defense: TACKLING },
    };
    PLAYER_SETS.TE = PLAYER_SETS.WR;

    const GROUP_LABELS = { QB: "QB", RB: "RB", WR: "WR", TE: "TE", K: "K", DL: "D-line", LB: "LB", DB: "DB" };
    const FANTASY_GROUPS = ["QB", "RB", "WR", "TE"];

    function setsFor(group, windowKey) {
        return Object.fromEntries(Object.entries(PLAYER_SETS[group])
            .map(([name, columns]) => [name, columns.filter((col) => windowKey === "season" || !col.season)])
            .filter(([, columns]) => columns.length));
    }

    // Every column a position has, by key: the player page labels its ranks
    // from the same list the leaderboards use.
    function columnFor(group, key) {
        for (const columns of Object.values(PLAYER_SETS[group])) {
            const found = columns.find((col) => col.key === key);
            if (found) return found;
        }
        return null;
    }

    // Which way a header click sorts first, and what an unknown value does:
    // it goes last either way.
    function sortRows(rows, key, dir) {
        return rows.slice().sort((a, b) => {
            const x = a[key], y = b[key];
            if (x == null || y == null) return (x == null) - (y == null);
            if (typeof x === "string") return dir * x.localeCompare(y);
            if (Array.isArray(x)) return dir * ((x[0] - x[1]) - (y[0] - y[1]));
            return dir * (x - y);
        });
    }

    // Shade by standing in the group, not by raw value, so one outlier does
    // not wash out everybody else. 1 best, -1 worst; the middle stays bare.
    function standing(values, value, dir) {
        if (value == null || !dir) return 0;
        const known = values.filter((v) => v != null);
        if (known.length < 4) return 0;
        const below = known.filter((v) => v < value).length;
        const same = known.filter((v) => v === value).length;
        return ((below + (same - 1) / 2) / (known.length - 1) * 2 - 1) * dir;
    }

    function heat(score) {
        const strength = Math.max(0, Math.abs(score) - 0.3) / 0.7;
        if (!strength) return "";
        const color = score > 0 ? "47, 111, 176" : "194, 96, 47";
        return `rgba(${color}, ${(strength * 0.3).toFixed(3)})`;
    }

    function ordinal(n) {
        const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
        return `${n}${tail}`;
    }

    function gameDate(date, time) {
        if (!date) return "";
        const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        if (!time) return day;
        const [hour, minute] = time.split(":").map(Number);
        return `${day}, ${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"} ET`;
    }

    // `line` is how many points the team is favoured by.
    function spread(line) {
        if (line == null) return DASH;
        return line === 0 ? "Even" : line > 0 ? `−${line}` : `+${-line}`;
    }

    function record(parts) {
        if (!parts || parts[0] == null) return "";
        return parts[2] ? parts.join("-") : `${parts[0]}-${parts[1]}`;
    }

    const ROUNDS = { WC: "Wild card", DIV: "Divisional", CON: "Conference", SB: "Super Bowl" };
    const weekLabel = (week, type) => ROUNDS[type] || `Week ${week}`;

    function height(inches) {
        return inches ? `${Math.floor(inches / 12)}′${Math.round(inches % 12)}″` : null;
    }

    function age(born) {
        if (!born) return null;
        const birth = new Date(`${born}T00:00:00`), now = new Date();
        const early = now.getMonth() < birth.getMonth()
            || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate());
        return now.getFullYear() - birth.getFullYear() - early;
    }

    // Round axis ticks covering [low, high].
    function ticks(low, high, count = 5) {
        const raw = (high - low) / count || 1;
        const power = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((v) => v >= raw);
        const out = [];
        for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i += 1) out.push(+(i * step).toFixed(6));
        return out;
    }

    window.NflFormat = {
        DASH, fixed, signed, whole, plain, percent, percent1, TEAM_SETS, GROUP_LABELS, FANTASY_GROUPS,
        setsFor, columnFor, sortRows, standing, heat, ordinal, gameDate, spread, record, weekLabel, height, age, ticks,
    };
})();
