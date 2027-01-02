// The rules of chess, as far as replaying a line needs them: legal moves, and a move in standard notation
// ("Nxf7+") turned into the squares it uses. No DOM, so node can run it too.
// A board is 64 squares from a8 to h1, each null or a letter: capitals are White, small letters Black.
(function (root) {
    const START = "rnbqkbnrpppppppp" + ".".repeat(32) + "PPPPPPPPRNBQKBNR";
    const name = (i) => "abcdefgh"[i % 8] + (8 - (i >> 3));
    const index = (sq) => "abcdefgh".indexOf(sq[0]) + (8 - sq[1]) * 8;
    const white = (p) => p < "a";
    const ROOK = [[0, 1], [0, -1], [1, 0], [-1, 0]], BISHOP = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
    const STEPS = { n: KNIGHT, k: [...ROOK, ...BISHOP], r: ROOK, b: BISHOP, q: [...ROOK, ...BISHOP] };

    const start = () => ({ board: [...START].map((c) => (c === "." ? null : c)), turn: "w", castle: "KQkq", ep: -1 });
    const step = (i, [dr, dc]) => { const r = (i >> 3) + dr, c = (i % 8) + dc; return r < 0 || r > 7 || c < 0 || c > 7 ? -1 : r * 8 + c; };

    function attacked(board, target, byWhite) {
        const is = (i, kinds) => i >= 0 && board[i] && white(board[i]) === byWhite && kinds.includes(board[i].toLowerCase());
        if (KNIGHT.some((d) => is(step(target, d), "n")) || STEPS.k.some((d) => is(step(target, d), "k"))) return true;
        if ([1, -1].some((dc) => is(step(target, [byWhite ? 1 : -1, dc]), "p"))) return true;
        return [[ROOK, "rq"], [BISHOP, "bq"]].some(([dirs, kinds]) => dirs.some((d) => {
            let i = step(target, d);
            while (i >= 0 && !board[i]) i = step(i, d);
            return is(i, kinds);
        }));
    }

    const inCheck = (pos, side = pos.turn) => attacked(pos.board, pos.board.indexOf(side === "w" ? "K" : "k"), side !== "w");

    function play(pos, move) {
        const board = pos.board.slice(), piece = board[move.from], us = pos.turn === "w";
        board[move.from] = null;
        board[move.to] = move.promo ? (us ? move.promo.toUpperCase() : move.promo) : piece;
        if (move.ep) board[move.to + (us ? 8 : -8)] = null;
        if (move.rook) { board[move.rook[1]] = board[move.rook[0]]; board[move.rook[0]] = null; }
        const lost = { 60: "KQ", 4: "kq", 63: "K", 56: "Q", 7: "k", 0: "q" };
        const gone = (lost[move.from] || "") + (lost[move.to] || "");
        return {
            board, turn: us ? "b" : "w",
            castle: [...pos.castle].filter((c) => !gone.includes(c)).join(""),
            ep: piece.toLowerCase() === "p" && Math.abs(move.to - move.from) === 16 ? (move.to + move.from) / 2 : -1,
        };
    }

    function moves(pos) {
        const { board } = pos, us = pos.turn === "w", out = [];
        const add = (from, to, more) => out.push({ from, to, piece: board[from], taken: board[to], ...more });
        board.forEach((piece, from) => {
            if (!piece || white(piece) !== us) return;
            const kind = piece.toLowerCase();
            if (kind === "p") {
                const ahead = us ? -1 : 1, last = us ? 0 : 7;
                const go = (to, more) => (to >> 3 === last ? [..."qrbn"].forEach((promo) => add(from, to, { ...more, promo })) : add(from, to, more));
                const one = step(from, [ahead, 0]);
                if (!board[one]) {
                    go(one);
                    if (from >> 3 === (us ? 6 : 1) && !board[one + ahead * 8]) add(from, one + ahead * 8);
                }
                for (const dc of [1, -1]) {
                    const to = step(from, [ahead, dc]);
                    if (to < 0) continue;
                    if (board[to] && white(board[to]) !== us) go(to);
                    else if (to === pos.ep) add(from, to, { ep: true, taken: us ? "p" : "P" });
                }
                return;
            }
            for (const d of STEPS[kind]) {
                let to = step(from, d);
                while (to >= 0) {
                    if (!board[to] || white(board[to]) !== us) add(from, to);
                    if (board[to] || "nk".includes(kind)) break;
                    to = step(to, d);
                }
            }
            if (kind === "k" && !attacked(board, from, !us)) {
                const open = (...list) => list.every((i) => !board[i]), safe = (i) => !attacked(board, i, !us);
                if (pos.castle.includes(us ? "K" : "k") && open(from + 1, from + 2) && safe(from + 1)) add(from, from + 2, { rook: [from + 3, from + 1] });
                if (pos.castle.includes(us ? "Q" : "q") && open(from - 1, from - 2, from - 3) && safe(from - 1)) add(from, from - 2, { rook: [from - 4, from - 1] });
            }
        });
        return out.filter((m) => !inCheck(play(pos, m), pos.turn));
    }

    // "Nbd7", "exf8=Q+", "O-O" -> the one legal move it names
    function read(pos, san) {
        const bare = san.replace(/[+#!?]/g, "");
        const fits = bare.startsWith("O-O")
            ? moves(pos).filter((m) => m.rook && (m.to > m.from) === (bare === "O-O"))
            : (() => {
                const [, kind, file, rank, to, promo] = bare.match(/^([KQRBN]?)([a-h]?)([1-8]?)x?([a-h][1-8])(?:=([QRBN]))?$/) || [];
                return to ? moves(pos).filter((m) => m.to === index(to) && m.piece.toUpperCase() === (kind || "P") && !m.rook
                    && (!file || name(m.from)[0] === file) && (!rank || name(m.from)[1] === rank) && (m.promo || "") === (promo || "").toLowerCase()) : [];
            })();
        if (fits.length !== 1) throw new Error(`${san}: ${fits.length} legal moves fit`);
        return fits[0];
    }

    const fen = (pos) => `${Array.from({ length: 8 }, (_, r) => pos.board.slice(r * 8, r * 8 + 8).map((p) => p || "1").join("").replace(/1+/g, (s) => s.length)).join("/")} ${pos.turn} ${pos.castle || "-"} ${pos.ep < 0 ? "-" : name(pos.ep)} 0 1`;

    root.Chess = { start, moves, play, read, inCheck, fen, name, index };
})(typeof window === "undefined" ? module.exports : window);
