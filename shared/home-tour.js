// The homepage's scroll: from the desk into a window on the monitor, then on through one place per project, each entered by
// a door in the last. The pictures and where their doors are come from scripts/desk-art/tour (assets/tour/scenes.js).
(() => {
    const T = window.TOUR, hero = document.querySelector('.hero'), tour = document.querySelector('.tour'), canvas = document.querySelector('.view');
    if (!T || !canvas) return;
    const c = canvas.getContext('2d'), film = document.querySelector('.film'), pause = document.querySelector('.pause');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const PLACES = ['desk', 'castle', 'stadium', 'casino', 'skyline', 'bitcoin', 'gifts', 'end'], LAST = PLACES.length - 1;
    const caps = PLACES.map((n) => document.querySelector(`.place[data-place="${n}"]`)), dots = [...document.querySelectorAll('.dots a')], marks = PLACES.map((n) => document.getElementById(n));
    const V = 1, HOLD = 0.6, FIRST = 0.12, GO = 1.7; // screens of scrolling: resting in a place, leaving the desk, one zoom
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;
    const hop = (t) => (t < 0.7 ? (t / 0.7) ** 2 : 1 - 0.09 * Math.sin((t - 0.7) / 0.3 * Math.PI)); // falls, lands, and gives a little

    // ---- how things come in as their place is entered: a runs 0 to 1; answers x, y (parts of the picture), scale, turn
    const late = (a, from, to = 1) => clamp((a - from) / (to - from));
    const fall = (from, to) => (a) => ({ y: -0.95 * (1 - hop(late(a, from, to))) });
    const walk = (dx, seed) => (a, t) => { const k = 1 - ss(0, 1, a), w = Math.sin(t * 2.1 + seed) * 0.022 + Math.sin(k * 34 + seed) * 0.05 * Math.min(1, k * 6); return { x: dx * k, y: -Math.abs(Math.sin(k * 34 + seed)) * 0.010 * Math.min(1, k * 6), turn: w, foot: true }; };
    const rise = (from) => (a) => ({ y: 0.62 * (1 - ss(from, 1, a)), clip: true });
    const MOVES = {
        castle: [walk(-0.34, 0), walk(0.40, 2), walk(0.34, 4), null],
        stadium: [null, (a, t) => { const k = 1 - late(a, 0.15), e = k * k * (3 - 2 * k); return { x: -0.24 * e, y: -0.42 * e - 0.30 * Math.sin(Math.PI * e), scale: 1 - 0.72 * e, turn: -9.5 * e }; }],
        casino: [(a) => { const k = 1 - ss(0, 0.42, a); return { x: 0.27 * k, y: 0.02 * k, turn: 0.17 * k, behind: true }; }, (a) => { const k = 1 - ss(0.06, 0.48, a); return { x: -0.27 * k, y: 0.02 * k, turn: -0.17 * k, behind: true }; }, (a) => { const k = (1 - late(a, 0.25)) ** 2; return { x: 0.45 * k, y: -0.16 * Math.abs(Math.sin(k * 7)), turn: 5 * k }; }],
        skyline: [rise(0), rise(0.2)],
        bitcoin: [(a) => ({ x: -0.55 * (1 - ss(0, 0.9, a)) }), fall(0.35, 1)],
        gifts: [fall(0.45, 0.85), fall(0.6, 1), fall(0.15, 0.6), fall(0.3, 0.75)],
    };
    // small lights that never quite hold still: u, v, radius (parts of the picture's height), colour
    const LIGHTS = {
        castle: { wide: [[0.367, 0.615, 0.16, '255,150,50'], [0.633, 0.615, 0.16, '255,150,50']], tall: [[0.225, 0.60, 0.09, '255,150,50'], [0.775, 0.60, 0.09, '255,150,50']] },
        gifts: { wide: [[0.10, 0.16, 0.10, '255,190,90'], [0.345, 0.20, 0.10, '255,80,50'], [0.655, 0.21, 0.10, '255,190,90'], [0.90, 0.155, 0.10, '90,230,120']], tall: [[0.12, 0.25, 0.05, '255,190,90'], [0.44, 0.22, 0.05, '90,230,120'], [0.77, 0.25, 0.05, '90,230,120']] },
    };

    // ---- pictures, fetched a place or two ahead
    const pics = new Map();
    let kind = '', W = 0, H = 0, dpr = 1, desk = null, dirty = true;
    const pic = (src) => {
        let p = pics.get(src);
        if (!p) { // kept as bitmaps: an <img> may be decoded afresh on the way to the canvas, which drops frames
            p = { im: null }; pics.set(src, p); const img = new Image(); img.src = src;
            img.decode().then(() => createImageBitmap(img)).then((im) => { p.im = im; dirty = true; wake(); }).catch(() => pics.delete(src));
        }
        return p.im;
    };
    const file = (n, i) => `/assets/tour/${n}-${kind}-${i}.webp?v=1`, plate = () => `/assets/desk/evening-${kind}.webp?v=1`;
    const fetchPlace = (i) => { const n = PLACES[i]; if (n === 'end') pic(plate()); else if (T[n]) { pic(file(n, 'bare')); for (let k = 0; k <= T[n][kind].layers.length; k++) pic(file(n, k)); } };

    // ---- the desk is laid out in metres, as in the page's styles
    const room = () => {
        const tall = kind === 'tall', s = tall ? Math.max(Math.min(W / 1.94, H / 3.68), W / 4.44, H / 4.866) : Math.max(Math.min(W / 4.72, H / 2.82), W / 7, H / 4.866), cx = tall ? 0.52 : 0;
        const box = (x, y, w, h) => ({ x: W / 2 + (x - cx) * s, y: H - (y + 0.866) * s - h * s, w: w * s, h: h * s });
        return { s, plate: tall ? box(-1.7, -0.866, 4.44, 4.866) : box(-3.5, -0.866, 7, 4.866), film: box(-0.74, -0.85, 2.44, 2.44 * 1328 / 1366), door: box(0.2067, 1.052, 0.384, 0.251), bar: 0.024 * s };
    };

    // where a place's picture and door sit when standing still
    const lay = (i) => {
        const n = PLACES[i];
        if (n === 'desk') { const d = desk.door; return { door: { x: d.x + d.w / 2, y: d.y + d.h / 2, hx: d.w / 2, hy: d.h / 2, shape: 'rect' } }; }
        const g = T[n][kind], ar = kind === 'wide' ? 1.6 : 0.5625, w = Math.max(W, H * ar) * 1.07, h = w / ar, x = (W - w) / 2, y = (H - h) / 2, d = g.door;
        return { g, x, y, w, h, ex: x + g.eye[0] * w, ey: y + g.eye[1] * h, door: { x: x + d.at[0] * w, y: y + d.at[1] * h, hx: d.half[0] * w, hy: d.half[1] * h, shape: d.shape, fade: d.fade } };
    };
    const need = (d) => 1.6 * (d.shape === 'circle' ? Math.hypot(W, H) / 2 / d.hx : Math.max(W / 2 / d.hx, H / 2 / d.hy) * (d.shape === 'arch' ? 1.3 : 1)); // zoom at which the door is wider than the screen
    const opening = (d, x, y, z) => {
        const a = d.hx * z, b = d.hy * z; c.beginPath();
        if (d.shape === 'circle') c.arc(x, y, a, 0, 7);
        else if (d.shape === 'arch') { c.moveTo(x - a, y + b); c.lineTo(x - a, y - b + a); c.arc(x, y - b + a, a, Math.PI, 0); c.lineTo(x + a, y + b); c.closePath(); }
        else c.rect(x - a, y - b, 2 * a, 2 * b);
    };

    const spare = document.createElement('canvas');
    const filmFrame = () => { // the film with its edges feathered, for when the page's own copy is out of the way
        const mask = pic('/assets/desk/evening-mask.webp?v=1'), im = film.readyState > 1 ? film : pic('/assets/desk/evening-poster.webp?v=1');
        if (!mask || !im) return null;
        if (spare.width !== 1366) { spare.width = 1366; spare.height = 1328; }
        const q = spare.getContext('2d'); q.globalCompositeOperation = 'copy'; q.drawImage(im, 0, 0, 1366, 1328); q.globalCompositeOperation = 'destination-in'; q.drawImage(mask, 0, 0, 1366, 1328);
        return spare;
    };

    // how far to pan toward a door without running off the edge of the picture
    const keep = (to, door, from, size, screen, z) => clamp(to, Math.min(0, screen - door - (from + size - door) * z), Math.max(0, -door - (from - door) * z));

    // one place, zoomed e (0 to 1) of the way through its door, with a = how far its own things have come in
    const draw = (i, e, a, time, deep) => {
        const n = PLACES[i];
        if (n === 'end') { const p = pic(plate()), b = desk.plate; if (p) c.drawImage(p, b.x, b.y, b.w, b.h); return; }
        const L = lay(i), d = L.door, z = Math.exp(Math.log(need(d)) * e), u = 1 - 1 / z, pan = ss(0, 0.62, e), P = L.g ? L : desk.plate,
            px = keep((W / 2 - d.x) * pan, d.x, P.x, P.w, W, z), py = keep((H / 2 - d.y) * pan, d.y, P.y, P.h, H, z), X = d.x + px, Y = d.y + py;
        const through = () => {
            if (deep > 2 || i === LAST) return;
            const w = 2 * d.hx * z, h = 2 * d.hy * z; if (w * deepScale < 5) return;
            const cover = Math.max(w / W, h / H), k = cover / (1 + cover ** 14) ** (1 / 14), show = d.fade ? ss(0.06, 0.42, e) : 1;
            if (show <= 0) return;
            c.save(); opening(d, X, Y, z); c.clip(); c.globalAlpha *= show; c.translate(X, Y); c.scale(k, k); c.translate(-W / 2, -H / 2);
            const was = deepScale; deepScale *= k; draw(i + 1, 0, reduced.matches ? 1 : ss(0.12, 0.98, e), time, deep + 1); deepScale = was; c.restore();
        };
        if (n === 'desk') {
            const at = (b, im) => im && c.drawImage(im, X + (b.x - d.x) * z, Y + (b.y - d.y) * z, b.w * z, b.h * z);
            if (e > 0) { at(desk.plate, pic(plate())); at(desk.film, filmFrame()); }
            // the window on the monitor
            const w = d.hx * z, h = d.hy * z, bar = desk.bar * z; c.fillStyle = '#39425c'; c.beginPath(); c.roundRect(X - w - bar * 0.12, Y - h - bar, 2 * w + bar * 0.24, 2 * h + bar * 1.12, bar * 0.25); c.fill();
            ['#ff6b5e', '#f6bd4a', '#5ec465'].forEach((k, j) => { c.fillStyle = k; c.beginPath(); c.arc(X - w + bar * (0.5 + j * 0.62), Y - h - bar * 0.5, bar * 0.19, 0, 7); c.fill(); });
            c.fillStyle = '#0b111d'; c.fillRect(X - w, Y - h, 2 * w, 2 * h); through(); return;
        }
        const moved = MOVES[n].some(Boolean) && a < 1, bare = moved && pic(file(n, 'bare')), full = pic(file(n, 0)), base = bare || full, set = bare ? ss(0.6, 1, a) : 0, D = L.g.door.depth, wx = d.x - L.ex, wy = d.y - L.ey;
        if (!base) { c.fillStyle = '#12161f'; c.fillRect(L.x, L.y, L.w, L.h); return; }
        const spread = (im) => c.drawImage(im, X + (L.x - d.x) * z, Y + (L.y - d.y) * z, L.w * z, L.h * z);
        spread(base); if (set > 0 && full) { c.save(); c.globalAlpha *= set; spread(full); c.restore(); } // shadows settle as their owners do
        if (LIGHTS[n] && e < 0.5) { c.save(); c.globalCompositeOperation = 'lighter'; LIGHTS[n][kind].forEach(([lu, lv, r, k], j) => { const x = X + (L.x + lu * L.w - d.x) * z, y = Y + (L.y + lv * L.h - d.y) * z, R = r * L.h * z, f = 0.13 + 0.10 * Math.sin(time * (n === 'castle' ? 9 : 1.7) + j * 2.2) * Math.sin(time * (n === 'castle' ? 5.3 : 0.9) + j), q = c.createRadialGradient(x, y, 0, x, y, R); q.addColorStop(0, `rgba(${k},${Math.max(0, f)})`); q.addColorStop(1, `rgba(${k},0)`); c.fillStyle = q; c.fillRect(x - R, y - R, 2 * R, 2 * R); }); c.restore(); }
        const order = L.g.layers.map((l, j) => [l, j]).sort((p, q) => q[0].depth - p[0].depth); let opened = false;
        for (const [l, j] of order) {
            if (!opened && l.depth < D) { through(); opened = true; }
            const im = pic(file(n, j + 1)), left = l.depth - u * D; if (!im || left <= 0) continue;
            const m = l.depth / left, seen = 1 - ss(3.5, 8, m); if (seen <= 0) continue;
            const mv = (MOVES[n][j] && !reduced.matches && MOVES[n][j](a, time)) || {}, [bx, by, bw, bh] = l.box, wide = bw * L.w * m, high = bh * L.h * m;
            const sx = (v) => L.ex + px + ((v - L.ex) * l.depth - u * wx * D) / left, sy = (v) => L.ey + py + ((v - L.ey) * l.depth - u * wy * D) / left;
            const x = sx(L.x + bx * L.w), y = sy(L.y + by * L.h); c.save(); c.globalAlpha *= seen;
            if (mv.behind) { c.beginPath(); c.rect(X - L.w * z, Y - L.h * z, 2 * L.w * z, 2 * L.h * z); c.roundRect(X - d.hx * z * 1.19, Y - d.hy * z * 1.143, d.hx * z * 2.38, d.hy * z * 2.286, d.hx * z * 0.1); c.clip('evenodd'); } // tucked in back of the middle card
            if (mv.clip) { c.beginPath(); c.rect(x - 9, y - high, wide + 18, high * 2); c.clip(); }
            c.translate(x + wide / 2 + (mv.x || 0) * L.w * m, y + high * (mv.foot ? 1 : 0.5) + (mv.y || 0) * L.h * m); if (mv.turn) c.rotate(mv.turn); if (mv.scale) c.scale(mv.scale, mv.scale);
            c.drawImage(im, -wide / 2, -high * (mv.foot ? 1 : 0.5), wide, high); c.restore();
        }
        if (!opened) through();
    };
    let deepScale = 1;

    // ---- scroll to place
    const startOf = (i) => (i ? FIRST + GO * i + HOLD * (i - 1) : 0), restAt = (i) => (i ? startOf(i) + (i === LAST ? 0.3 : 0.25) : 0), total = startOf(LAST) + 0.3;
    const where = () => {
        const v = clamp(-tour.getBoundingClientRect().top + navH, 0, total * H * V) / (H * V); let i = 0; while (i < LAST && v >= startOf(i + 1)) i++;
        const out = startOf(i) + (i ? HOLD : FIRST); return { i, t: i === LAST ? 0 : clamp((v - out) / GO) };
    };
    let navH = 52, current = -1, wasAway = false, beyond = false, clock = 0, before = 0, raf = 0, lastKey = '';
    const measure = () => {
        const r = hero.getBoundingClientRect(); W = r.width; H = r.height; navH = parseFloat(getComputedStyle(hero).top) || 0; dpr = Math.min(devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(2.4e6 / (W * H)))); /* no finer than the pictures are */ canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        kind = W / H > 1 ? 'wide' : 'tall'; desk = room(); tour.style.height = `${(total * V + 1) * H}px`; marks.forEach((m, i) => { if (m) m.style.top = `${restAt(i) * V * H - navH}px`; }); dirty = true; wake();
    };
    const still = () => reduced.matches || hero.classList.contains('paused');
    const frame = (now) => {
        raf = 0; if (!still()) clock += Math.min(0.05, (now - before) / 1000); before = now;
        const { i, t } = where(), key = `${i}/${t.toFixed(5)}`, away = i > 0 || t > 0, moving = !still() && (away || dirty);
        if (key !== lastKey || dirty || moving) {
            lastKey = key; dirty = false; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingQuality = 'high'; deepScale = 1;
            if (reduced.matches) { draw(i, 0, 1, 0, 0); const f = ss(0.35, 0.65, t); if (f > 0) { c.save(); c.globalAlpha = f; draw(i + 1, 0, 1, 0, 0); c.restore(); } }
            else draw(i, lerp(t, ss(0, 1, t), 0.6), 1, clock, 0);
        }
        const near = t > 0.88 ? i + 1 : i; // whose words are showing
        caps.forEach((s, k) => { if (!s) return; const o = k === i ? 1 - ss(0.02, 0.16, t) : k === i + 1 ? ss(0.86, 0.98, t) : 0; s.style.opacity = o; s.classList.toggle('on', o > 0.5); });
        if (away !== wasAway) { wasAway = away; hero.classList.toggle('away', away); }
        if (i > 0 !== beyond) { beyond = i > 0; hero.dispatchEvent(new CustomEvent('desk', { detail: !beyond })); } // the film rests while it is out of sight
        if (near !== current || away !== wasAway) { current = near; dots.forEach((d) => { if (d.hash === `#${PLACES[near]}`) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); }); for (let k = Math.max(1, near); k <= Math.min(LAST, near + (away ? 4 : 1)); k++) fetchPlace(k); } // doors show doors, so look well ahead once moving
        if (away && !still() && !document.hidden) wake();
    };
    const wake = () => { if (!raf) { raf = requestAnimationFrame(frame); } };

    // ---- getting about: next door by scrolling, further by a blink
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
    pause.addEventListener('click', wake);
    film.addEventListener('play', wake); reduced.addEventListener('change', () => { dirty = true; wake(); });
    new ResizeObserver(measure).observe(hero); measure();
    if (location.hash) { const i = PLACES.indexOf(location.hash.slice(1)); if (i > 0) scrollTo({ top: restAt(i) * V * H, behavior: 'instant' }); }
})();
