// Turns the text in openings-*.js into positions: one frame per move, each holding every piece under a lasting id,
// so the board can slide a piece from one frame to the next. Runs in node too, where the tests replay every line.
(function (root) {
    const Chess = root.Chess || require("./chess.js").Chess;

    const first = () => {
        const pos = Chess.start();
        return { pos, pieces: pos.board.flatMap((kind, at) => (kind ? [{ id: at, kind, at }] : [])) };
    };

    function next(frame, written) {
        const [, san, grade] = written.match(/^(.*?)([?!]*)$/);
        const move = Chess.read(frame.pos, san), us = frame.pos.turn === "w", pos = Chess.play(frame.pos, move);
        const gone = move.ep ? move.to + (us ? 8 : -8) : move.to;
        const pieces = frame.pieces.filter((p) => p.at !== gone).map((p) => {
            if (p.at === move.from) return { ...p, at: move.to, kind: pos.board[move.to] };
            return move.rook && p.at === move.rook[0] ? { ...p, at: move.rook[1] } : p;
        });
        return { pos, pieces, san, grade, move, us, check: Chess.inCheck(pos) };
    }

    // Plain moves, no words: the position an error starts from, or the picture of an opening.
    const replay = (text) => text.split(" ").reduce((frames, san) => [...frames, next(frames.at(-1), san)], [first()]);

    // A line to step through. Frame 0 is where it starts, with the idea as its text.
    function open({ idea, line, from = "" }) {
        const lead = from ? replay(from) : [first()], start = lead.at(-1);
        const frames = [{ ...start, text: idea, marks: [], ply: lead.length - 1 }];
        for (const row of line.trim().split("\n")) {
            const [san, text, marks = ""] = row.split("|").map((s) => s.trim());
            frames.push({ ...next(frames.at(-1), san), text, marks: marks.split(" ").filter(Boolean), ply: frames.at(-1).ply + 1 });
        }
        return { frames, lead: lead.slice(1) };
    }

    // "1.e4 e5 2.Nf3", with "…" when it starts on Black's move
    const number = (ply, lone) => (ply % 2 ? `${(ply + 1) / 2}.` : lone ? `${ply / 2}…` : "");

    root.Lessons = { replay, open, number };
})(typeof window === "undefined" ? module.exports : window);
