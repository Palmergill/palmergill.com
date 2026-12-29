// SVG charts for the NFL pages. Each takes a container and plain data, draws
// to the container's own width, and redraws when that changes.
(function () {
    "use strict";

    const F = window.NflFormat;
    const NS = "http://www.w3.org/2000/svg";
    // Blue and clay rather than the section's green and clay, which a
    // red-green colour-blind reader cannot tell apart.
    const COLORS = { a: "#2f6fb0", b: "#c2602f" };

    function svg(tag, attrs, ...children) {
        const node = document.createElementNS(NS, tag);
        Object.entries(attrs || {}).forEach(([key, value]) => {
            if (value != null) node.setAttribute(key, value);
        });
        children.flat().forEach((child) => child != null && node.append(child));
        return node;
    }

    const tip = document.getElementById("tooltip");

    function showTip(event, lines) {
        tip.replaceChildren(...lines.filter(Boolean).map((line, i) => {
            const row = document.createElement(i ? "span" : "strong");
            row.textContent = line;
            return row;
        }));
        tip.hidden = false;
        const box = tip.getBoundingClientRect();
        const x = Math.min(event.clientX + 14, window.innerWidth - box.width - 8);
        const above = event.clientY - box.height - 12;
        tip.style.left = `${Math.max(8, x)}px`;
        tip.style.top = `${above < 60 ? event.clientY + 18 : above}px`;
    }
    const hideTip = () => { tip.hidden = true; };
    window.addEventListener("scroll", hideTip, { passive: true });

    function mount(container, draw) {
        let width = 0;
        const paint = () => {
            const next = Math.floor(container.clientWidth);
            if (!next || next === width) return;
            width = next;
            container.replaceChildren(draw(next));
        };
        const observer = new ResizeObserver(() => {
            if (!container.isConnected && width) observer.disconnect();
            else paint();
        });
        observer.observe(container);
        paint();
    }

    function extent(values, pad = 0.08) {
        const low = Math.min(...values), high = Math.max(...values);
        const room = (high - low || 1) * pad;
        return [low - room, high + room];
    }

    const scale = ([d0, d1], [r0, r1]) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

    function hover(node, lines, href) {
        node.addEventListener("pointerenter", (event) => showTip(event, lines()));
        node.addEventListener("pointermove", (event) => showTip(event, lines()));
        node.addEventListener("pointerleave", hideTip);
        if (!href) return node;
        node.addEventListener("click", hideTip);
        const link = svg("a", { href, "aria-label": lines().join(", ") }, node);
        return link;
    }

    // points: { x, y, name, lines, href, logo | color, label }
    function scatter(container, { points, xLabel, yLabel, flipY = false, diagonal = false, means = false, format }) {
        mount(container, (width) => {
            const small = width < 520;
            const height = Math.round(Math.min(small ? width * 1.05 : width * 0.58, 540));
            const m = { top: 14, right: 16, bottom: 44, left: small ? 58 : 62 };
            let dx = extent(points.map((p) => p.x)), dy = extent(points.map((p) => p.y));
            if (diagonal) {
                dx = dy = [Math.min(dx[0], dy[0]), Math.max(dx[1], dy[1])];
            }
            const x = scale(dx, [m.left, width - m.right]);
            const y = scale(flipY ? [dy[1], dy[0]] : dy, [height - m.bottom, m.top]);
            const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": `${yLabel} by ${xLabel}` });

            F.ticks(...dx, small ? 4 : 6).forEach((t) => root.append(
                svg("line", { class: "grid", x1: x(t), x2: x(t), y1: m.top, y2: height - m.bottom }),
                svg("text", { class: "tick", x: x(t), y: height - m.bottom + 16, "text-anchor": "middle" }, format(t))
            ));
            F.ticks(...dy, diagonal ? (small ? 4 : 6) : 5).forEach((t) => root.append(
                svg("line", { class: "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }),
                svg("text", { class: "tick", x: m.left - 7, y: y(t) + 4, "text-anchor": "end" }, format(t))
            ));
            if (means) {
                const mx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
                const my = points.reduce((sum, p) => sum + p.y, 0) / points.length;
                root.append(
                    svg("line", { class: "reference", x1: x(mx), x2: x(mx), y1: m.top, y2: height - m.bottom }),
                    svg("line", { class: "reference", x1: m.left, x2: width - m.right, y1: y(my), y2: y(my) }),
                    svg("text", { class: "tick", x: x(mx) + 5, y: height - m.bottom - 6 }, "NFL average")
                );
            }
            if (diagonal) {
                root.append(svg("line", { class: "reference", x1: x(dx[0]), y1: y(dx[0]), x2: x(dx[1]), y2: y(dx[1]) }));
            }
            root.append(
                svg("text", { class: "axis", x: (m.left + width - m.right) / 2, y: height - 6, "text-anchor": "middle" }, xLabel),
                svg("text", { class: "axis", transform: `translate(12 ${(m.top + height - m.bottom) / 2}) rotate(-90)`, "text-anchor": "middle" }, yLabel)
            );

            const size = small ? 24 : 34;
            const taken = [];
            const labels = [];
            points.forEach((p) => {
                const cx = x(p.x), cy = y(p.y);
                const mark = svg("g", { class: "mark" });
                if (p.logo) {
                    mark.append(
                        svg("circle", { cx, cy, r: size / 2, fill: "transparent" }),
                        svg("image", { href: p.logo, x: cx - size / 2, y: cy - size / 2, width: size, height: size })
                    );
                } else {
                    mark.append(
                        svg("circle", { cx, cy, r: 12, fill: "transparent" }),
                        svg("circle", { class: "dot", cx, cy, r: 5, fill: COLORS.a })
                    );
                }
                root.append(hover(mark, () => [p.name, ...p.lines], p.href));
                taken.push([cx - 6, cy - 6, cx + 6, cy + 6]);
                if (p.label) labels.push([p.label, cx, cy]);
            });
            // Name what fits: skip a label that would land on another mark or
            // label, or run off the plot. The hover and the table have them all.
            labels.forEach(([text, cx, cy]) => {
                const w = text.length * 6.2;
                const spots = [[cx + 9, cy + 4, "start", cx + 9], [cx - 9, cy + 4, "end", cx - 9 - w], [cx, cy - 10, "middle", cx - w / 2]];
                const spot = spots.find(([, base, , left]) => left > m.left && left + w < width - m.right && base - 11 > 0
                    && !taken.some(([l, t, r, b]) => left < r && left + w > l && base - 10 < b && base + 2 > t));
                if (!spot) return;
                taken.push([spot[3], spot[1] - 10, spot[3] + w, spot[1] + 2]);
                root.append(svg("text", { class: "mark-label", x: spot[0], y: spot[1], "text-anchor": spot[2] }, text));
            });
            return root;
        });
    }

    // Columns for one series and, optionally, a dot per column for another.
    function columns(container, { rows, format, barName, dotName }) {
        mount(container, (width) => {
            const height = 230, m = { top: 14, right: 8, bottom: 28, left: 34 };
            const values = rows.flatMap((r) => [r.bar, r.dot]).filter((v) => v != null);
            const top = Math.max(...values, 1) * 1.08, low = Math.min(0, ...values);
            const y = scale([low, top], [height - m.bottom, m.top]);
            const band = (width - m.left - m.right) / rows.length;
            const thick = Math.min(24, band - 3);
            const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `${barName} by week` });
            F.ticks(low, top, 4).forEach((t) => root.append(
                svg("line", { class: "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }),
                svg("text", { class: "tick", x: m.left - 6, y: y(t) + 4, "text-anchor": "end" }, format(t))
            ));
            const every = band < 22 ? 2 : 1;
            rows.forEach((row, i) => {
                const cx = m.left + band * (i + 0.5);
                const group = svg("g", { class: "mark" }, svg("rect", {
                    x: cx - band / 2, y: m.top, width: band, height: height - m.top - m.bottom, fill: "transparent",
                }));
                if (row.bar != null && row.bar !== 0) {
                    const end = y(row.bar), base = y(0), r = Math.min(4, Math.abs(base - end), thick / 2);
                    const s = row.bar > 0 ? 1 : -1;
                    group.append(svg("path", {
                        fill: COLORS.a,
                        d: `M${cx - thick / 2} ${base}V${end + s * r}q0 ${-s * r} ${r} ${-s * r}h${thick - 2 * r}q${r} 0 ${r} ${s * r}V${base}Z`,
                    }));
                }
                if (row.dot != null) group.append(svg("circle", { class: "dot", cx, cy: y(row.dot), r: 4.5, fill: COLORS.b }));
                root.append(hover(group, () => row.lines, row.href));
                if (i % every === 0) root.append(svg("text", { class: "tick", x: cx, y: height - 10, "text-anchor": "middle" }, row.label));
            });
            root.append(svg("line", { class: "baseline", x1: m.left, x2: width - m.right, y1: y(0), y2: y(0) }));
            return root;
        });
    }

    // series: [{ name, color, values }], one value per entry of `rows`.
    function lines(container, { rows, series, format }) {
        mount(container, (width) => {
            const height = 240, m = { top: 14, right: 12, bottom: 28, left: 44 };
            const all = series.flatMap((s) => s.values).filter((v) => v != null);
            const domain = extent([...all, 0]);
            const y = scale(domain, [height - m.bottom, m.top]);
            const x = scale([0, Math.max(1, rows.length - 1)], [m.left + 8, width - m.right - 8]);
            const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `${series.map((s) => s.name).join(" and ")} by week` });
            F.ticks(...domain, 4).forEach((t) => root.append(
                svg("line", { class: t === 0 ? "baseline" : "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }),
                svg("text", { class: "tick", x: m.left - 6, y: y(t) + 4, "text-anchor": "end" }, format(t))
            ));
            series.forEach((s) => {
                const path = s.values.map((v, i) => (v == null ? "" : `${i && s.values[i - 1] != null ? "L" : "M"}${x(i)} ${y(v)}`)).join("");
                root.append(svg("path", { class: "line", d: path, stroke: s.color }));
                s.values.forEach((v, i) => v != null && root.append(svg("circle", { class: "dot", cx: x(i), cy: y(v), r: 4, fill: s.color })));
            });
            const step = rows.length > 1 ? x(1) - x(0) : width;
            rows.forEach((row, i) => {
                if (step > 22 || i % 2 === 0) root.append(svg("text", { class: "tick", x: x(i), y: height - 10, "text-anchor": "middle" }, row.label));
                root.append(hover(svg("rect", {
                    x: x(i) - step / 2, y: m.top, width: step, height: height - m.top - m.bottom, fill: "transparent",
                }), () => row.lines, row.href));
            });
            return root;
        });
    }

    // Home win probability through the game, filled toward whoever leads.
    function winProbability(container, { flow, home, away, plays }) {
        mount(container, (width) => {
            const height = 260, m = { top: 20, right: 12, bottom: 28, left: 44 };
            const end = Math.max(3600, flow[flow.length - 1][0]);
            const x = scale([0, end], [m.left, width - m.right]), y = scale([0, 1], [height - m.bottom, m.top]);
            const root = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": `Win probability, ${away} at ${home}` });
            [0, 0.5, 1].forEach((t) => root.append(
                svg("line", { class: t === 0.5 ? "baseline" : "grid", x1: m.left, x2: width - m.right, y1: y(t), y2: y(t) }),
                svg("text", { class: "tick", x: m.left - 6, y: y(t) + 4, "text-anchor": "end" }, t === 0.5 ? "50%" : t ? home : away)
            ));
            ["Q1", "Q2", "Q3", "Q4"].concat(end > 3600 ? ["OT"] : []).forEach((label, i) => {
                const from = i * 900, to = i === 4 ? end : from + 900;
                if (i) root.append(svg("line", { class: "grid", x1: x(from), x2: x(from), y1: m.top, y2: height - m.bottom }));
                if (x(to) - x(from) > 20) root.append(svg("text", { class: "tick", x: x((from + to) / 2), y: height - 10, "text-anchor": "middle" }, label));
            });
            const path = flow.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(p).toFixed(1)}`).join("");
            const area = `${path}L${x(flow[flow.length - 1][0])} ${y(0.5)}L${x(flow[0][0])} ${y(0.5)}Z`;
            const id = `wp${Math.random().toString(36).slice(2, 8)}`;
            root.append(
                svg("defs", {}, [["t", m.top, y(0.5) - m.top], ["b", y(0.5), y(0) - y(0.5)]].map(([k, top, h]) =>
                    svg("clipPath", { id: id + k }, svg("rect", { x: m.left, y: top, width: width - m.left - m.right, height: h })))),
                svg("path", { d: area, fill: COLORS.a, opacity: 0.14, "clip-path": `url(#${id}t)` }),
                svg("path", { d: area, fill: COLORS.b, opacity: 0.14, "clip-path": `url(#${id}b)` }),
                svg("path", { class: "line line--ink", d: path })
            );
            const at = (t) => {
                let found = flow[0];
                for (const point of flow) { if (point[0] > t) break; found = point; }
                return found;
            };
            const cursor = svg("line", { class: "cursor", y1: m.top, y2: height - m.bottom, visibility: "hidden" });
            const pane = svg("rect", { x: m.left, y: m.top, width: width - m.left - m.right, height: height - m.top - m.bottom, fill: "transparent" });
            const track = (event) => {
                const left = root.getBoundingClientRect().left;
                const t = Math.max(0, Math.min(end, ((event.clientX - left - m.left) / (width - m.left - m.right)) * end));
                const [, p] = at(t);
                cursor.setAttribute("x1", x(t));
                cursor.setAttribute("x2", x(t));
                cursor.setAttribute("visibility", "visible");
                const quarter = Math.min(5, Math.floor(t / 900) + 1);
                const clock = quarter === 5 ? "Overtime" : `Q${quarter} ${Math.floor((900 - (t % 900)) / 60)}:${String(Math.floor((900 - (t % 900)) % 60)).padStart(2, "0")}`;
                showTip(event, [p >= 0.5 ? `${home} ${Math.round(p * 100)}%` : `${away} ${Math.round((1 - p) * 100)}%`, clock]);
            };
            pane.addEventListener("pointermove", track);
            pane.addEventListener("pointerdown", track);
            pane.addEventListener("pointerleave", () => { cursor.setAttribute("visibility", "hidden"); hideTip(); });
            root.append(cursor, pane);
            plays.forEach((play) => play.t != null && root.append(hover(
                svg("g", {}, svg("circle", { cx: x(play.t), cy: y(at(play.t)[1]), r: 11, fill: "transparent" }),
                    svg("circle", { class: "dot dot--ink", cx: x(play.t), cy: y(at(play.t)[1]), r: 4 })),
                () => [`${play.team} ${F.signed(0)(play.wpa * 100)}%`, (play.desc || "").replace(/^\([\d:]+\)\s*/, "")]
            )));
            return root;
        });
    }

    window.NflCharts = { scatter, columns, lines, winProbability, hideTip, COLORS };
})();
