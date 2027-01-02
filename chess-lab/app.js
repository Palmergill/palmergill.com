// Two views on one page. The deck: one slide per opening, swiped sideways. The lesson: one line on a board, a move at a time.
// The address says which: #italian is a slide, #italian/play and #italian/against are main lines, #italian/play/1 is its first error.
(function () {
    const { Openings, Lessons, Board } = window;
    const $ = (id) => document.getElementById(id);
    const deck = $("deck"), slides = $("slides"), names = $("names"), lesson = $("lesson");
    const SIDE = { w: "White", b: "Black" };
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const you = (opening, role) => (role === "play" ? opening.side : opening.side === "w" ? "b" : "w");
    const whole = (text) => text.replace(/…(?=\S)/g, "…\u2060"); // keeps "3…Nf6" on one line
    const make = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const paint = (node, { paint: { page, dark, light } }) => {
        node.style.setProperty("--page", page);
        node.style.setProperty("--dark", dark);
        node.style.setProperty("--light", light);
    };
    const notation = (sans, from = 0) => sans.map((san, i) => Lessons.number(from + i + 1, i === 0) + san).join(" ");

    // ── The deck ────────────────────────────────────────────
    let current = 0;
    const cards = Openings.map((opening, i) => {
        const slide = make("article", "slide"), card = make("div", "wrap card"), moves = opening.moves.split(" ");
        slide.setAttribute("aria-labelledby", `name-${opening.id}`);
        paint(slide, opening);

        const picture = make("a", "picture"), board = Board(opening.side);
        picture.href = `#${opening.id}/play`;
        picture.setAttribute("aria-label", `Learn the ${opening.name}`);
        board.show({ ...Lessons.replay(opening.moves).at(-1), marks: opening.marks.split(" ") });
        picture.append(board.svg);

        const title = make("h2"), link = make("a", "", opening.name);
        title.id = `name-${opening.id}`;
        link.href = picture.href;
        title.append(link);
        const facts = make("p", "facts", `${SIDE[opening.side]} · ${notation(moves)} · ${opening.eco}`);
        const go = make("p", "go");
        for (const [role, label] of [["play", "Play it"], ["against", "Play against it"]]) {
            const a = make("a", role === "play" ? "button main" : "button", label);
            a.href = `#${opening.id}/${role}`;
            go.append(a);
        }
        const sides = make("div", "pros-cons");
        for (const [key, label] of [["pros", "Pros"], ["cons", "Cons"]]) {
            const part = make("section", key), items = make("ul");
            items.append(...opening[key].map((text) => make("li", "", whole(text))));
            part.append(make("h3", "", label), items);
            sides.append(part);
        }
        const history = make("section", "history");
        history.append(make("h3", "", "History"), make("p", "", whole(opening.history)));
        const words = make("div", "words"), head = make("div", "head");
        head.append(title, make("p", "style", opening.style), facts, go);
        words.append(sides, history);
        card.append(picture, head, words);
        slide.append(card);
        slides.append(slide);

        if (!i || Openings[i - 1].side !== opening.side) names.append(make("span", "", SIDE[opening.side]));
        const chip = make("a", "", opening.name);
        chip.href = `#${opening.id}`;
        names.append(chip);
        return { slide, chip };
    });

    function mark(i) {
        current = i;
        paint(document.body, Openings[i]);
        document.querySelector("meta[name=theme-color]").content = Openings[i].paint.page;
        $("deckCount").textContent = `${i + 1} / ${Openings.length}`;
        $("prevOpening").disabled = i === 0;
        $("nextOpening").disabled = i === Openings.length - 1;
        cards.forEach(({ chip }, n) => (n === i ? chip.setAttribute("aria-current", "true") : chip.removeAttribute("aria-current")));
        const { chip } = cards[i];
        names.scrollTo({ left: chip.offsetLeft - (names.clientWidth - chip.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" });
    }

    const slideTo = (i, smooth) => slides.scrollTo({ left: i * slides.clientWidth, behavior: smooth && !calm.matches ? "smooth" : "instant" });
    const turn = (by) => slideTo(Math.max(0, Math.min(Openings.length - 1, current + by)), true);

    slides.addEventListener("scroll", () => {
        if (deck.hidden || !slides.clientWidth) return;
        const i = Math.round(slides.scrollLeft / slides.clientWidth);
        if (i === current) return;
        mark(i);
        history.replaceState(null, "", `#${Openings[i].id}`); // a swipe isn't a step back through history
    }, { passive: true });
    new ResizeObserver(() => { if (!deck.hidden) slideTo(current); }).observe(slides);
    $("prevOpening").addEventListener("click", () => turn(-1));
    $("nextOpening").addEventListener("click", () => turn(1));

    // ── The lesson ──────────────────────────────────────────
    let frames = [], at = 0, board = null, moveButtons = [];

    function step(to) {
        at = Math.max(0, Math.min(frames.length - 1, to));
        const frame = frames[at];
        board.show(frame);
        $("nowMove").textContent = at ? `${Lessons.number(frame.ply, true)}${frame.ply % 2 ? " " : ""}${frame.san}${frame.grade}` : "The idea";
        $("nowText").textContent = whole(frame.text);
        $("now").dataset.grade = at && frame.grade ? (frame.grade.startsWith("?") ? "bad" : "good") : "";
        $("toStart").disabled = $("stepBack").disabled = at === 0;
        $("stepNext").disabled = at === frames.length - 1;
        moveButtons.forEach((button, i) => (i + 1 === at ? button.setAttribute("aria-current", "step") : button.removeAttribute("aria-current")));
        const button = moveButtons[at - 1], list = $("moves");
        list.scrollTop = button ? button.offsetTop - list.clientHeight / 2 : 0;
    }

    function openLesson(opening, role, error) {
        const plan = opening[role], line = error ? plan.errors[error - 1] : plan, side = you(opening, role);
        const { frames: made, lead } = Lessons.open(line);
        frames = made;
        paint(document.body, opening);
        document.title = `${opening.name} — Chess Lab`;
        $("back").href = `#${opening.id}`;
        $("lessonTitle").textContent = opening.name;
        $("sides").replaceChildren(...["play", "against"].map((each) => {
            const a = make("a", "", `${each === "play" ? "Play it" : "Play against it"} as ${SIDE[you(opening, each)]}`);
            a.href = `#${opening.id}/${each}`;
            if (each === role) a.setAttribute("aria-current", "page");
            return a;
        }));

        $("lines").replaceChildren();
        const row = (href, name, now) => {
            const a = make("a", "", name);
            a.href = href;
            if (now) a.setAttribute("aria-current", "true");
            return a;
        };
        $("lines").append(row(`#${opening.id}/${role}`, "Main line", !error), make("h2", "", `${SIDE[side === "w" ? "b" : "w"]}'s common errors`),
            ...plan.errors.map((each, i) => row(`#${opening.id}/${role}/${i + 1}`, each.name, error === i + 1)));
        $("lineName").textContent = error ? line.name : "Main line";

        board = Board(side);
        $("board").replaceChildren(board.svg);
        $("moves").replaceChildren();
        if (lead.length) $("moves").append(make("span", "lead", notation(lead.map((f) => f.san))));
        moveButtons = frames.slice(1).map((frame, i) => {
            const button = make("button", frame.grade.startsWith("?") ? "bad" : frame.grade ? "good" : "", frame.san + frame.grade);
            button.type = "button";
            button.addEventListener("click", () => step(i + 1));
            if (frame.ply % 2 || !i) {
                $("moves").append(make("div", "turn"));
                $("moves").lastChild.append(make("span", "", Lessons.number(frame.ply, true)));
            }
            $("moves").lastChild.append(button);
            return button;
        });
        step(0);
    }

    $("toStart").addEventListener("click", () => step(0));
    $("stepBack").addEventListener("click", () => step(at - 1));
    $("stepNext").addEventListener("click", () => step(at + 1));
    document.addEventListener("keydown", (event) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!by || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.closest?.("input, textarea, .site-nav")) return;
        event.preventDefault();
        if (deck.hidden) step(at + by); else turn(by);
    });

    // ── The address ─────────────────────────────────────────
    function route(event) {
        const [id, role, error] = location.hash.slice(1).split("/");
        const found = Openings.findIndex((o) => o.id === id), opening = Openings[found];
        const wasDeck = !deck.hidden, inLesson = Boolean(opening && ["play", "against"].includes(role));
        deck.hidden = inLesson;
        lesson.hidden = !inLesson;
        if (inLesson) {
            openLesson(opening, role, opening[role].errors[error - 1] ? Number(error) : 0);
            current = found;
            scrollTo({ top: 0, behavior: "instant" });
            if (event && wasDeck) $("lessonTitle").focus({ preventScroll: true });
        } else {
            document.title = "Chess Lab — Palmer Gill";
            const i = Math.max(0, found), near = Boolean(event && wasDeck);
            mark(near ? current : i);
            slideTo(i, near);
        }
    }
    addEventListener("hashchange", route);
    route();
})();
