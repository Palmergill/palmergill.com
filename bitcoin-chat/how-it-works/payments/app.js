(function () {
    const { $, whole, moving, seen, watch, fit, glide } = window.Page;
    const Art = window.TravelArt, Sha = window.Sha256, Keys = window.BitcoinKeys;
    const FONT = '"Plus Jakarta Sans", sans-serif';

    // One key per person, shared by every section that needs one.
    const people = { ana: Keys.randomKey(), miner: Keys.randomKey(), ben: Keys.randomKey() };
    const onNewKey = [];

    // ── The hero's paper plane ──────────────────────────────
    {
        const art = $("heroArt"), path = $("flight"), plane = $("plane"), length = path.getTotalLength();
        const towers = [...art.querySelectorAll(".tower")];
        // Where along the flight each tower lights: the far ones first and last.
        const near = [0.2, 0.93, 0.44, 0.72];
        let t = 0.52, last = 0;
        function place() {
            const at = path.getPointAtLength(t * length), next = path.getPointAtLength(Math.min(1, t + 0.01) * length);
            const turn = Math.atan2(next.y - at.y, next.x - at.x) * 57.3;
            const fade = Math.min(1, t * 12, (1 - t) * 12);
            plane.setAttribute("transform", `translate(${at.x} ${at.y}) rotate(${turn}) scale(${1.25 * Math.max(0.01, fade)})`);
            towers.forEach((el, i) => el.classList.toggle("lit", Math.abs(t - near[i]) < 0.1));
        }
        place();
        watch(art);
        requestAnimationFrame(function fly(now) {
            requestAnimationFrame(fly);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!moving() || !seen.get(art)) return;
            t = (t + dt / 11) % 0.99;
            place();
        });
    }

    // ── Key ─────────────────────────────────────────────────
    {
        let shown = "";
        function show() {
            $("keyArt").innerHTML = Art.key(people.ana);
            $("keyHex").textContent = Sha.toHex(people.ana);
            const next = Keys.address(Keys.publicKey(people.ana));
            $("address").replaceChildren(...[...next].map((c, i) => {
                if (!shown || shown[i] === c) return c;
                const b = document.createElement("b");
                b.textContent = c;
                return b;
            }));
            shown = next;
            onNewKey.forEach((tell) => tell());
        }
        // A tooth is drawn from the first of its two bytes.
        function recut(tooth) {
            const key = people.ana.slice();
            do key[tooth * 2] = Math.floor(Math.random() * 256); while (key[tooth * 2] === people.ana[tooth * 2] || !Keys.isKey(key));
            people.ana = key;
            show();
            if (moving()) $("keyArt").querySelectorAll(".tooth")[tooth].animate([{ transform: "translateY(-26px)" }, { transform: "translateY(5px)", offset: 0.7 }, { transform: "none" }], { duration: 420 });
        }
        $("newKey").addEventListener("click", () => {
            people.ana = Keys.randomKey();
            show();
            if (moving()) $("keyArt").firstChild.animate([{ transform: "translateX(-40px) rotate(-8deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, easing: "ease-out" });
        });
        $("oneTooth").addEventListener("click", () => recut(Math.floor(Math.random() * 16)));
        $("keyArt").addEventListener("click", (e) => {
            const tooth = e.target.closest(".tooth");
            if (tooth) recut(Number(tooth.dataset.tooth));
        });
        show();
    }

    // ── Coins ───────────────────────────────────────────────
    {
        const RATE = 2, DUST = 330; // a change coin smaller than this isn't worth making
        const coins = [{ value: 50000 }, { value: 21000 }, { value: 12000 }, { value: 6000 }];
        const purse = $("purse"), slider = $("amount");
        $("crucible").innerHTML = Art.crucible();
        const width = (value) => `${Math.round(48 + Math.sqrt(value) * 0.2)}px`;
        // Taproot sizes in virtual bytes: 57.5 per coin spent, 43 per coin made.
        const feeFor = (ins, outs) => Math.ceil(10.5 + 57.5 * ins + 43 * outs) * RATE;

        coins.forEach((c) => {
            c.el = document.createElement("button");
            c.el.type = "button";
            c.el.className = "sat";
            c.el.innerHTML = `<span style="--d:${width(c.value)}">${whole(c.value)}</span>`;
            c.el.addEventListener("click", () => { flick(c, !c.used); show(); });
            purse.append(c.el);
        });

        function flick(c, used) {
            if (c.used === used) return;
            c.used = used;
            if (!used || !moving() || !seen.get(purse)) return;
            const disc = c.el.firstChild, a = disc.getBoundingClientRect(), pot = $("crucible").getBoundingClientRect();
            const ghost = c.el.cloneNode(true);
            ghost.className = "sat";
            ghost.setAttribute("aria-hidden", "true");
            ghost.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;z-index:30;pointer-events:none`;
            document.body.append(ghost);
            const dx = pot.left + pot.width / 2 - a.left - a.width / 2, dy = pot.top + pot.height * 0.3 - a.top;
            ghost.animate([{ transform: "none" }, { transform: `translate(${dx * 0.6}px, ${dy - 90}px)`, offset: 0.55 }, { transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 0.4 }], { duration: 560, easing: "ease-in" }).onfinish = () => ghost.remove();
        }

        function reckon(set, pay) {
            const total = set.reduce((s, c) => s + c.value, 0);
            const two = total - pay - feeFor(set.length, 2);
            if (two >= DUST) return { total, change: two, fee: feeFor(set.length, 2), ok: true };
            const need = feeFor(set.length, 1);
            return { total, change: 0, fee: Math.max(need, total - pay), ok: set.length > 0 && total - pay >= need, short: pay + need - total };
        }

        // Tries every handful of coins and takes the one that melts the least.
        function choose() {
            const pay = Number(slider.value);
            let best = null;
            for (let mask = 1; mask < 16; mask += 1) {
                const set = coins.filter((c, i) => mask & (1 << i)), r = reckon(set, pay);
                if (r.ok && (!best || r.total < best.total)) best = { set, total: r.total };
            }
            if (best) coins.forEach((c) => flick(c, best.set.includes(c)));
        }

        function bar(el, parts, full) {
            while (el.children.length > parts.length) el.lastChild.remove();
            while (el.children.length < parts.length) el.append(document.createElement("i"));
            parts.forEach(([value, name, cls], i) => {
                const share = value / full;
                el.children[i].className = cls || "";
                el.children[i].style.width = `${share * 97}%`;
                el.children[i].textContent = share > 0.16 ? name : "";
            });
        }

        let lastCast = "";
        function show() {
            const pay = Number(slider.value), used = coins.filter((c) => c.used), r = reckon(used, pay);
            coins.forEach((c) => {
                c.el.classList.toggle("used", !!c.used);
                c.el.setAttribute("aria-pressed", String(!!c.used));
                c.el.setAttribute("aria-label", `Coin of ${whole(c.value)} sats`);
            });
            $("molten").style.transform = `translateY(${(1 - Math.min(1, r.total / 89000)) * 118 + 8}px)`;
            $("amountOut").textContent = whole(pay);
            $("melted").textContent = whole(r.total);
            $("change").textContent = r.ok ? whole(r.change) : "–";
            $("fee").textContent = r.ok ? whole(r.fee) : "–";

            const made = r.ok ? [[pay, "Ben", "ben"], ...(r.change ? [[r.change, "Ana’s change", ""]] : []), [r.fee, "Miner", "tip"]] : [];
            const key = made.join();
            if (key !== lastCast) {
                $("cast").innerHTML = made.map(([v, who, cls]) => `<div class="sat ${cls}"><span style="--d:${width(v)}">${whole(v)}</span>${who}</div>`).join("");
                if (moving()) [...$("cast").children].forEach((el, i) => el.animate([{ transform: "scale(.3)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, delay: 140 + i * 80, fill: "backwards", easing: "cubic-bezier(.3,1.5,.5,1)" }));
                lastCast = key;
            }
            const full = Math.max(r.total, pay);
            bar($("barIn"), [...used.map((c) => [c.value, whole(c.value)]), ...(r.ok ? [] : [[Math.max(0, full - r.total), "Short", "short"]])], full);
            bar($("barOut"), r.ok ? [[pay, "Ben", "ben"], ...(r.change ? [[r.change, "Change"]] : []), [r.fee, "Fee", "tip"]] : [[pay, "Ben", "ben"]], full);
            $("coinStatus").textContent = !r.ok
                ? `${whole(r.short)} sats short.`
                : r.change ? "" : "The leftovers are too small to be worth a coin, so the miner keeps them.";
        }
        slider.addEventListener("input", show);
        $("autoPick").addEventListener("click", () => { choose(); show(); });
        choose();
        show();
        watch(purse);
    }

    // ── Signature ───────────────────────────────────────────
    {
        const input = $("message");
        let signature, wasGood = null;
        const digest = () => Sha.text(input.value);
        function check() {
            const good = Keys.verify(signature, digest(), Keys.publicKey(people.ana));
            $("seal").innerHTML = Art.seal(signature, good);
            $("seal").setAttribute("aria-label", good ? "Wax seal, whole" : "Wax seal, broken");
            $("verdict").textContent = good ? "Valid: Ana signed exactly this" : "Not valid";
            $("verdict").classList.toggle("no", !good);
            $("sigHex").textContent = Sha.toHex(signature);
            if (wasGood !== good && !good && moving()) $("letter").animate([{ transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "none" }], { duration: 90, iterations: 3 });
            wasGood = good;
            return good;
        }
        function stamp(who) {
            signature = Keys.sign(digest(), people[who]);
            check();
            if (moving() && seen.get($("letter"))) $("seal").animate([{ transform: "translateY(-90px) scale(1.5)", opacity: 0 }, { transform: "scale(.94)", opacity: 1, offset: 0.7 }, { transform: "none" }], { duration: 380, easing: "ease-in" });
        }
        input.addEventListener("input", () => { $("sigStatus").textContent = check() ? "" : "The words changed, so the old signature no longer fits."; });
        $("signIt").addEventListener("click", () => { stamp("ana"); $("sigStatus").textContent = ""; });
        $("forgeIt").addEventListener("click", () => { stamp("miner"); $("sigStatus").textContent = "It’s a real signature, but not from Ana’s key. Every computer rejects it."; });
        $("tamper").addEventListener("click", () => {
            const next = input.value.includes("300,000") ? "900,000" : "300,000";
            input.value = /\d/.test(input.value) ? input.value.replace(/\d[\d,]*/, next) : `${input.value} ${next}`.slice(-60);
            check();
            $("sigStatus").textContent = "The amount changed, so the old signature no longer fits.";
        });
        watch($("letter"));
        stamp("ana");
        onNewKey.push(() => { stamp("ana"); $("sigStatus").textContent = ""; });
    }

    // ── Network ─────────────────────────────────────────────
    {
        const canvas = $("netCanvas");
        let nodes = [], links = [], cols = 0, letters = [], forged = false, clock = 0, last = 0, dirty = true, started = false, active = false;

        // The same towers every visit, so the drawing is a known-good one.
        function lay(w) {
            const want = w < 560 ? 6 : 11, rows = w < 560 ? 8 : 5;
            if (want === cols) return;
            cols = want;
            let seed = 7;
            const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
            nodes = [];
            for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
                nodes.push({ x: (c + 0.5 + (rand() - 0.5) * 0.62) / cols, y: (r + 0.62 + (rand() - 0.5) * 0.5) / rows, on: true, state: "", links: [] });
            }
            const far = (a, b) => Math.hypot((a.x - b.x) * cols, (a.y - b.y) * rows);
            links = [];
            const join = (a, b) => { if (!a.links.includes(b)) { a.links.push(b); b.links.push(a); links.push([a, b]); } };
            nodes.forEach((n) => nodes.filter((m) => m !== n).sort((a, b) => far(n, a) - far(n, b)).slice(0, 3).forEach((m) => join(n, m)));
            for (;;) { // link up any island
                const got = new Set([nodes[0]]);
                got.forEach((n) => n.links.forEach((m) => got.add(m)));
                if (got.size === nodes.length) break;
                let best = null;
                got.forEach((a) => nodes.forEach((b) => { if (!got.has(b) && (!best || far(a, b) < best[2])) best = [a, b, far(a, b)]; }));
                join(best[0], best[1]);
            }
            const mid = Math.floor(rows / 2) * cols;
            nodes[mid].name = "Ana";
            nodes[mid + cols - 1].name = "Ben";
            letters = [];
            active = false;
        }
        const source = () => nodes.find((n) => n.name === "Ana");
        const others = () => nodes.filter((n) => n.on && n !== source());

        function count() {
            const all = others(), have = all.filter((n) => n.state === "have").length, no = all.filter((n) => n.state === "no").length;
            $("have").textContent = have;
            $("online").textContent = all.length;
            $("refused").textContent = no;
            return { have, no, all: all.length };
        }

        function pass(from) {
            from.links.forEach((to) => { if (to.on && !to.state) letters.push({ from, to, t: -Math.random() * 0.5, long: 0.55 + Math.random() * 0.35 }); });
        }
        function arrive(n) {
            if (!n.on || n.state) return;
            if (forged) n.state = "no";
            else { n.state = "have"; pass(n); }
            n.at = clock;
        }
        function settle() {
            const { have, no, all } = count();
            if (letters.length || !active) return;
            active = false;
            const ben = nodes.find((n) => n.name === "Ben").state === "have";
            $("netStatus").textContent = forged
                ? `${no} neighbours checked it and threw it away. Nobody else ever saw it.`
                : have === all ? "Everyone has it, Ben included."
                    : `${have} of the ${all} still running have it${ben ? ", Ben included" : ", but not Ben yet"}. The rest are cut off until a neighbour comes back.`;
        }
        function send(bad) {
            forged = bad;
            started = active = true;
            letters = [];
            nodes.forEach((n) => { n.state = ""; });
            source().state = "source";
            $("netStatus").textContent = "";
            pass(source());
            if (!moving()) while (letters.length) arrive(letters.shift().to);
            settle();
            dirty = true;
        }

        function draw() {
            const { ctx, w, h } = fit(canvas);
            ctx.clearRect(0, 0, w, h);
            const X = (n) => n.x * w, Y = (n) => 24 + n.y * (h - 40), s = Math.min(1, w / cols / 88 + 0.25);
            ctx.fillStyle = "#215441";
            for (let i = 0; i < 4; i += 1) { ctx.beginPath(); ctx.ellipse(w * (0.1 + i * 0.3), h * (0.35 + i * 0.2), w * 0.34, h * 0.13, 0, 0, 7); ctx.fill(); }
            links.forEach(([a, b]) => {
                const live = a.on && b.on, lit = live && a.state && b.state && a.state !== "no" && b.state !== "no";
                ctx.strokeStyle = lit ? "rgba(255,200,69,.75)" : live ? "rgba(239,251,233,.3)" : "rgba(239,251,233,.08)";
                ctx.lineWidth = lit ? 3 : 2;
                ctx.beginPath(); ctx.moveTo(X(a), Y(a) - 24 * s); ctx.lineTo(X(b), Y(b) - 24 * s); ctx.stroke();
            });
            [...nodes].sort((a, b) => a.y - b.y).forEach((n) => {
                const x = X(n), y = Y(n), has = n.state === "have" || n.state === "source", no = n.state === "no";
                ctx.save();
                ctx.translate(x, y);
                ctx.scale(s, s);
                ctx.globalAlpha = n.on ? 1 : 0.32;
                if (has) {
                    const age = Math.min(1, (clock - (n.at || 0)) * 2);
                    ctx.fillStyle = "rgba(255,200,69,.24)";
                    ctx.beginPath(); ctx.arc(0, -29, 20 + (1 - age) * 18, 0, 7); ctx.fill();
                }
                ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(0, 1, 13, 3, 0, 0, 7); ctx.fill();
                const quad = (c, x1, y1, x2, y2) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-x1, y1); ctx.lineTo(-x2, y2); ctx.lineTo(x2, y2); ctx.lineTo(x1, y1); ctx.fill(); };
                quad("#fff3dc", 9, 0, 6, -23);
                quad(no ? "#a82a2a" : n.name ? "#ffc845" : "#e4573d", 8, -8, 7, -15);
                quad(n.on ? (has ? "#ffe08a" : no ? "#ff6b57" : "#8fb4b8") : "#5f7a70", 6, -24, 6, -34);
                quad("#2a1f33", 9, -34, 0.5, -42);
                if (no) {
                    ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.lineCap = "round";
                    ctx.beginPath(); ctx.moveTo(-8, -60); ctx.lineTo(8, -46); ctx.moveTo(8, -60); ctx.lineTo(-8, -46); ctx.stroke();
                }
                ctx.restore();
            });
            nodes.forEach((n) => {
                if (n.name) {
                    const x = X(n), y = Y(n);
                    ctx.font = `800 15px ${FONT}`;
                    ctx.textAlign = "center";
                    const tw = ctx.measureText(n.name).width + 16, tx = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, x));
                    ctx.fillStyle = "#fff3dc"; ctx.beginPath(); ctx.roundRect(tx - tw / 2, y + 5, tw, 24, 7); ctx.fill();
                    ctx.fillStyle = "#2a1520"; ctx.fillText(n.name, tx, y + 22);
                }
            });
            letters.forEach((l) => {
                if (l.t < 0) return;
                const x = X(l.from) + (X(l.to) - X(l.from)) * l.t, y = Y(l.from) + (Y(l.to) - Y(l.from)) * l.t - 24 * s - Math.sin(l.t * Math.PI) * 14;
                ctx.fillStyle = forged ? "#ff8a75" : "#fff"; ctx.fillRect(x - 9, y - 6, 18, 12);
                ctx.strokeStyle = "#2a1520"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 9, y - 6); ctx.lineTo(x, y + 1); ctx.lineTo(x + 9, y - 6); ctx.stroke();
            });
        }

        function tick(now) {
            requestAnimationFrame(tick);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!seen.get(canvas)) return;
            if (moving()) {
                if (!started) send(false);
                clock += dt;
                if (letters.length) {
                    const landed = [];
                    letters.forEach((l) => { l.t += dt / l.long; if (l.t >= 1) landed.push(l); });
                    letters = letters.filter((l) => l.t < 1);
                    landed.forEach((l) => arrive(l.to));
                    // Drop letters to towers that already have it.
                    letters = letters.filter((l) => l.t > 0 || (l.to.on && !l.to.state));
                    settle();
                    dirty = true;
                } else if (nodes.some((n) => clock - (n.at || -9) < 1)) dirty = true;
            }
            if (dirty) { dirty = false; draw(); }
        }

        function flip(n, on) {
            n.on = on;
            if (!on) n.state = "";
            // Coming back, a tower asks its neighbours for what it missed.
            else if (!forged && n.links.some((m) => m.on && (m.state === "have" || m.state === "source"))) { active = true; if (moving()) { const from = n.links.find((m) => m.on && m.state); letters.push({ from, to: n, t: 0, long: 0.6 }); } else { arrive(n); while (letters.length) arrive(letters.shift().to); } }
        }
        function label() { $("outage").textContent = nodes.some((n) => !n.on) ? "Switch all back on" : "Switch off a third"; }

        canvas.addEventListener("click", (e) => {
            const box = canvas.getBoundingClientRect(), w = box.width, h = box.height;
            const x = e.clientX - box.left, y = e.clientY - box.top;
            const [n, d] = nodes.map((m) => [m, Math.hypot(m.x * w - x, 24 + m.y * (h - 40) - 20 - y)]).sort((a, b) => a[1] - b[1])[0];
            if (d > 34 || n.name) return;
            flip(n, !n.on);
            label();
            settle();
            dirty = true;
        });
        $("send").addEventListener("click", () => send(false));
        $("sendBad").addEventListener("click", () => send(true));
        $("outage").addEventListener("click", () => {
            const off = nodes.filter((n) => !n.on);
            if (off.length) off.forEach((n) => flip(n, true));
            else nodes.filter((n) => !n.name).sort(() => Math.random() - 0.5).slice(0, Math.round(nodes.length / 3)).forEach((n) => flip(n, false));
            label();
            if (off.length) settle(); else send(false);
            dirty = true;
        });
        lay(canvas.clientWidth);
        count();
        new ResizeObserver(() => { const was = cols; lay(canvas.clientWidth); if (was !== cols) { started = false; $("netStatus").textContent = ""; count(); label(); } dirty = true; }).observe(canvas);
        document.fonts?.ready.then(() => { dirty = true; });
        watch(canvas);
        requestAnimationFrame(tick);
    }

    // ── Waiting ─────────────────────────────────────────────
    {
        const ROOM = 8, ROWS = 6, SIZE = 212; // Ana's payment: two coins in, two out
        const slider = $("bid"), rows = $("rows");
        rows.innerHTML = Array.from({ length: ROWS }, (x, i) => `<div class="row${i ? "" : " next"}"><span>${i ? `About ${(i + 1) * 10} minutes` : `${Art.loco()}Next block`}</span><div></div></div>`).join("");
        const slots = [...rows.querySelectorAll(".row > div")];
        let queue = [], me = null, waited = 0;

        const make = (rate, mine) => {
            const el = document.createElement("div");
            el.className = `mail${mine ? " me" : ""}`;
            return { rate, mine, el };
        };
        const crowd = (n) => Array.from({ length: n }, () => make(Math.min(30, 1 + Math.floor(-Math.log(1 - Math.random()) * 7)), false));

        function place() {
            // Highest bid first; Ana arrived last, so she loses ties.
            queue.sort((a, b) => b.rate - a.rate || a.mine - b.mine);
            queue.forEach((q, i) => {
                q.el.textContent = q.mine ? "Ana" : q.rate;
                slots[Math.min(ROWS - 1, Math.floor(i / ROOM))].append(q.el);
            });
        }
        function show() {
            $("bidOut").textContent = slider.value;
            $("feeTotal").textContent = whole(SIZE * slider.value);
            if (me) $("ahead").textContent = queue.indexOf(me);
        }
        const arrange = () => glide(queue.map((q) => q.el), place);

        function reset() {
            queue.forEach((q) => q.el.remove());
            waited = 0;
            slider.min = 1;
            slider.value = 6;
            slider.disabled = $("depart").disabled = false;
            me = make(6, true);
            queue = [...crowd(ROOM * ROWS - 8), me];
            place();
            show();
            $("queueStatus").textContent = "";
        }
        slider.addEventListener("input", () => { me.rate = Number(slider.value); arrange(); show(); });
        $("depart").addEventListener("click", () => {
            const gone = queue.slice(0, ROOM);
            waited += 1;
            if (moving()) gone.forEach((q) => {
                const a = q.el.getBoundingClientRect(), ghost = q.el.cloneNode(true);
                ghost.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;z-index:15`;
                document.body.append(ghost);
                ghost.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${-a.right - 40}px)`, opacity: 1 }], { duration: 800, easing: "ease-in" }).onfinish = () => ghost.remove();
            });
            gone.forEach((q) => q.el.remove());
            queue = queue.slice(ROOM);
            const fresh = crowd(Math.min(ROOM * ROWS - queue.length, 5 + Math.floor(Math.random() * 6)));
            queue.push(...fresh);
            arrange();
            if (moving()) {
                fresh.forEach((q) => q.el.animate([{ transform: "translateY(60px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, easing: "ease-out" }));
                rows.querySelector("svg").animate([{ transform: "none" }, { transform: "translateX(-300px)", offset: 0.45 }, { transform: "translateX(-300px)", opacity: 0, offset: 0.46 }, { transform: "translateX(160px)", opacity: 0, offset: 0.47 }, { transform: "none", opacity: 1 }], { duration: 1500, easing: "ease-in-out" });
            }
            if (gone.includes(me)) {
                $("queueStatus").textContent = `On board after ${waited} ${waited === 1 ? "block" : "blocks"}, for ${whole(SIZE * me.rate)} sats.`;
                $("ahead").textContent = "0";
                slider.disabled = $("depart").disabled = true;
                return;
            }
            // Once it has been sent, a bid can go up but not down.
            slider.min = me.rate;
            show();
            $("queueStatus").textContent = "Left behind. Ana can wait, or raise her bid.";
        });
        $("again").addEventListener("click", reset);
        reset();
    }

    // ── Blocks ──────────────────────────────────────────────
    {
        const canvas = $("towerCanvas"), slider = $("power");
        let deep = 1, real = 1, fake = 0, run = 0, tries = 0, wins = 0, drops = [], dirty = true;

        const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i += 1) r = (r * (n - k + i)) / i; return r; };
        // Rosenfeld's formula: the odds of a longer secret chain, for a cheat
        // who had one block ready when the payment was made.
        function odds(n, q) {
            const p = 1 - q;
            let sum = 1;
            for (let m = 0; m <= n; m += 1) sum -= choose(m + n - 1, m) * (p ** n * q ** m - p ** m * q ** n);
            return Math.max(0, Math.min(1, sum));
        }
        function say(x) {
            const pc = x * 100;
            if (pc >= 1) return `${pc.toFixed(pc < 10 ? 1 : 0).replace(".0", "")}%`;
            return `1 in ${whole(Number((1 / x).toPrecision(2)))}`;
        }
        function show() {
            $("powerOut").textContent = `${slider.value}%`;
            $("confirmations").textContent = deep;
            $("odds").textContent = say(odds(deep, slider.value / 100));
            $("addBlock").disabled = deep >= 12;
            dirty = true;
        }
        function clear(newOdds) {
            clearInterval(run);
            run = 0;
            real = deep;
            fake = 0;
            if (newOdds) { tries = wins = 0; $("towerStatus").textContent = ""; }
            $("cheat").disabled = false;
            show();
        }
        const drop = (tower, level) => { if (moving()) drops.push({ tower, level, t: 0 }); dirty = true; };

        function draw() {
            const { ctx, w, h } = fit(canvas);
            ctx.clearRect(0, 0, w, h);
            const ground = h - 44, small = w < 560;
            const high = Math.min(42, (ground - 40) / Math.max(real, fake, 7)), wide = Math.min(small ? 118 : 200, w * 0.3);
            for (let i = 0; i < 26; i += 1) { ctx.fillStyle = "rgba(234,240,255,.35)"; ctx.fillRect((i * 173) % w, (i * 67) % (h * 0.6), 2.5, 2.5); }
            ctx.fillStyle = "#0b1531"; ctx.fillRect(0, ground, w, h - ground);
            const spot = [w * (small ? 0.28 : 0.33), w * (small ? 0.73 : 0.68)];
            // The race is to pass the top of the real tower.
            const line = ground - real * high;
            if (fake) {
                ctx.strokeStyle = "#ffc845"; ctx.lineWidth = 2.5; ctx.setLineDash([8, 8]);
                ctx.beginPath(); ctx.moveTo(spot[0] + wide / 2, line); ctx.lineTo(w, line); ctx.stroke(); ctx.setLineDash([]);
            }
            [[real, 0], [fake, 1]].forEach(([n, side]) => {
                for (let i = 0; i < n; i += 1) {
                    const fall = drops.find((d) => d.tower === side && d.level === i);
                    const y = ground - (i + 1) * high - (fall ? (1 - fall.t * fall.t) * (ground - i * high) : 0);
                    const x = spot[side] - wide / 2, pay = !side && i === 0;
                    ctx.fillStyle = side ? "#c1453d" : pay ? "#ffc845" : i % 2 ? "#3f9aa0" : "#4db0b0";
                    ctx.fillRect(x, y, wide, high - 3);
                    ctx.fillStyle = "rgba(20,10,30,.2)"; ctx.fillRect(x + wide * 0.72, y, wide * 0.28, high - 3);
                    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.fillRect(x, y, wide, 3);
                    if (pay || (side && i === 0)) {
                        const eh = Math.max(8, high * 0.5), ew = eh * 1.5, ex = spot[side] - ew / 2, ey = y + (high - 3 - eh) / 2;
                        if (pay) {
                            ctx.fillStyle = "#fff"; ctx.fillRect(ex, ey, ew, eh);
                            ctx.strokeStyle = "#2a1520"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex + ew / 2, ey + eh * 0.55); ctx.lineTo(ex + ew, ey); ctx.stroke();
                        } else {
                            ctx.strokeStyle = "#ffe1dc"; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.strokeRect(ex, ey, ew, eh); ctx.setLineDash([]);
                        }
                    }
                }
            });
            ctx.font = `700 15px ${FONT}`; ctx.textAlign = "center"; ctx.fillStyle = "#eaf0ff";
            ctx.fillText(small ? "Real chain" : "Real chain, with Ana’s payment", spot[0], ground + 28);
            ctx.fillText(small ? "Cheat’s chain" : "Cheat’s chain, without it", spot[1], ground + 28);
        }
        let last = 0;
        function tick(now) {
            requestAnimationFrame(tick);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!seen.get(canvas)) return;
            if (drops.length) { drops.forEach((d) => { d.t += dt * 3.4; }); drops = drops.filter((d) => d.t < 1); dirty = true; }
            if (dirty) { dirty = drops.length > 0; draw(); }
        }

        $("addBlock").addEventListener("click", () => { deep += 1; clear(true); drop(0, deep - 1); });
        slider.addEventListener("input", () => clear(true));
        $("resetTowers").addEventListener("click", () => { deep = 1; clear(true); });
        $("cheat").addEventListener("click", () => {
            clear(false);
            const share = slider.value / 100;
            // One block ready, plus whatever they found while the real ones came in.
            let secret = 1;
            for (let found = 0; found < deep;) { if (Math.random() < share) secret += 1; else found += 1; }
            const finish = () => {
                clearInterval(run);
                run = 0;
                tries += 1;
                const won = fake > real;
                if (won) wins += 1;
                $("cheat").disabled = false;
                $("towerStatus").textContent = `${won ? "The cheat got ahead, and the payment is undone." : "The cheat fell too far behind and gave up."} ${wins} of ${tries} tries worked.`;
                dirty = true;
            };
            const step = () => {
                if (secret) { secret -= 1; fake += 1; drop(1, fake - 1); if (secret) return false; }
                else if (Math.random() < share) { fake += 1; drop(1, fake - 1); }
                else { real += 1; drop(0, real - 1); }
                return fake > real || real - fake >= 10;
            };
            if (!moving()) { while (!step()); return finish(); }
            $("cheat").disabled = true;
            $("towerStatus").textContent = "";
            run = setInterval(() => { if (step()) finish(); }, 260);
        });
        new ResizeObserver(() => { dirty = true; }).observe(canvas);
        document.fonts?.ready.then(() => { dirty = true; });
        watch(canvas);
        requestAnimationFrame(tick);
        show();
    }

    // ── Arrival ─────────────────────────────────────────────
    {
        const home = $("home");
        home.innerHTML = Art.home();
        const lockedTo = Keys.publicKey(people.ben); // the coin opens for Ben's key alone
        const COLOURS = { ana: ["#ffc845", "#d98a26"], miner: ["#7cc7c3", "#2f7f86"], ben: ["#ff8a5c", "#c14d2c"] };
        const WHOSE = { ana: "Ana’s key doesn’t fit. She gave the coin away and can’t take it back.", miner: "The miner’s key doesn’t fit. Miners record payments, but can’t spend them.", ben: "Ben’s key opens it. He can spend the coin, and its journey starts again." };
        let turn = 0;
        function open(yes) {
            home.classList.toggle("open", yes);
            $("cottage").classList.toggle("dark-house", !yes);
        }
        document.querySelectorAll("[data-key]").forEach((btn) => btn.addEventListener("click", () => {
            const who = btn.dataset.key, mine = (turn += 1);
            const spend = Sha.text("Spend Ben's coin");
            const fits = Keys.verify(Keys.sign(spend, people[who]), spend, lockedTo);
            open(false);
            $("lockStatus").textContent = "";
            const slot = $("tryKey");
            slot.innerHTML = Art.key(people[who], ...COLOURS[who]).replace("<svg ", '<svg x="112" y="432" width="180" height="56" ');
            const done = () => {
                if (mine !== turn) return;
                $("lockStatus").textContent = WHOSE[who];
                open(fits);
                if (fits) slot.innerHTML = "";
            };
            if (!moving()) return done();
            slot.animate([{ transform: "translateX(-300px)" }, { transform: "none" }], { duration: 520, easing: "ease-out" }).onfinish = () => {
                if (mine !== turn) return;
                if (!fits) slot.animate([{ transform: "translateX(-5px)" }, { transform: "translateX(4px)" }, { transform: "none" }], { duration: 90, iterations: 4 });
                setTimeout(done, fits ? 160 : 380);
            };
        }));
    }
})();
