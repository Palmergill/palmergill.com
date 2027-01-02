// Draws a board and its pieces as SVG: flat shapes in the style of the homepage icons. 45 units to a square.
(function () {
    const NS = "http://www.w3.org/2000/svg", S = 45;
    const { index, name } = window.Chess;
    // Each piece is drawn for a 45 x 45 square. Class "d" is detail, drawn in the piece's line color.
    const BASE = '<path d="M11 40v-2.500a3.500 3.500 0 0 1 3.500-3.500h16a3.500 3.500 0 0 1 3.500 3.500V40z"/>';
    const SHAPES = {
        p: '<path d="M16.500 34c1-4.500 4-6 4-11.500h4c0 5.500 3 7 4 11.500z"/><path d="M16 23.500v-2.500h13v2.500z"/><circle cx="22.500" cy="15.500" r="6"/>' + BASE,
        r: '<path d="M15.500 34l1.500-15h11l1.500 15z"/><path d="M12 8h5v3.500h3V8h5v3.500h3V8h5v8.500L30 20H15l-3-3.500z"/>' + BASE,
        n: '<path d="M14.500 34c-.5-6.500 6-9 7-14.500-2.500 1.800-4.500 3.300-7.500 3.800-1.200 2-4.800 1.700-5.300-.8-.4-2.200 1.300-4 2.600-5.800 1.200-3.800 3.700-6.400 7.200-7.700L19.500 5l4.800 3.600C31.500 9.800 35 16.500 33.500 25c-.6 3.600-2 6-2.500 9z"/><path class="d" d="M27.500 13.500c3.300 3.300 3.500 9 1.500 14"/><circle class="dot" cx="18.800" cy="14.500" r="1.400"/>' + BASE,
        b: '<path d="M17 34c.5-3.500 2-5 2.500-8h6c.5 3 2 4.500 2.500 8z"/><path d="M22.500 8.500c5 3.700 8 7.700 8 12 0 3-1.800 5-4 6.500h-8c-2.200-1.500-4-3.500-4-6.500 0-4.300 3-8.300 8-12z"/><circle cx="22.500" cy="6.800" r="2.600"/><path class="d" d="M25.500 13.500l-4 7.500"/>' + BASE,
        q: '<path d="M14 34L8.500 14.500l7.500 8L17.500 10l5 11.500 5-11.500L29 22.500l7.500-8L31 34z"/><circle cx="8.500" cy="13" r="2.500"/><circle cx="17.300" cy="8.500" r="2.500"/><circle cx="27.700" cy="8.500" r="2.500"/><circle cx="36.500" cy="13" r="2.500"/><path class="d" d="M14.500 30h16"/>' + BASE,
        k: '<path d="M21 13V9.500h-3.500v-3H21V3.500h3v3h3.500v3H24V13z"/><path d="M15 34c-1-5.500-6-8-6-13.500 0-5.500 7-8 13.500-2.500C29 12.500 36 15 36 20.500 36 26 31 28.500 30 34z"/><path class="d" d="M22.500 18v11M14.500 30h16"/>' + BASE,
    };

    const el = (tag, attrs, parent) => {
        const node = document.createElementNS(NS, tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        if (parent) parent.append(node);
        return node;
    };

    const SPOKEN = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
    const spoken = (pieces) => ["White", "Black"].map((side) => `${side}: ${pieces
        .filter((p) => (p.kind < "a") === (side === "White")).sort((a, b) => "kqrbnp".indexOf(a.kind.toLowerCase()) - "kqrbnp".indexOf(b.kind.toLowerCase()))
        .map((p) => `${SPOKEN[p.kind.toLowerCase()]} ${name(p.at)}`).join(", ")}`).join(". ");

    // side: whose pieces sit at the bottom. show(frame) moves the pieces there from wherever they are.
    function Board(side) {
        const svg = el("svg", { viewBox: `0 0 ${S * 8} ${S * 8}`, class: "board", role: "img" });
        const spot = (i) => (side === "w" ? [i % 8, i >> 3] : [7 - (i % 8), 7 - (i >> 3)]);
        const mid = (sq) => spot(index(sq)).map((n) => (n + 0.5) * S);
        el("rect", { width: S * 8, height: S * 8, class: "light" }, svg);
        el("path", { class: "dark", d: Array.from({ length: 64 }, (_, i) => i).filter((i) => ((i >> 3) + i) % 2).map((i) => `M${(i % 8) * S} ${(i >> 3) * S}h${S}v${S}h${-S}z`).join("") }, svg);
        const under = el("g", {}, svg);
        for (let n = 0; n < 8; n++) {
            const file = "abcdefgh"[side === "w" ? n : 7 - n], rank = side === "w" ? 8 - n : n + 1;
            el("text", { x: n * S + S - 3, y: S * 8 - 3.5, "text-anchor": "end", class: n % 2 ? "on-light" : "on-dark" }, svg).textContent = file;
            el("text", { x: 3, y: n * S + 11, class: n % 2 ? "on-dark" : "on-light" }, svg).textContent = rank;
        }
        const men = el("g", {}, svg), over = el("g", {}, svg), shown = new Map();

        function show(frame) {
            const here = new Set(frame.pieces.map((p) => p.id));
            for (const [id, man] of shown) if (!here.has(id)) { man.node.remove(); shown.delete(id); }
            for (const p of frame.pieces) {
                let man = shown.get(p.id);
                if (!man) shown.set(p.id, (man = { node: el("g", {}, men) }));
                if (man.kind !== p.kind) {
                    man.kind = p.kind;
                    man.node.setAttribute("class", `man ${p.kind < "a" ? "white" : "black"}`);
                    man.node.innerHTML = SHAPES[p.kind.toLowerCase()];
                }
                const [x, y] = spot(p.at);
                man.node.style.transform = `translate(${x * S}px, ${y * S}px)`;
            }
            if (frame.move) men.append(shown.get(frame.pieces.find((p) => p.at === frame.move.to).id).node); // the mover slides over the rest

            under.replaceChildren();
            over.replaceChildren();
            const wash = (i, type) => { const [x, y] = spot(i); el("rect", { x: x * S, y: y * S, width: S, height: S, class: type }, under); };
            if (frame.move) [frame.move.from, frame.move.to].forEach((i) => wash(i, "moved"));
            if (frame.check) wash(frame.pos.board.indexOf(frame.pos.turn === "w" ? "K" : "k"), "checked");
            for (const mark of frame.marks || []) {
                const [x1, y1] = mid(mark.slice(0, 2));
                if (mark.length === 2) { el("circle", { cx: x1, cy: y1, r: S * 0.44, class: "ring" }, over); continue; }
                const [x2, y2] = mid(mark.slice(2)), far = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / far, uy = (y2 - y1) / far;
                const at = (along, aside) => `${(x1 + ux * along - uy * aside).toFixed(1)} ${(y1 + uy * along + ux * aside).toFixed(1)}`;
                const tip = far - 5, neck = far - 20;
                el("path", { class: "arrow", d: `M${at(16, 3)}L${at(neck, 3)}L${at(neck, 9)}L${at(tip, 0)}L${at(neck, -9)}L${at(neck, -3)}L${at(16, -3)}z` }, over);
            }
            if (frame.grade) {
                const [x, y] = spot(frame.move.to), g = el("g", { class: frame.grade.startsWith("?") ? "grade bad" : "grade good", transform: `translate(${Math.min(x * S + S - 4, S * 8 - 10)} ${Math.max(y * S + 4, 10)})` }, over);
                el("circle", { r: 9.5 }, g);
                el("text", { y: 4.6, "text-anchor": "middle" }, g).textContent = frame.grade;
            }
            svg.setAttribute("aria-label", `Chess board. ${spoken(frame.pieces)}.`);
        }
        return { svg, show };
    }

    window.Board = Board;
})();
