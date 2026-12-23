// The homepage's scroll: from the desk into a window on the monitor, then on through one view per project. No two look alike
// and no two change the same way (CHANGES). The pictures are drawn by /shared/home-scenes.js.
(() => {
    const hero = document.querySelector('.hero'), tour = document.querySelector('.tour'), canvas = document.querySelector('.view'), back = document.querySelector('.back'), pause = document.querySelector('.pause'), dog = document.getElementById('dog');
    const c = canvas.getContext('2d'), S = window.SCENES(c), INK = S.colours;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const PLACES = ['desk', 'castle', 'stadium', 'casino', 'skyline', 'bitcoin', 'gifts', 'end'], LAST = PLACES.length - 1;
    const caps = PLACES.map((n) => document.querySelector(`.place[data-place="${n}"]`)), dots = [...document.querySelectorAll('.dots a')], marks = PLACES.map((n) => document.getElementById(n));
    const V = 1, HOLD = 0.6, FIRST = 0.12, GO = 1.7; // screens of scrolling: resting in a place, leaving the desk, one change
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;
    const mix = (p, q, t) => `rgb(${[1, 3, 5].map((k) => Math.round(lerp(parseInt(p.slice(k, k + 2), 16), parseInt(q.slice(k, k + 2), 16), t)))})`;
    let W = 0, H = 0, tall = false, dpr = 1, room = null, dirty = true, stopped = reduced.matches;

    // ---- the desk is laid out in metres, as in the page's styles
    const measureRoom = () => ({ tall, s: tall ? Math.max(Math.min(W / 1.94, H / 3.68), W / 4.44, H / 4.866) : Math.max(Math.min(W / 4.72, H / 2.82), W / 7, H / 4.866), cx: tall ? 0.52 : 0, doorAt: { x: 0.2067, y: 1.052, w: 0.384, h: 0.251 } });
    // pointing at something on the shelves lifts it
    const lift = {}, held = {}; document.querySelectorAll('.thing').forEach((el) => { const n = el.dataset.t; for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']]) { el.addEventListener(on, () => { held[n] = 1; wake(); }); el.addEventListener(off, () => { held[n] = 0; wake(); }); } });
    // a pat for the dog when she's clicked, and now and then without asking
    const PAT = 5.2; let patAt = 24, hearted = true;
    const petting = () => { const u = clock - patAt; if (u > PAT) { patAt = clock + 40; hearted = false; } return u < 0 || u > PAT ? 0 : ss(0, 0.8, u) * (1 - ss(PAT - 0.8, PAT, u)); };
    const hearts = () => {
        if (reduced.matches) return;
        for (let i = 0; i < 6; i++) {
            const h = document.createElement('b'); h.className = 'heart'; h.textContent = '\u2665'; dog.append(h);
            h.animate([{ transform: 'translate(0, 0) scale(0.3)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: `translate(${(Math.random() - 0.3) * 260}%, ${-170 - Math.random() * 230}%) scale(${0.7 + Math.random() * 0.6}) rotate(${(Math.random() - 0.5) * 50}deg)`, opacity: 0 }],
                { duration: 1500 + Math.random() * 700, delay: i * 110, easing: 'ease-out', fill: 'both' }).onfinish = () => h.remove();
        }
    };

    // ---- one view, with its own things a (0 to 1) of the way in, zoomed z about a point on the screen (parts of it) and turned
    const view = (i, a = 1, z = 1, fx = 0.5, fy = 0.5, turn = 0, more = {}) => {
        const n = PLACES[i];
        c.save(); c.translate(fx * W, fy * H); c.rotate(turn); c.scale(z, z); c.translate(-fx * W, -fy * H);
        if (n === 'end' || n === 'desk') S.desk(W, H, { t: clock, room, lift, pet: petting(), window: (d) => peep(d, 1, 1) }); else S[n](W, H, { t: clock, a, ...more });
        c.restore();
    };
    // the castle, in its window on the monitor, d in metres; it stops growing once it fills the screen
    const peep = (d, z, a) => { const cover = Math.max(d.w * room.s * z / W, d.h * room.s * z / H), k = cover / (1 + cover ** 14) ** (1 / 14) / room.s / z; c.save(); c.beginPath(); c.rect(d.x, -d.y - d.h, d.w, d.h); c.clip(); c.translate(d.x + d.w / 2, -d.y - d.h / 2); c.scale(k, k); c.translate(-W / 2, -H / 2); S.castle(W, H, { t: clock, a }); c.restore(); };
    const fade = (alpha, paint) => { if (alpha <= 0) return; c.save(); c.globalAlpha = Math.min(1, alpha); paint(); c.restore(); };
    const wash = (f, alpha = 1) => fade(alpha, () => { c.fillStyle = f; c.fillRect(0, 0, W, H); });
    // where a point of a view's 1600 by 1000 (or 900 by 1600) falls on the screen
    const spot = ([x, y]) => { const k = tall ? Math.max(W / 900, H / 1600) : Math.max(W / 1600, H / 1000); return [W / 2 + x * k, H / 2 + y * k, k]; };

    // ---- how each view gives way to the next, t running 0 to 1. Each passes through one flat colour, so nothing has to blend
    const CHANGES = {
        desk(t) { // up to the monitor and into the window on it
            const e = lerp(t, ss(0, 1, t), 0.6), d = room.doorAt, x = W / 2 + (d.x + d.w / 2 - room.cx) * room.s, y = H - (d.y + d.h / 2 + 0.866) * room.s, z = Math.exp(Math.log(1.3 * Math.max(W / d.w, H / d.h) / room.s) * e), pan = ss(0, 0.62, e);
            c.save(); c.translate(lerp(x, W / 2, pan), lerp(y, H / 2, pan)); c.scale(z, z); c.translate(-x, -y); S.desk(W, H, { t: clock, room, lift, pet: petting(), window: (q) => peep(q, z, e > 0 ? ss(0.12, 0.98, e) : 1) }); c.restore();
        },
        castle(t) { // down out of the sky into the grass, and look up from it
            const p = ss(0, 0.46, t), [x, y] = spot(S.dive(tall));
            if (t < 0.42) { c.save(); c.translate(lerp(x, W / 2, p), lerp(y, H / 2, p)); c.rotate(0.6 * p * p); const z = Math.exp(2.5 * p ** 3); c.scale(z, z); c.translate(-x, -y); S.castle(W, H, { t: clock, a: 1 }); c.restore(); wash(INK.TURF, ss(0.32, 0.41, t)); } else { wash(INK.TURF); c.save(); c.translate(0, -0.6 * H * (1 - ss(0.38, 0.86, t))); view(2, ss(0.62, 1, t)); c.restore(); wash(INK.TURF, 1 - ss(0.42, 0.5, t)); }
        },
        stadium(t) { // the ball is kicked straight at you
            const [bx, by, bs, turn] = S.ballAt(tall), [x, y, k] = spot([bx, by]), p = ss(0, 0.5, t), m = ss(0, 0.4, t), z = k * bs * Math.exp(Math.log(6 * Math.hypot(W, H) / (100 * k * bs)) * p ** 3);
            if (t < 0.46) { view(2, 1, 1 + 0.08 * p, 0.5, 0.6, 0, { noball: true }); c.save(); c.translate(lerp(x, W / 2, m), lerp(y, H / 2, m) - 0.12 * H * Math.sin(Math.PI * m)); c.rotate(turn + 7 * p); c.scale(z, z); c.translate(0, -24 * p); S.ball(); c.restore(); }
            else { view(3, ss(0.52, 1, t), 1.3 - 0.3 * ss(0.46, 1, t), 0.5, 0.5, -0.2 * (1 - ss(0.46, 1, t))); wash(mix(INK.LEATHER, INK.FELT, ss(0.46, 0.54, t)), 1 - ss(0.49, 0.58, t)); }
        },
        casino(t) { // turned over like a card
            const k = ss(0.06, 0.8, t), front = k < 0.5, deg = (front ? k : k - 1) * 180; if (front) view(3); else view(4, ss(0.5, 1, t));
            canvas.style.transform = k > 0 && k < 1 ? `perspective(${1.6 * Math.max(W, H)}px) scale(${1 - 0.42 * Math.sin(Math.PI * k)}) rotateY(${deg}deg)` : ''; canvas.style.borderRadius = k > 0 && k < 1 ? `${28 * Math.sin(Math.PI * k)}px` : '';
        },
        skyline(t) { // look up, until the city is gone and there is only the dark
            const up = ss(0, 0.62, t) * 1.7 * H; wash(mix(INK.NIGHT, INK.VOID, ss(0.2, 0.6, t)));
            if (up < H * 1.05) { c.save(); c.translate(0, up); const q = c.createLinearGradient(0, -0.6 * H, 0, 0); q.addColorStop(0, `${INK.NIGHT}00`); q.addColorStop(1, INK.NIGHT); c.fillStyle = q; c.fillRect(0, -0.6 * H, W, 0.6 * H + 1); view(4); c.restore(); }
            c.fillStyle = '#fff'; for (let k = 0; k < 60; k++) { const y = up - ((k * 0.754878) % 1) * 1.7 * H; c.globalAlpha = (0.3 + 0.6 * ((k * 0.37) % 1)) * (1 - ss(0.6, 0.8, t)); c.beginPath(); c.arc(((k * 0.618034) % 1) * W, y, 1 + (k % 3) * 0.6, 0, 7); c.fill(); } c.globalAlpha = 1;
            fade(ss(0.5, 0.72, t), () => view(5, ss(0.5, 1, t)));
        },
        bitcoin(t) { // the coin catches the light, and it is morning
            const [x, y] = spot(S.glint(tall)), k = ss(0, 0.5, t);
            if (t < 0.5) { view(5, 1, 1 + 0.12 * k); c.save(); c.translate(x, y); c.rotate(1.3 * k); const r = H * 0.06 + 5.5 * Math.hypot(W, H) * k ** 4; c.scale(r * Math.min(1, k * 9), r * Math.min(1, k * 9)); S.star(mix('#ffffff', INK.CREAM, k)); c.restore(); } else { view(6, ss(0.56, 1, t), 1.1 - 0.1 * ss(0.5, 1, t)); wash(INK.CREAM, 1 - ss(0.5, 0.66, t)); }
        },
        gifts(t) { // torn open down the middle, and there is the desk again
            const k = ss(0.05, 0.92, t); view(LAST, 1, 1.12 - 0.12 * k); if (k >= 1) return;
            for (const side of [-1, 1]) {
                const edge = () => { for (let j = 0; j <= 26; j++) c.lineTo(W / 2 + (((j * 0.618034) % 1) - 0.5) * 0.045 * Math.min(W, 1200), H * (j / 26 * 1.3 - 0.15)); };
                c.save(); c.translate(W / 2 + side * k * 0.78 * W, H); c.rotate(side * 0.42 * k); c.translate(-W / 2, -H);
                if (k > 0) { c.beginPath(); edge(); c.lineJoin = 'round'; c.strokeStyle = 'rgba(20,24,34,.3)'; c.lineWidth = 34 * Math.min(1, k * 8); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 18 * Math.min(1, k * 8); c.stroke(); }
                c.beginPath(); edge(); c.lineTo(W / 2 + side * W, H * 1.15); c.lineTo(W / 2 + side * W, -H * 0.15); c.closePath(); c.clip(); view(6); c.restore();
            }
        },
    };

    // ---- scroll to place
    const startOf = (i) => (i ? FIRST + GO * i + HOLD * (i - 1) : 0), restAt = (i) => (i ? startOf(i) + (i === LAST ? 0.3 : 0.25) : 0), total = startOf(LAST) + 0.3;
    const where = () => {
        const v = clamp(-tour.getBoundingClientRect().top + navH, 0, total * H * V) / (H * V); let i = 0; while (i < LAST && v >= startOf(i + 1)) i++;
        const out = startOf(i) + (i ? HOLD : FIRST); return { i, t: i === LAST ? 0 : clamp((v - out) / GO) };
    };
    let navH = 52, current = -1, wasAway = false, clock = 0, before = 0, raf = 0, lastKey = '';
    const measure = () => {
        const r = hero.getBoundingClientRect(); W = r.width; H = r.height; navH = parseFloat(getComputedStyle(hero).top) || 0; dpr = Math.min(devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(2.4e6 / (W * H)))); // plenty, and light work on big screens
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        tall = W <= H; room = measureRoom(); tour.style.height = `${(total * V + 1) * H}px`; marks.forEach((m, i) => { if (m) m.style.top = `${restAt(i) * V * H - navH}px`; }); dirty = true; wake();
    };
    const frame = (now) => {
        raf = 0; const { i, t } = where(), key = `${i}/${t.toFixed(5)}`, away = i > 0 || t > 0; let lifting = false;
        if (key === lastKey && !dirty && now - before < 30) return wake(); // at rest, half as many frames do
        if (!stopped) clock += Math.min(0.05, (now - before) / 1000); before = now;
        for (const n in held) if (Math.abs(held[n] - (lift[n] || 0)) > 0.01) { lift[n] = lerp(lift[n] || 0, held[n], reduced.matches ? 1 : 0.3); lifting = true; }
        lastKey = key; dirty = false; canvas.style.transform = canvas.style.borderRadius = ''; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
        if (reduced.matches) { view(i); fade(i < LAST ? ss(0.35, 0.65, t) : 0, () => view(i + 1)); }
        else if (!t) view(i); else CHANGES[PLACES[i]](t);
        if (!hearted && clock - patAt > 0.9) { hearted = true; if (!away) hearts(); }
        hero.dataset.petting = petting() > 0.9;
        const near = t > 0.88 ? i + 1 : i; // whose words are showing
        caps.forEach((s, k) => { if (!s) return; const o = k === i ? 1 - ss(0.02, 0.16, t) : k === i + 1 ? ss(0.86, 0.98, t) : 0; s.style.opacity = o; s.classList.toggle('on', o > 0.5); });
        if (away !== wasAway) { wasAway = away; hero.classList.toggle('away', away); }
        back.style.display = i > 0 && i < LAST ? 'block' : 'none';
        if (near !== current || away !== wasAway) { current = near; dots.forEach((d) => { if (d.hash === `#${PLACES[near]}`) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); }); }
        if ((!stopped || lifting) && !document.hidden) wake();
    };
    const wake = () => { if (!raf) { raf = requestAnimationFrame(frame); } };

    // ---- getting about: the next view by scrolling, further by a blink
    const veil = document.querySelector('.veil');
    const go = (i, focus) => {
        const y = tour.getBoundingClientRect().top + scrollY - navH + restAt(i) * V * H, from = where(), jump = () => { scrollTo({ top: Math.max(0, y), behavior: 'instant' }); wake(); };
        if (focus && caps[i]) { const h = caps[i].querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
        if (reduced.matches || (i === 0 && from.i === LAST)) return jump(); // the last picture is the first one
        veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: 'forwards' }).onfinish = () => { jump(); veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 60, fill: 'forwards' }); };
    };
    document.addEventListener('click', (e) => { const a = e.target.closest('.dots a, .again, .cue'); if (!a || e.metaKey || e.ctrlKey) return; e.preventDefault(); if (a.matches('.cue')) return scrollTo({ top: tour.getBoundingClientRect().top + scrollY - navH + restAt(1) * V * H, behavior: reduced.matches ? 'instant' : 'smooth' }); go(PLACES.indexOf(a.hash.slice(1)), e.detail === 0); });
    // tabbing to something in another place goes there
    hero.addEventListener('focusin', (e) => { if (!e.target.matches(':focus-visible')) return; const s = e.target.closest('.place'), i = s ? PLACES.indexOf(s.dataset.place) : e.target.closest('.thing, #dog') ? 0 : -1; if (i < 0) return; const w = where(); if ((w.t > 0.88 ? w.i + 1 : w.i) !== i || (w.t > 0.02 && w.t <= 0.88)) go(i); });

    hero.classList.add('touring');
    addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake);
    const setStopped = (v) => { stopped = v; hero.classList.toggle('paused', v); pause.setAttribute('aria-label', v ? 'Play the animation' : 'Pause the animation'); wake(); };
    pause.addEventListener('click', () => setStopped(!stopped)); setStopped(stopped);
    dog.addEventListener('click', () => { if (petting() > 0.5) hearts(); else { patAt = clock; hearted = false; } setStopped(false); });
    document.fonts.ready.then(() => { dirty = true; wake(); }); reduced.addEventListener('change', () => { dirty = true; wake(); });
    new ResizeObserver(measure).observe(hero); measure();
    if (location.hash) { const i = PLACES.indexOf(location.hash.slice(1)); if (i > 0) scrollTo({ top: restAt(i) * V * H, behavior: 'instant' }); }
})();
