// The homepage's scroll: from the desk into a window on the monitor, then on through one view per project. No two look alike
// and no two change the same way (CHANGES). The pictures come from scripts/desk-art/tour (assets/tour/scenes.js).
(() => {
    const T = window.TOUR, hero = document.querySelector('.hero'), tour = document.querySelector('.tour'), canvas = document.querySelector('.view'), back = document.querySelector('.back');
    if (!T || !canvas) return;
    const c = canvas.getContext('2d'), film = document.querySelector('.film'), pause = document.querySelector('.pause');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const PLACES = ['desk', 'castle', 'stadium', 'casino', 'skyline', 'bitcoin', 'gifts', 'end'], LAST = PLACES.length - 1;
    const caps = PLACES.map((n) => document.querySelector(`.place[data-place="${n}"]`)), dots = [...document.querySelectorAll('.dots a')], marks = PLACES.map((n) => document.getElementById(n));
    const V = 1, HOLD = 0.6, FIRST = 0.12, GO = 1.7; // screens of scrolling: resting in a place, leaving the desk, one zoom
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;
    const hop = (t) => (t < 0.7 ? (t / 0.7) ** 2 : 1 - 0.09 * Math.sin((t - 0.7) / 0.3 * Math.PI)); // falls, lands, and gives a little

    // ---- how things come in as their view is entered: a runs 0 to 1; answers x, y (parts of the picture), turn
    const late = (a, from, to = 1) => clamp((a - from) / (to - from));
    const fall = (from, to) => (a) => ({ y: -0.95 * (1 - hop(late(a, from, to))) });
    const rise = (from) => (a) => ({ y: 0.62 * (1 - ss(from, 1, a)), clip: true });
    const deal = (k) => (a) => { const u = (1 - late(a, k * 0.11, k * 0.11 + 0.5)) ** 2; return { x: 0.55 * u, y: 1.05 * u, turn: (2.2 + k * 0.3) * u }; };
    const along = (wide, tall, seed) => (a, t) => { const [dx, dy] = kind === 'tall' ? tall : wide, k = 1 - ss(0, 1, a), step = Math.min(1, k * 6); return { x: dx * k, y: dy * k - Math.abs(Math.sin(k * 22 + seed)) * 0.008 * step, turn: Math.sin(t * 2.1 + seed) * 0.03 + Math.sin(k * 22 + seed) * 0.06 * step, foot: true }; };
    const MOVES = {
        castle: [along([0.05, 0.17], [0.12, 0.09], 0), along([-0.13, 0.01], [-0.2, 0.02], 2), along([0.05, 0.09], [0.1, 0.05], 4)],
        stadium: [(a) => { const k = 1 - late(a, 0.1); return { x: -0.10 * k, y: -0.95 * (1 - hop(1 - k)), turn: -5 * k * k }; }],
        casino: [0, 1, 2, 3, 4].map(deal).concat((a) => { const k = (1 - late(a, 0.35)) ** 2; return { x: 0.5 * k, y: -0.35 * k, turn: 6 * k }; }),
        skyline: [rise(0), rise(0.2)],
        bitcoin: [],
        gifts: [fall(0.45, 0.85), fall(0.6, 1), fall(0.15, 0.6), fall(0.3, 0.75)],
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
    const file = (n, i) => `/assets/tour/${n}-${kind}-${i}.webp?v=2`, plate = () => `/assets/desk/evening-${kind}.webp?v=1`;
    const fetchPlace = (i) => { const n = PLACES[i]; if (n === 'end') pic(plate()); else if (T[n]) { pic(file(n, 'bare')); for (let k = 0; k <= T[n][kind].layers.length; k++) pic(file(n, k)); } };

    // ---- the desk is laid out in metres, as in the page's styles
    const room = () => {
        const tall = kind === 'tall', s = tall ? Math.max(Math.min(W / 1.94, H / 3.68), W / 4.44, H / 4.866) : Math.max(Math.min(W / 4.72, H / 2.82), W / 7, H / 4.866), cx = tall ? 0.52 : 0;
        const box = (x, y, w, h) => ({ x: W / 2 + (x - cx) * s, y: H - (y + 0.866) * s - h * s, w: w * s, h: h * s });
        return { s, plate: tall ? box(-1.7, -0.866, 4.44, 4.866) : box(-3.5, -0.866, 7, 4.866), film: box(-0.74, -0.85, 2.44, 2.44 * 1328 / 1366), door: box(0.2067, 1.052, 0.384, 0.251), bar: 0.024 * s };
    };

    // a view's picture covers the screen with a little to spare
    const lay = (n) => { const g = T[n][kind], ar = kind === 'wide' ? 1.6 : 0.5625, w = Math.max(W, H * ar) * 1.04, h = w / ar; return { g, w, h, x: (W - w) / 2, y: (H - h) / 2 }; };

    const spare = document.createElement('canvas');
    const filmFrame = () => { // the film with its edges feathered, for when the page's own copy is out of the way
        const mask = pic('/assets/desk/evening-mask.webp?v=1'), im = film.readyState > 1 ? film : pic('/assets/desk/evening-poster.webp?v=1');
        if (!mask || !im) return null;
        if (spare.width !== 1366) { spare.width = 1366; spare.height = 1328; }
        const q = spare.getContext('2d'); q.globalCompositeOperation = 'copy'; q.drawImage(im, 0, 0, 1366, 1328); q.globalCompositeOperation = 'destination-in'; q.drawImage(mask, 0, 0, 1366, 1328);
        return spare;
    };

    // one view, with its own things a (0 to 1) of the way in, zoomed z about a point on the screen (parts of it) and turned
    const view = (i, a = 1, time = clock, z = 1, fx = 0.5, fy = 0.5, turn = 0, without = -1) => {
        const n = PLACES[i];
        c.save(); c.translate(fx * W, fy * H); c.rotate(turn); c.scale(z, z); c.translate(-fx * W, -fy * H);
        if (n === 'end') { const p = pic(plate()), b = desk.plate; if (p) c.drawImage(p, b.x, b.y, b.w, b.h); c.restore(); return; }
        const L = lay(n), moved = MOVES[n].length && a < 1, bare = moved && pic(file(n, 'bare')), full = pic(file(n, 0)), base = bare || full, set = bare ? ss(0.6, 1, a) : 0;
        if (!base) { c.fillStyle = '#12161f'; c.fillRect(L.x, L.y, L.w, L.h); c.restore(); return; }
        const spread = (im) => c.drawImage(im, L.x, L.y, L.w, L.h);
        spread(base); if (set > 0 && full) { c.save(); c.globalAlpha *= set; spread(full); c.restore(); } // shadows settle as their owners do
        L.g.layers.map((l, j) => [l, j]).sort((p, q) => q[0].depth - p[0].depth).forEach(([l, j]) => {
            const im = j !== without && pic(file(n, j + 1)); if (!im) return;
            const mv = (!reduced.matches && MOVES[n][j](a, time)) || {}, [bx, by, bw, bh] = l.box, wide = bw * L.w, high = bh * L.h, x = L.x + bx * L.w, y = L.y + by * L.h, foot = mv.foot ? 1 : 0.5;
            c.save(); if (mv.clip) { c.beginPath(); c.rect(x - 9, y - high, wide + 18, high * 2); c.clip(); }
            c.translate(x + wide / 2 + (mv.x || 0) * L.w, y + high * foot + (mv.y || 0) * L.h); if (mv.turn) c.rotate(mv.turn);
            c.drawImage(im, -wide / 2, -high * foot, wide, high); c.restore();
        });
        if (n === 'castle') for (let k = 0; k < 3; k++) { // clouds go over
            const R = 0.34 * L.w, x = ((time * 0.012 + k * 0.41) % 1.5 - 0.25) * L.w, y = (0.2 + 0.3 * k) * L.h, q = c.createRadialGradient(x, y, 0, x, y, R); q.addColorStop(0, 'rgba(4,26,30,0.26)'); q.addColorStop(1, 'rgba(4,26,30,0)'); c.fillStyle = q; c.fillRect(x - R, y - R, 2 * R, 2 * R);
        }
        if (n === 'bitcoin') { const [x, y] = glintAt(), f = Math.max(0, Math.sin(time * 0.9)) ** 6; if (f > 0.01) star(x, y, 0.10 * H * f, time * 0.2, f); }
        c.restore();
    };
    const fade = (alpha, paint) => { if (alpha <= 0) return; c.save(); c.globalAlpha = Math.min(1, alpha); paint(); c.restore(); };
    const glintAt = () => (kind === 'tall' ? [0.36 * W, 0.40 * H] : [0.17 * W, 0.36 * H]); // on the coin's face
    const star = (x, y, r, turn, alpha) => {
        c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha *= alpha; c.translate(x, y); c.rotate(turn);
        for (const [w, h] of [[1, 1], [3.4, 0.10], [0.10, 3.4]]) { c.save(); c.scale(w, h); const q = c.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, 'rgba(255,250,232,1)'); q.addColorStop(0.35, 'rgba(255,214,130,0.45)'); q.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = q; c.fillRect(-r, -r, 2 * r, 2 * r); c.restore(); }
        c.restore();
    };

    let dusk = '', duskOf = ''; // the colour along the top of the city's sky, to carry on upward
    const night = (im) => {
        if (im && duskOf !== kind) { // the middling pixel of the top row, so no star counts
            const q = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); q.canvas.width = 101; q.canvas.height = 1; q.imageSmoothingEnabled = false; q.drawImage(im, 0, 0, im.width, 1, 0, 0, 101, 1);
            const px = q.getImageData(0, 0, 101, 1).data; dusk = `rgb(${[0, 1, 2].map((e) => px.filter((_, k) => k % 4 === e).sort()[50])})`; duskOf = kind;
        }
        return dusk || '#2a2850';
    };

    // ---- how each view gives way to the next, t running 0 to 1
    const CHANGES = {
        desk(t) { // up to the monitor and into the window on it
            const e = lerp(t, ss(0, 1, t), 0.6), r = desk.door, d = { x: r.x + r.w / 2, y: r.y + r.h / 2, hx: r.w / 2, hy: r.h / 2 }, z = Math.exp(Math.log(1.3 * Math.max(W / 2 / d.hx, H / 2 / d.hy)) * e), pan = ss(0, 0.62, e), P = desk.plate;
            const keep = (to, at, from, size, screen) => clamp(to, Math.min(0, screen - at - (from + size - at) * z), Math.max(0, -at - (from - at) * z)); // not past the edge of the picture
            const X = d.x + keep((W / 2 - d.x) * pan, d.x, P.x, P.w, W), Y = d.y + keep((H / 2 - d.y) * pan, d.y, P.y, P.h, H), at = (b, im) => im && c.drawImage(im, X + (b.x - d.x) * z, Y + (b.y - d.y) * z, b.w * z, b.h * z);
            if (e > 0) { at(P, pic(plate())); at(desk.film, filmFrame()); }
            const w = d.hx * z, h = d.hy * z, bar = desk.bar * z, cover = Math.max(2 * w / W, 2 * h / H), k = cover / (1 + cover ** 14) ** (1 / 14);
            c.fillStyle = '#39425c'; c.beginPath(); c.roundRect(X - w - bar * 0.12, Y - h - bar, 2 * w + bar * 0.24, 2 * h + bar * 1.12, bar * 0.25); c.fill();
            ['#ff6b5e', '#f6bd4a', '#5ec465'].forEach((f, j) => { c.fillStyle = f; c.beginPath(); c.arc(X - w + bar * (0.5 + j * 0.62), Y - h - bar * 0.5, bar * 0.19, 0, 7); c.fill(); });
            c.save(); c.beginPath(); c.rect(X - w, Y - h, 2 * w, 2 * h); c.clip(); c.translate(X, Y); c.scale(k, k); c.translate(-W / 2, -H / 2); view(1, ss(0.12, 0.98, e)); c.restore();
        },
        castle(t) { // down out of the sky into the grass, and look up from it
            const p = ss(0, 0.62, t), [x, y] = kind === 'tall' ? [0.42, 0.80] : [0.66, 0.86]; if (t < 0.66) view(1, 1, clock, Math.exp(2.5 * p * p), x, y, 0.5 * p * p);
            fade(ss(0.40, 0.62, t), () => view(2, ss(0.62, 1, t), clock, 1 + 1.9 * (1 - ss(0.42, 1, t)), 0.5, 1));
        },
        stadium(t) { // the ball is kicked straight at you
            const L = lay('stadium'), [bx, by, bw, bh] = L.g.layers[0].box, im = pic(file('stadium', 1)), k = ss(0, 0.62, t), w = bw * L.w, h = bh * L.h, s = Math.exp(Math.log(2.6 * Math.hypot(W, H) / Math.min(w, h)) * k * k);
            if (t < 0.6) view(2, 1, clock, 1 + 0.06 * k, 0.5, 0.6, 0, 0); else view(3, ss(0.62, 1, t), clock, 1.35 - 0.35 * ss(0.55, 1, t), 0.5, 0.5, -0.22 * (1 - ss(0.55, 1, t)));
            if (im) fade(1 - ss(0.60, 0.76, t), () => { const m = ss(0, 0.5, t); c.translate(lerp(L.x + (bx + bw / 2) * L.w, W / 2, m), lerp(L.y + (by + bh / 2) * L.h, H / 2, m) - 0.10 * H * Math.sin(Math.PI * m)); c.rotate(3.4 * k); c.drawImage(im, -w * s / 2, -h * s / 2, w * s, h * s); });
        },
        casino(t) { // turned over like a card
            const k = ss(0.06, 0.80, t), front = k < 0.5, deg = (front ? k : k - 1) * 180; if (front) view(3); else view(4, ss(0.45, 1, t));
            canvas.style.transform = k > 0 && k < 1 ? `perspective(${1.6 * Math.max(W, H)}px) scale(${1 - 0.42 * Math.sin(Math.PI * k)}) rotateY(${deg}deg)` : ''; canvas.style.borderRadius = k > 0 && k < 1 ? `${28 * Math.sin(Math.PI * k)}px` : '';
        },
        skyline(t) { // look up, until the city is gone and there is only the dark
            const up = ss(0, 0.66, t) * 2.1 * H, im = pic(file('skyline', 0)); c.fillStyle = '#030304'; c.fillRect(0, 0, W, H);
            c.save(); c.translate(0, up); view(4); const top = lay('skyline').y; c.fillStyle = night(im); c.fillRect(0, top - 1.15 * H, W, 1.15 * H + 1);
            const q = c.createLinearGradient(0, top - 1.1 * H, 0, top); q.addColorStop(0, 'rgba(3,3,4,1)'); q.addColorStop(1, 'rgba(3,3,4,0)'); c.fillStyle = q; c.fillRect(0, top - 1.15 * H - 1, W, 1.15 * H + 1);
            c.fillStyle = '#fff'; for (let k = 0; k < 90; k++) { const u = (k * 0.618034) % 1, v = (k * 0.754878) % 1; c.globalAlpha = 0.25 + 0.6 * ((k * 0.37) % 1); c.beginPath(); c.arc(u * W, top - v * 2.1 * H, 0.7 + (k % 3) * 0.45, 0, 7); c.fill(); } c.restore();
            fade(ss(0.52, 0.86, t), () => view(5, 1, clock, 1.35 - 0.35 * ss(0.5, 1, t)));
        },
        bitcoin(t) { // the coin catches the light, and it is morning
            const [x, y] = glintAt(), k = ss(0, 0.48, t), out = ss(0.50, 0.86, t);
            if (t < 0.5) { view(5, 1, clock, 1 + 0.10 * k); star(x, y, H * (0.05 + 1.3 * k * k), 0.9 * k, Math.min(1, k * 4)); } else view(6, ss(0.55, 1, t), clock, 1.10 - 0.10 * ss(0.5, 1, t));
            fade(t < 0.5 ? ss(0.26, 0.48, t) : 1 - out, () => { c.fillStyle = '#fffaf0'; c.fillRect(0, 0, W, H); });
        },
        gifts(t) { // torn open down the middle, and there is the desk again
            const k = ss(0.05, 0.92, t); view(7, 1, clock, 1.12 - 0.12 * k); if (k >= 1) return;
            for (const side of [-1, 1]) {
                const edge = () => { for (let j = 0; j <= 26; j++) c.lineTo(W / 2 + (((j * 0.618034) % 1) - 0.5) * 0.045 * Math.min(W, 1200), H * (j / 26 * 1.3 - 0.15)); };
                c.save(); c.translate(W / 2 + side * k * 0.78 * W, H); c.rotate(side * 0.42 * k); c.translate(-W / 2, -H);
                if (k > 0) { c.save(); c.beginPath(); edge(); c.lineJoin = 'round'; c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 26 * dpr; c.strokeStyle = '#fffdf8'; c.lineWidth = 16 * Math.min(1, k * 8); c.stroke(); c.restore(); }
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
            lastKey = key; dirty = false; canvas.style.transform = canvas.style.borderRadius = ''; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingQuality = 'high';
            if (reduced.matches) { if (i) view(i); else CHANGES.desk(0); fade(i < LAST ? ss(0.35, 0.65, t) : 0, () => view(i + 1)); }
            else if (i && !t) view(i); else CHANGES[PLACES[i]](t);
        }
        const near = t > 0.88 ? i + 1 : i; // whose words are showing
        caps.forEach((s, k) => { if (!s) return; const o = k === i ? 1 - ss(0.02, 0.16, t) : k === i + 1 ? ss(0.86, 0.98, t) : 0; s.style.opacity = o; s.classList.toggle('on', o > 0.5); });
        if (away !== wasAway) { wasAway = away; hero.classList.toggle('away', away); }
        back.style.display = i > 0 && i < LAST ? 'block' : 'none'; hero.classList.toggle('out', near > 0 && near < LAST);
        if (i > 0 !== beyond) { beyond = i > 0; hero.dispatchEvent(new CustomEvent('desk', { detail: !beyond })); } // the film rests while it is out of sight
        if (near !== current || away !== wasAway) { current = near; dots.forEach((d) => { if (d.hash === `#${PLACES[near]}`) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); }); for (let k = Math.max(1, near); k <= Math.min(LAST, near + (away ? 2 : 1)); k++) fetchPlace(k); }
        if (away && !still() && !document.hidden) wake();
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
    pause.addEventListener('click', wake);
    film.addEventListener('play', wake); reduced.addEventListener('change', () => { dirty = true; wake(); });
    new ResizeObserver(measure).observe(hero); measure();
    if (location.hash) { const i = PLACES.indexOf(location.hash.slice(1)); if (i > 0) scrollTo({ top: restAt(i) * V * H, behavior: 'instant' }); }
})();
