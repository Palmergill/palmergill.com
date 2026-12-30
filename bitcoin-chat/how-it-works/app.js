(function () {
    const $ = (id) => document.getElementById(id);
    const Art = window.MineArt, Sha = window.Sha256;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const whole = (n) => Math.round(n).toLocaleString("en-US");
    let paused = false;
    const moving = () => !paused && !calm.matches;
    const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

    // Whether each element is on screen, so nothing is drawn unseen.
    const seen = new Map();
    const watcher = new IntersectionObserver((entries) => entries.forEach((e) => seen.set(e.target, e.isIntersecting)), { rootMargin: "80px" });
    const watch = (el) => { seen.set(el, false); watcher.observe(el); };

    // Sizes a canvas to its box and returns a 2D context in CSS pixels.
    function fit(canvas) {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
            canvas.width = Math.round(w * ratio);
            canvas.height = Math.round(h * ratio);
        }
        const ctx = canvas.getContext("2d");
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        return { ctx, w, h };
    }

    // ── Scenery ─────────────────────────────────────────────
    $("heroArt").innerHTML = Art.hero();
    const layers = [...document.querySelectorAll(".layer")];
    layers.slice(1).forEach((layer, i) => {
        layer.insertAdjacentHTML("afterbegin", `<svg class="edge" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true"><path d="${Art.EDGES[i]}" fill="currentColor"/></svg>`);
    });

    $("pause").addEventListener("click", () => {
        paused = !paused;
        document.body.classList.toggle("still", paused);
        $("pause").textContent = paused ? "Play animations" : "Pause animations";
        $("pause").setAttribute("aria-pressed", String(paused));
    });

    // The lift: the cage rides to wherever the reader is.
    const lift = $("lift");
    lift.innerHTML = `<i aria-hidden="true"></i>${layers.map((l) => `<a href="#${l.id}">${l.dataset.stop}</a>`).join("")}`;
    const stops = [...lift.querySelectorAll("a")], cage = lift.querySelector("i");
    function ride() {
        const eye = window.innerHeight * 0.45;
        let at = 0;
        layers.forEach((layer, i) => {
            const box = layer.getBoundingClientRect();
            if (box.top <= eye) at = i + Math.min(0.999, (eye - box.top) / box.height);
        });
        cage.style.transform = `translateY(${Math.min(at, layers.length - 1) * 52}px)`;
        lift.classList.toggle("on", layers[0].getBoundingClientRect().top < eye);
        stops.forEach((a, i) => (i === Math.floor(at) ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    }
    let riding = false;
    window.addEventListener("scroll", () => {
        if (riding) return;
        riding = true;
        requestAnimationFrame(() => { riding = false; ride(); });
    }, { passive: true });
    ride();

    // ── Payments ────────────────────────────────────────────
    {
        // [fee in sats, share of the block it fills in %]
        const payments = [[900, 9], [5200, 12], [1400, 6], [700, 14], [6100, 22], [2600, 8], [1100, 18], [3900, 11],
            [400, 5], [2900, 16], [4400, 9], [1700, 13], [800, 7], [2100, 5], [3000, 19], [1900, 10]]
            .map(([fee, size], id) => ({ id, fee, size, rate: fee / size, loaded: false }));
        const pile = $("pile"), bed = $("bed");
        const top = Math.max(...payments.map((p) => p.rate));

        payments.forEach((p) => {
            const el = document.createElement("button");
            el.type = "button";
            el.className = "ore";
            el.style.setProperty("--size", p.size);
            // Brighter gold: more fee for the room it takes.
            el.style.setProperty("--tone", `color-mix(in oklab, #ffc845 ${Math.round((p.rate / top) * 100)}%, #b08a86)`);
            el.textContent = p.fee.toLocaleString("en-US");
            el.addEventListener("click", () => toggle(p));
            p.el = el;
            pile.append(el);
        });

        const used = () => payments.reduce((sum, p) => sum + (p.loaded ? p.size : 0), 0);
        const fees = () => payments.reduce((sum, p) => sum + (p.loaded ? p.fee : 0), 0);

        // The true best load, found by trying every size of block up to full.
        const best = new Array(101).fill(0);
        payments.forEach((p) => { for (let room = 100; room >= p.size; room -= 1) best[room] = Math.max(best[room], best[room - p.size] + p.fee); });

        // Moves chunks between pile and cart, and slides them from old to new.
        function arrange(change) {
            const before = payments.map((p) => p.el.getBoundingClientRect());
            const focused = document.activeElement;
            change();
            payments.forEach((p) => {
                const home = p.loaded ? bed : pile;
                if (p.el.parentNode !== home) home.append(p.el);
                p.el.setAttribute("aria-label", `${p.loaded ? "Take out" : "Load"} payment: fee ${whole(p.fee)} sats, fills ${p.size}%`);
            });
            if (focused && focused.classList.contains("ore")) focused.focus({ preventScroll: true });
            if (moving()) payments.forEach((p, i) => {
                const a = before[i], b = p.el.getBoundingClientRect();
                const dx = a.left - b.left, dy = a.top - b.top;
                if (!dx && !dy) return;
                p.el.animate([
                    { transform: `translate(${dx}px, ${dy}px)` },
                    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 60}px) rotate(12deg)`, offset: 0.5 },
                    { transform: "none" },
                ], { duration: 480, easing: "ease-in-out" });
            });
            const room = used(), sum = fees();
            $("room").textContent = `${room}%`;
            $("roomBar").style.width = `${room}%`;
            $("fees").textContent = whole(sum);
        }

        function toggle(p) {
            if (!p.loaded && used() + p.size > 100) {
                $("loadStatus").textContent = `No room: that payment needs ${p.size}% and ${100 - used()}% is left.`;
                if (moving()) p.el.animate([{ transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "none" }], { duration: 90, iterations: 3 });
                return;
            }
            arrange(() => { p.loaded = !p.loaded; });
            $("loadStatus").textContent = fees() === best[100] ? "That’s the best possible block." : "";
        }

        $("feesBest").textContent = whole(best[100]);
        $("emptyCart").addEventListener("click", () => { arrange(() => payments.forEach((p) => { p.loaded = false; })); $("loadStatus").textContent = ""; });
        $("loadBest").addEventListener("click", () => {
            arrange(() => {
                let room = 100;
                [...payments].sort((a, b) => b.rate - a.rate).forEach((p) => { p.loaded = p.size <= room; if (p.loaded) room -= p.size; });
            });
            $("loadStatus").textContent = `${payments.filter((p) => p.loaded).length} payments loaded, ${payments.filter((p) => !p.loaded).length} left waiting.`;
        });
        arrange(() => [1, 5, 13].forEach((i) => { payments[i].loaded = true; }));
    }

    // ── Fingerprint ─────────────────────────────────────────
    {
        const input = $("hashInput"), art = $("machineArt"), grid = $("crystals");
        art.innerHTML = Art.machine();
        grid.innerHTML = Array.from({ length: 256 }, (x, i) => `<i style="--i:${i}"></i>`).join("");
        const lights = [...grid.children];
        let last = null, turn = 0;

        function run() {
            const bytes = Sha.text(input.value);
            const bits = lights.map((x, i) => (bytes[i >> 3] >> (7 - (i & 7))) & 1);
            let changed = 0;
            lights.forEach((el, i) => {
                el.classList.toggle("on", !!bits[i]);
                el.classList.remove("flip");
                if (last && last[i] !== bits[i]) changed += 1;
            });
            if (last) {
                if (moving()) {
                    void grid.offsetWidth;
                    lights.forEach((el, i) => { if (last[i] !== bits[i]) el.classList.add("flip"); });
                    const slip = document.createElementNS("http://www.w3.org/2000/svg", "path");
                    slip.setAttribute("d", "M86-40h58v44H86zM94-30h40M94-20h40M94-10h26");
                    slip.setAttribute("fill", "#fff");
                    slip.setAttribute("stroke", "#5b3a63");
                    slip.setAttribute("stroke-width", "3");
                    $("slips").append(slip);
                    slip.animate([{ transform: "translateY(-10px)" }, { transform: "translateY(100px)" }], { duration: 420, easing: "ease-in" }).onfinish = () => slip.remove();
                }
                $("flipped").textContent = changed;
                art.style.setProperty("--turn", (turn += 1));
            }
            last = bits;
            $("hashOut").textContent = Sha.toHex(bytes);
        }

        input.addEventListener("input", run);
        $("nudge").addEventListener("click", () => {
            const chars = [...(input.value || "a")];
            const at = Math.floor(Math.random() * chars.length);
            const letters = /\d/.test(chars[at]) ? "0123456789" : "abcdefghijklmnopqrstuvwxyz";
            let next = chars[at];
            while (next === chars[at]) next = letters[Math.floor(Math.random() * letters.length)];
            chars[at] = next;
            input.value = chars.join("");
            run();
        });
        run();
    }

    // ── Digging ─────────────────────────────────────────────
    {
        const canvas = $("digCanvas"), digger = $("digger"), slider = $("zeros");
        digger.innerHTML = `<svg viewBox="0 0 150 130">${Art.miner({ x: 50, y: 126, s: 1.15 })}</svg>`;
        const NEXT = { version: 0x20000000, previous: "0000000000000000000167991526ad78ef13c557151ae4b0c798ddb4daee3958", bits: 0x1d00ffff };
        // Bitcoin's real first block. This nonce is the one that won.
        const FIRST = { version: 1, previous: "0".repeat(64), merkle: "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b", time: 1231006505, bits: 0x1d00ffff };
        const FIRST_NONCE = 2083236893;
        const STEP = 0.25; // width of a heap, in zeros
        const LOG16 = Math.log(16);

        let head, nonce, count, heaps, zeros, span, first, running = false, found = false;
        let stones = [], burst = [], speed = 0, ramp = 0, frame = 0, dirty = true, nugget = null, ticket = 0;

        const short = (hex) => `${hex.slice(0, 6)}…${hex.slice(-6)}`;
        function paintHash(hex) {
            const lead = hex.match(/^0*/)[0];
            $("digHash").innerHTML = `<b>${lead}</b>${hex.slice(lead.length)}`;
            return lead.length;
        }

        function setup(isFirst) {
            first = isFirst;
            zeros = first ? 8 : Number(slider.value);
            span = first ? 12 : 8;
            const block = first ? FIRST : { ...NEXT, merkle: Sha.toHex(Sha.text(`payments ${Math.random()}`)), time: Math.floor(Date.now() / 1000) };
            head = Sha.header(block);
            nonce = first ? FIRST_NONCE - 45 : 0;
            count = 0;
            heaps = new Array(Math.ceil(span / STEP) + 1).fill(0);
            stones = []; burst = []; nugget = null; found = false; ramp = 0;
            $("slabPrev").textContent = first ? "none" : short(block.previous);
            $("slabMerkle").textContent = short(block.merkle);
            $("slabTime").textContent = new Date(block.time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
            $("slabNonce").textContent = whole(nonce);
            $("zerosOut").textContent = zeros;
            $("needed").textContent = whole(16 ** zeros);
            $("guesses").textContent = "0";
            $("digHash").textContent = "0".repeat(zeros) + "?".repeat(64 - zeros);
            $("digStatus").textContent = "";
            dirty = true;
        }

        // One guess. Returns how many zeros' worth of luck it had.
        function guess() {
            const depth = -Math.log(head.guess(nonce)) / LOG16;
            count += 1;
            heaps[Math.min(heaps.length - 1, Math.floor(depth / STEP))] += 1;
            if (depth >= zeros) found = true;
            else nonce += 1;
            return depth;
        }

        function settle(depth) {
            $("slabNonce").textContent = whole(nonce);
            $("guesses").textContent = whole(count);
            const lead = paintHash(head.hex());
            dirty = true;
            if (!found) return;
            stop();
            nugget = { depth: Math.min(depth, span - 0.3), at: performance.now() };
            $("digStatus").textContent = first
                ? `${lead} zeros. This is the real first block of Bitcoin, mined on 3 January 2009. These are the last ${count} guesses.`
                : `Found it: ${lead} zeros after ${whole(count)} ${count === 1 ? "guess" : "guesses"}.`;
            $("dig").textContent = "Dig a new block";
        }

        function toss(depth) {
            if (moving() && stones.length < 90) stones.push({ depth, t: 0, spin: Math.random() * 6 });
        }

        function start() {
            running = true;
            digger.classList.add("busy");
            $("dig").textContent = "Stop";
        }
        function stop() {
            running = false;
            digger.classList.remove("busy");
            $("dig").textContent = count && !found ? "Keep digging" : "Start digging";
        }

        const YEAR = 31557600;
        function showSpeed() {
            $("speed").textContent = speed >= 1e6 ? `${(speed / 1e6).toFixed(1)} million a second` : `${whole(speed)} a second`;
            // 2^32 guesses per unit of difficulty; 126.67 trillion on 30 December 2026.
            const years = (2 ** 32 * 126670117964737) / speed / YEAR;
            $("forever").textContent = `${whole(years / 1e9)} billion years`;
        }
        // Times a short burst of hashing, once the section is near.
        function measure() {
            const test = Sha.header(FIRST), from = performance.now();
            let n = 0;
            while (performance.now() - from < 40) for (let i = 0; i < 500; i += 1) test.guess(n++);
            speed = (n / (performance.now() - from)) * 1000;
            showSpeed();
        }

        function layout(w, h) {
            const left = Math.min(w * 0.2, 170), right = w - 24, floor = h - 40;
            return { left, right, floor, x: (z) => left + (z / span) * (right - left), roof: 24 };
        }

        const TONES = ["#a5606a", "#c07a68", "#8a4a58", "#d99a78"];
        function draw(now) {
            const { ctx, w, h } = fit(canvas);
            const g = layout(w, h);
            ctx.clearRect(0, 0, w, h);
            // Where a winning guess lands
            const goal = g.x(zeros);
            const beam = ctx.createLinearGradient(0, 0, 0, g.floor);
            beam.addColorStop(0, "rgba(255,200,69,.42)");
            beam.addColorStop(1, "rgba(255,200,69,.12)");
            ctx.fillStyle = beam;
            ctx.fillRect(goal, 0, w - goal, g.floor);
            ctx.fillStyle = "#ffc845";
            ctx.fillRect(goal - 2, 0, 4, g.floor);
            ctx.font = `700 ${w < 520 ? 13 : 15}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = goal > w - 120 ? "right" : "left";
            ctx.fillText("Wins", goal + (goal > w - 120 ? -12 : 12), 34);

            ctx.fillStyle = "#220817";
            ctx.fillRect(0, g.floor, w, h - g.floor);
            ctx.fillStyle = "#ffeedd";
            ctx.font = `600 13px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = "center";
            const every = span > 8 && w < 620 ? 2 : 1;
            for (let z = 0; z < span; z += every) ctx.fillText(z === 0 && w >= 620 ? "0 zeros" : String(z), g.x(z) + (z === 0 ? 6 : 0), g.floor + 25);

            // Heap heights are logarithmic: each extra zero is 16 times rarer,
            // so on a plain scale only the first heap would be visible.
            const wide = g.x(STEP) - g.x(0), r = wide / 2;
            const most = Math.log(1 + Math.max(3000, ...heaps));
            const tall = (g.floor - g.roof) * 0.72;
            const heapTop = (i) => (Math.log(1 + heaps[i]) / most) * tall;
            heaps.forEach((n, i) => {
                if (!n) return;
                const high = Math.max(heapTop(i), wide * 0.8), x = g.x(i * STEP) + r;
                const wins = i * STEP >= zeros;
                const rows = Math.ceil(high / wide);
                for (let k = 0; k < rows; k += 1) {
                    ctx.fillStyle = wins ? "#ffc845" : TONES[(i * 7 + k * 5) % 4];
                    const y = g.floor - Math.min(high, (k + 1) * wide) + r;
                    ctx.beginPath();
                    ctx.moveTo(x - r, y + r * 0.5); ctx.lineTo(x - r * 0.5, y - r * 0.9); ctx.lineTo(x + r * 0.6, y - r);
                    ctx.lineTo(x + r, y + r * 0.2); ctx.lineTo(x + r * 0.6, y + r); ctx.lineTo(x - r * 0.7, y + r);
                    ctx.fill();
                }
            });

            // Guesses in the air
            const from = { x: g.left * 0.72, y: g.floor - Math.min(120, g.left * 0.62) };
            stones = stones.filter((s) => (s.t += 0.045) < 1);
            stones.forEach((s) => {
                const i = Math.min(heaps.length - 1, Math.floor(s.depth / STEP));
                const toX = g.x(i * STEP) + r, toY = g.floor - heapTop(i);
                const x = from.x + (toX - from.x) * s.t;
                const y = from.y + (toY - from.y) * s.t - Math.sin(s.t * Math.PI) * h * 0.38;
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(s.spin + s.t * 5);
                ctx.fillStyle = s.depth >= zeros ? "#ffc845" : "#e8b092";
                ctx.fillRect(-4.5, -4.5, 9, 9);
                ctx.restore();
            });

            if (nugget) {
                const age = moving() ? Math.min(1, (now - nugget.at) / 650) : 1;
                const x = g.x(nugget.depth), rest = g.floor - Math.max(34, heapTop(Math.floor(nugget.depth / STEP)) + 26);
                const y = rest - (1 - age) * (1 - age) * h * 0.6;
                const size = 22;
                if (age === 1 && !nugget.done) {
                    nugget.done = true;
                    if (moving()) for (let i = 0; i < 34; i += 1) burst.push({ x, y, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 8 - 1, life: 1 });
                }
                ctx.fillStyle = "rgba(255,200,69,.28)";
                ctx.beginPath(); ctx.arc(x, y, size * 1.7, 0, 7); ctx.fill();
                ctx.fillStyle = "#ffc845";
                ctx.beginPath();
                [[-1, .3], [-.6, -.7], [.2, -1], [.95, -.4], [.8, .6], [-.1, 1]].forEach(([a, b]) => ctx.lineTo(x + a * size, y + b * size));
                ctx.fill();
                ctx.fillStyle = "#ffe9a3";
                ctx.beginPath(); ctx.moveTo(x - size * .6, y - size * .7); ctx.lineTo(x + size * .2, y - size); ctx.lineTo(x - size * .1, y - size * .1); ctx.fill();
                ctx.fillStyle = "#d98a26";
                ctx.beginPath(); ctx.moveTo(x + size * .95, y - size * .4); ctx.lineTo(x + size * .8, y + size * .6); ctx.lineTo(x - size * .1, y + size); ctx.lineTo(x + size * .2, y + size * .1); ctx.fill();
            }
            burst = burst.filter((b) => (b.life -= 0.02) > 0);
            burst.forEach((b) => {
                b.x += b.vx; b.y += b.vy; b.vy += 0.32;
                ctx.globalAlpha = b.life;
                ctx.fillStyle = "#ffe9a3";
                ctx.fillRect(b.x - 3, b.y - 3, 6, 6);
            });
            ctx.globalAlpha = 1;
            dirty = stones.length > 0 || burst.length > 0 || !!(nugget && !nugget.done);
        }

        function tick(now) {
            requestAnimationFrame(tick);
            if (!seen.get(canvas)) return;
            if (!speed) measure();
            frame += 1;
            if (running) {
                let depth;
                if (first) {
                    if (frame % 3 === 0) { depth = guess(); toss(depth); }
                } else {
                    // Starts one at a time, then speeds up to all a frame can hold.
                    ramp += 1;
                    const batch = Math.max(1, Math.floor((ramp / 22) ** 4));
                    const stopAt = performance.now() + 9;
                    let done = 0;
                    const show = Math.max(1, Math.floor(batch / 3));
                    while (done < batch && !found) {
                        depth = guess();
                        if (done % show === 0 || depth > zeros - 1.2) toss(depth);
                        done += 1;
                        if ((done & 127) === 0 && performance.now() > stopAt) break;
                    }
                }
                if (depth !== undefined) settle(depth);
            }
            if (dirty) draw(now);
        }

        $("dig").addEventListener("click", () => {
            if (running) return stop();
            if (found || first) setup(false);
            start();
        });
        $("digOne").addEventListener("click", () => {
            if (running) stop();
            if (found || first) setup(false);
            const depth = guess();
            toss(depth);
            settle(depth);
            if (!found) $("dig").textContent = "Keep digging";
            digger.classList.remove("once");
            void digger.offsetWidth;
            digger.classList.add("once");
            clearTimeout(ticket);
            ticket = setTimeout(() => digger.classList.remove("once"), 500);
        });
        slider.addEventListener("input", () => { stop(); setup(false); stop(); });
        $("genesis").addEventListener("click", () => { stop(); setup(true); start(); });
        setup(false);
        // Open mid-dig, with a few guesses already on the ground.
        for (let i = 0; i < 240 && !found; i += 1) guess();
        if (found) setup(false);
        else { settle(0); stop(); }
        new ResizeObserver(() => { dirty = true; }).observe(canvas);
        document.fonts?.ready.then(() => { dirty = true; });
        watch(canvas);
        requestAnimationFrame(tick);
    }

    // ── Race ────────────────────────────────────────────────
    {
        const miners = [
            { name: "Ana", who: "ana", rigs: 24 }, { name: "Ben", who: "ben", rigs: 16 },
            { name: "Cleo", who: "cleo", rigs: 8 }, { name: "You", who: "you", rigs: 2 },
        ].map((m) => ({ ...m, wins: 0 }));
        const MOST = 40;
        $("racers").innerHTML = miners.map((m, i) => {
            let rigs = "";
            for (let k = 0; k < MOST; k += 1) rigs += `<rect class="rig" style="--i:${k * 7 % 11}" x="${104 + (k % 5) * 18}" y="${128 - Math.floor(k / 5) * 14}" width="15" height="11" rx="2"/>`;
            return `<div class="racer"><svg viewBox="0 0 200 150" aria-hidden="true">${rigs}<path d="M0 142h200v4H0z" fill="#1a0b22"/>${Art.miner({ x: 42, y: 142, s: 0.9, who: m.who, swing: `swing${i % 2 ? " late" : ""}` })}<g class="prize"></g></svg>
                <h3>${m.name} <span><b class="wins">0</b> <small>won</small></span></h3>
                <div class="tally"><i></i><u></u></div><p></p>
                <label class="slide" for="rigs${i}"><span>Computers <b></b></span><input id="rigs${i}" type="range" min="1" max="${MOST}" value="${m.rigs}"></label></div>`;
        }).join("");
        const cards = [...$("racers").children];
        let run = 0;

        function show() {
            const all = miners.reduce((s, m) => s + m.rigs, 0), total = miners.reduce((s, m) => s + m.wins, 0);
            miners.forEach((m, i) => {
                const card = cards[i], share = (m.rigs / all) * 100, won = total ? (m.wins / total) * 100 : 0;
                card.querySelector(".wins").textContent = m.wins;
                card.querySelector(".tally i").style.width = `${won}%`;
                card.querySelector(".tally u").style.left = `${share}%`;
                card.querySelector("p").textContent = `${won.toFixed(0)}% of blocks, ${share.toFixed(0)}% of computers`;
                card.querySelector("label b").textContent = m.rigs;
                card.querySelectorAll(".rig").forEach((r, k) => r.classList.toggle("on", k < m.rigs));
            });
            $("raceTotal").textContent = total;
        }

        // Every computer has the same chance, whatever happened before.
        function mine() {
            let ticket = Math.random() * miners.reduce((s, m) => s + m.rigs, 0);
            const i = miners.findIndex((m) => (ticket -= m.rigs) < 0);
            miners[i].wins += 1;
            cards.forEach((c, k) => c.classList.toggle("won", k === i));
            if (moving()) {
                const prize = cards[i].querySelector(".prize");
                prize.innerHTML = Art.coin(58, 40, 18);
                prize.animate([{ transform: "translateY(70px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1, offset: 0.35 }, { transform: "translateY(-34px)", opacity: 0 }], { duration: 900, easing: "ease-out", fill: "forwards" });
            }
            return miners[i];
        }

        function halt() { clearInterval(run); run = 0; $("raceMany").disabled = $("raceOne").disabled = false; }
        function reset() { halt(); miners.forEach((m) => { m.wins = 0; }); cards.forEach((c) => c.classList.remove("won")); $("raceStatus").textContent = ""; show(); }

        miners.forEach((m, i) => $(`rigs${i}`).addEventListener("input", (e) => { m.rigs = Number(e.target.value); reset(); }));
        $("raceOne").addEventListener("click", () => { const w = mine(); show(); $("raceStatus").textContent = `${w.name} won that block.`; });
        $("raceMany").addEventListener("click", () => {
            let left = 100;
            $("raceStatus").textContent = "";
            const finish = () => { halt(); $("raceStatus").textContent = `100 blocks later, you have won ${miners[3].wins} in all.`; };
            if (!moving()) { while (left--) mine(); show(); return finish(); }
            $("raceMany").disabled = $("raceOne").disabled = true;
            run = setInterval(() => { mine(); show(); if (!--left) finish(); }, 35);
        });
        $("raceReset").addEventListener("click", reset);
        show();
    }

    // ── Difficulty ──────────────────────────────────────────
    {
        const canvas = $("caveCanvas");
        let power = 1, difficulty = 1, periods = [], slide = 0, drip = 0, clock = 0, last = 0, dirty = true;

        // One stretch of 2,016 blocks at today's difficulty, then the retarget.
        function next() {
            const luck = 1 + (Math.random() - 0.5) * 0.07;
            const minutes = (10 * difficulty / power) * luck;
            periods.push({ minutes, difficulty });
            if (periods.length > 14) periods.shift();
            // The rule caps each change at four times, up or down.
            difficulty *= Math.min(4, Math.max(0.25, 10 / minutes));
            slide = 1;
            clock = 0;
            dirty = true;
            const tidy = (n) => (n >= 9.95 ? n.toFixed(0) : n >= 0.995 ? n.toFixed(1).replace(".0", "") : n.toFixed(2));
            $("power").textContent = tidy(power);
            $("diff").textContent = tidy(periods.at(-1).difficulty);
            $("took").textContent = (minutes * 1.4).toFixed(1);
            $("double").disabled = power >= 8;
            $("halve").disabled = power <= 1 / 8;
        }

        function spike(ctx, x, base, tip, half, light, dark) {
            const mid = base + (tip - base) * 0.55;
            ctx.fillStyle = light;
            ctx.beginPath(); ctx.moveTo(x - half, base); ctx.quadraticCurveTo(x - half * 0.35, mid, x, tip); ctx.quadraticCurveTo(x + half * 0.35, mid, x + half, base); ctx.fill();
            ctx.fillStyle = dark;
            ctx.beginPath(); ctx.moveTo(x + half * 0.15, base); ctx.quadraticCurveTo(x + half * 0.12, mid, x, tip); ctx.quadraticCurveTo(x + half * 0.35, mid, x + half, base); ctx.fill();
        }

        function draw() {
            const { ctx, w, h } = fit(canvas);
            ctx.clearRect(0, 0, w, h);
            const small = w < 560, shown = small ? 4 : 8;
            // Room at the left for the labels
            const left = small ? 112 : 150, colW = (w - left - 16) / shown;
            const floor = h - 34, roof = 20;
            const unit = h * 0.024; // px per minute
            const cap = h * 0.5;
            const up = (m) => Math.min(m * unit, cap);
            const down = (d) => h * 0.2 + Math.log2(d) * h * 0.058;

            ctx.fillStyle = "#082c35"; ctx.fillRect(0, 0, w, roof);
            ctx.fillStyle = "#1f7f86"; ctx.fillRect(0, floor, w, h - floor);
            ctx.fillStyle = "#2c9a9b"; ctx.fillRect(0, floor, w, 5);

            const font = (size, weight = 700) => { ctx.font = `${weight} ${size}px "Plus Jakarta Sans", sans-serif`; };
            const list = periods.slice(-(shown + 1));
            ctx.textAlign = "center";
            const lineY = floor - up(10);
            const newest = list.length - 1;
            list.forEach((p, i) => {
                const slot = shown - list.length + i + slide;
                const x = left + colW * (slot + 0.5);
                const grow = i === newest ? 1 - slide : 1;
                const half = colW * 0.36;
                ctx.globalAlpha = i === newest ? grow : slot < 0 ? Math.max(0, 1 + slot * 2) : 1;
                spike(ctx, x, roof, roof + down(p.difficulty) * grow, half, "#5a7f9c", "#3f5f7c");
                const tone = p.minutes < 8 ? ["#ff8a5c", "#d3603c"] : p.minutes > 12.5 ? ["#b9a4e6", "#8f78c4"] : ["#8fe0cf", "#58b7a8"];
                const y = floor - up(p.minutes) * grow;
                spike(ctx, x, floor, y, half, tone[0], tone[1]);
                ctx.fillStyle = "#e9fbf6";
                font(small ? 14 : 17, 800);
                ctx.fillText(p.minutes.toFixed(p.minutes < 9.95 ? 1 : 0), x, y - 10);
                if (i === newest) p.x = x;
            });
            ctx.globalAlpha = 1;

            ctx.strokeStyle = "#ffc845"; ctx.lineWidth = 2.5; ctx.setLineDash([9, 8]);
            ctx.beginPath(); ctx.moveTo(0, lineY); ctx.lineTo(w, lineY); ctx.stroke(); ctx.setLineDash([]);

            const tag = (text, y, bg, ink) => { font(14); const tw = ctx.measureText(text).width; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(12, y - 14, tw + 20, 28, 8); ctx.fill(); ctx.fillStyle = ink; ctx.textAlign = "left"; ctx.fillText(text, 22, y + 5); ctx.textAlign = "center"; };
            tag("Difficulty", roof + 22, "#3f5f7c", "#fff");
            tag("10 minutes", lineY, "#ffc845", "#2a1520");
            font(14, 700); ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.fillText("Minutes per block", 22, floor + 23); ctx.textAlign = "center";

            // A drop falls for each block, so the drip runs at the blocks' pace.
            const now = periods.at(-1);
            if (now && now.x && moving()) {
                const from = roof + down(now.difficulty), to = floor - up(now.minutes) - 26;
                const y = from + (to - from) * Math.min(1, drip) ** 2;
                if (to > from) {
                    ctx.fillStyle = "#c9f4ff";
                    ctx.beginPath(); ctx.arc(now.x, y, 5, 0, 7); ctx.moveTo(now.x - 4.4, y - 2); ctx.lineTo(now.x, y - 12); ctx.lineTo(now.x + 4.4, y - 2); ctx.fill();
                }
            }
        }

        function tick(now) {
            requestAnimationFrame(tick);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!seen.get(canvas)) return;
            if (slide > 0) { slide = moving() ? Math.max(0, slide - dt * 2) : 0; dirty = true; }
            if (moving()) {
                const pace = Math.max(0.16, Math.min(3, periods.at(-1).minutes / 10)) * 0.9;
                drip = (drip + dt / pace) % 1.15;
                clock += dt;
                if (clock > 3.2) next();
                dirty = true;
            }
            if (dirty) { dirty = false; draw(); }
        }

        $("double").addEventListener("click", () => { power *= 2; next(); });
        $("halve").addEventListener("click", () => { power /= 2; next(); });
        $("nextPeriod").addEventListener("click", next);
        for (let i = 0; i < 10; i += 1) next();
        // Open on a visible upset: one period of doubled computers and the fix.
        power = 2; next(); next();
        new ResizeObserver(() => { dirty = true; }).observe(canvas);
        document.fonts?.ready.then(() => { dirty = true; });
        watch(canvas);
        requestAnimationFrame(tick);
    }

    // ── Chain ───────────────────────────────────────────────
    {
        const START = ["Ana pays Ben 5", "Ben pays Cleo 2", "Cleo pays Ana 1", "Dev pays Ben 4", "Ana pays Dev 3"];
        const WORK = "000";
        const train = $("train");
        const hashOf = (b, i) => Sha.toHex(Sha.text(`${i + 1}|${b.prev}|${b.data}|${b.nonce}`));
        let blocks, extra = 0, busy = false, round = 0;

        function solve(b, i) {
            b.nonce = 0;
            while (!(b.hash = hashOf(b, i)).startsWith(WORK)) b.nonce += 1;
        }
        blocks = [];
        START.forEach((data, i) => {
            const b = { data, prev: i ? blocks[i - 1].hash : "0".repeat(64) };
            solve(b, i);
            blocks.push(b);
        });
        const original = blocks.map((b) => ({ ...b }));

        train.innerHTML = blocks.map((b, i) => `<div class="wagon"><div class="wagon-box"><h3>Block ${i + 1}</h3>
            <label for="pay${i}">Payment</label><input id="pay${i}" type="text" maxlength="40" autocomplete="off" spellcheck="false" value="${esc(b.data)}">
            <dl><div><dt>Previous fingerprint</dt><dd class="prev"></dd></div><div><dt>Nonce</dt><dd class="nonce"></dd></div><div><dt>Fingerprint</dt><dd class="own"></dd></div></dl>
            <button class="btn" type="button">Dig again</button></div>${i < 4 ? '<span class="link"></span>' : ""}</div>`).join("");
        const wagons = [...train.children];

        const goodUpTo = () => {
            const bad = blocks.findIndex((b, i) => !b.hash.startsWith(WORK) || (i && b.prev !== blocks[i - 1].hash));
            return bad < 0 ? blocks.length : bad;
        };

        function cars(el, n) {
            while (el.children.length > n) el.lastChild.remove();
            while (el.children.length < n) el.append(document.createElement("i"));
        }

        function show() {
            const good = goodUpTo();
            wagons.forEach((el, i) => {
                const b = blocks[i];
                el.classList.toggle("bad", i >= good);
                el.classList.toggle("snap", i + 1 >= good && good < blocks.length && i + 1 < blocks.length);
                el.querySelector(".prev").textContent = i ? `${b.prev.slice(0, 10)}…` : "none";
                el.querySelector(".nonce").textContent = whole(b.nonce);
                el.querySelector(".own").textContent = `${b.hash.slice(0, 10)}…`;
                const btn = el.querySelector(".btn");
                btn.style.visibility = i >= good ? "visible" : "hidden";
                btn.disabled = busy || i !== good;
            });
            cars($("honest"), blocks.length + extra);
            cars($("yours"), good);
            const changed = blocks.some((b, i) => b.data !== original[i].data);
            const broken = blocks.length - good;
            $("chainStatus").textContent = broken
                ? `${broken} broken ${broken === 1 ? "block" : "blocks"}. ${extra ? `Everyone else has added ${extra} since you started.` : ""}`
                : changed || extra
                    ? `Your chain holds together again, but it is ${extra} ${extra === 1 ? "block" : "blocks"} shorter, so the network ignores it. You matched everyone else’s speed here, and still never caught up.`
                    : "All five blocks match.";
        }

        // An edit keeps the old nonce, so the fingerprint stops being a winner.
        function edit(i, value) {
            round += 1;
            busy = false;
            wagons.forEach((w) => w.classList.remove("mining"));
            blocks[i].data = value;
            blocks[i].hash = hashOf(blocks[i], i);
            if (blocks.every((b, k) => b.data === original[k].data && b.hash === original[k].hash)) extra = 0;
            show();
        }

        function redo(i) {
            const b = blocks[i], el = wagons[i], mine = (round += 1);
            b.prev = i ? blocks[i - 1].hash : b.prev;
            solve(b, i);
            const finish = () => {
                if (mine !== round) return;
                busy = false;
                extra += 1; // the network finds a block in the time you do
                el.classList.remove("mining");
                show();
                const next = wagons[goodUpTo()];
                if (next) next.querySelector(".btn").focus();
            };
            if (!moving()) return finish();
            busy = true;
            wagons.forEach((w) => { w.querySelector(".btn").disabled = true; });
            el.classList.add("mining");
            const from = performance.now();
            (function spin(now) {
                if (mine !== round) return;
                const t = Math.min(1, (now - from) / 1100);
                const n = Math.floor(b.nonce * t);
                el.querySelector(".nonce").textContent = whole(n);
                el.querySelector(".own").textContent = `${hashOf({ ...b, nonce: n }, i).slice(0, 10)}…`;
                if (t < 1) requestAnimationFrame(spin);
                else finish();
            })(from);
        }

        wagons.forEach((el, i) => {
            el.querySelector("input").addEventListener("input", (e) => edit(i, e.target.value));
            el.querySelector(".btn").addEventListener("click", () => redo(i));
        });
        $("tamper").addEventListener("click", () => {
            $("pay1").value = "Ben pays me 200";
            edit(1, "Ben pays me 200");
        });
        $("undo").addEventListener("click", () => {
            round += 1;
            busy = false;
            extra = 0;
            blocks = original.map((b) => ({ ...b }));
            wagons.forEach((el, i) => { el.classList.remove("mining"); $(`pay${i}`).value = blocks[i].data; });
            show();
        });
        show();
    }

    // ── Reward ──────────────────────────────────────────────
    {
        const ERA = 210000, EACH = 100000;
        // Start of each reward era so far, as years; later ones are about four years apart.
        const eras = [2009.01, 2012.91, 2016.52, 2020.36, 2024.30];
        while (eras.length < 40) eras.push(eras.at(-1) + 3.99);
        const slider = $("year");

        // 210 coins in staggered rows, as large as the round vault allows.
        let spots = [], gap = 32;
        while (spots.length < 210) {
            gap -= 0.25;
            spots = [];
            for (let row = 0, y = 498; y > 74; row += 1, y -= gap * 0.88) {
                for (let x = 280 - gap * 10 + (row % 2) * gap / 2; x < 500; x += gap) {
                    if (Math.hypot(x - 280, y - 286) < 224 - gap / 2) spots.push([x, y]);
                }
            }
        }
        const coins = spots.slice(0, 210).map(([x, y]) => `<g class="stash">${Art.coin(x.toFixed(1), y.toFixed(1), gap * 0.54)}</g>`).join("");
        const bolts = Array.from({ length: 12 }, (x, i) => { const a = (i / 12) * Math.PI * 2; return `<circle cx="${280 + Math.cos(a) * 252}" cy="${280 + Math.sin(a) * 252}" r="10" fill="#e9d9b5"/>`; }).join("");
        $("vaultArt").innerHTML = `<svg viewBox="0 0 560 560" role="img" aria-label="A vault filling with coins"><circle cx="280" cy="280" r="276" fill="#2a1520"/><circle cx="280" cy="280" r="270" fill="#8fa3a8"/><path d="M280 10a270 270 0 0 1 0 540z" fill="#1c0b1e" opacity=".16"/>${bolts}<circle cx="280" cy="280" r="234" fill="#2a1520"/><circle cx="280" cy="286" r="226" fill="#5b3018"/>${coins}</svg>`;
        const stash = [...$("vaultArt").querySelectorAll(".stash")];

        function show() {
            const year = Number(slider.value);
            let era = 0;
            while (era < eras.length - 1 && year >= eras[era + 1]) era += 1;
            const pay = (n) => (n > 32 ? 0 : Math.floor(5e9 / 2 ** n) / 1e8);
            let made = 0;
            for (let i = 0; i < era; i += 1) made += ERA * pay(i);
            made += ERA * pay(era) * Math.max(0, Math.min(1, (year - eras[era]) / (eras[era + 1] - eras[era])));
            const reward = pay(era);
            $("yearOut").textContent = Math.floor(year);
            $("rewardOut").textContent = reward ? reward.toFixed(8).replace(/\.?0+$/, "") : "0";
            $("made").textContent = (made / 1e6).toFixed(1);
            $("madeShare").textContent = `${((made / 21e6) * 100).toFixed(1)}%`;
            const fill = Math.round(made / EACH);
            stash.forEach((c, i) => c.classList.toggle("off", i >= fill));
        }
        const now = new Date();
        slider.value = now.getFullYear() + Math.min(0.9, Math.floor((now.getMonth() / 12) * 10) / 10);
        slider.addEventListener("input", show);
        show();
    }
})();
