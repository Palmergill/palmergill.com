// The home page's picture: a mountain lake at last light, drawn in code as flat shapes, so it is sharp at any size and there is
// nothing to download. What holds still is painted once per size (sky, land, bank); each frame lays those down, mirrors them
// into the water in thin strips, and draws the few things that move.
(() => {
    const hero = document.querySelector('.hero'), words = document.querySelector('.words'), canvas = document.querySelector('.view'), dogButton = document.getElementById('dog'), pause = document.querySelector('.pause');
    const main = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
    const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
    const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
    const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

    // The land is laid out on a sheet 1280 wide with the waterline at 430. X and Y put a point of it on the screen; u is the
    // size of things that must not stretch, such as trees.
    const LINE = 430, SUN = [452, 338];
    let W, H, dpr, spare, water, bank, kx, ky, fx, u, sky, clouds, land, view, viewAt, front, dog, grass, c = main;
    const X = (x) => W / 2 + (x - fx) * kx, Y = (y) => water - (LINE - y) * ky;

    // ---- the pen
    const shape = (pts, f) => { c.fillStyle = f; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.fill(); };
    const oval = (x, y, rx, ry, f, turn = 0) => { c.fillStyle = f; c.beginPath(); c.ellipse(x, y, rx, ry, turn, 0, TAU); c.fill(); };
    const curve = (d, f) => { c.fillStyle = f; c.fill(new Path2D(d)); };
    const down = (y0, y1, stops) => { const g = c.createLinearGradient(0, y0, 0, y1); for (const [at, f] of stops) g.addColorStop(at, f); return g; };
    const glow = (x, y, r, stops) => { const g = c.createRadialGradient(x, y, 0, x, y, r); for (const [at, f] of stops) g.addColorStop(at, f); return g; };
    const layer = (paint, spare = 0) => { const s = document.createElement('canvas'); s.width = canvas.width + 2 * spare * dpr; s.height = canvas.height; c = s.getContext('2d'); c.scale(dpr, dpr); c.translate(spare, 0); paint(); c = main; return s; };

    // a crooked line from one point to another; it wanders most in the middle
    const crooked = (r, x0, y0, x1, y1, n, amp) => { const out = [x0, y0]; for (let i = 1; i < n; i++) { const t = i / n, w = amp * Math.min(1, 4 * t * (1 - t) + 0.25); out.push(lerp(x0, x1, t) + (r() - 0.5) * w * 2, lerp(y0, y1, t) + (r() - 0.5) * w * 0.7); } out.push(x1, y1); return out; };
    const flip = (pts) => { const out = []; for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]); return out; };

    // ---- mountains. One is a lit body with its far side in shade, spurs that catch or lose the light, and snow over the top
    const mountain = ({ seed, x, y, left, right, sunLeft = true, snow = 0.5, ink }) => {
        const r = dice(seed), h = LINE - y, base = LINE + 4;
        const side = (dir, w) => { // the outline down one side, steep at the top and easing out
            const pts = [x, y]; let step = 0;
            for (let i = 1; i <= 22; i++) { const t = i / 22; step = i % 3 === 0 ? 0 : (r() - 0.35) * 0.05; pts.push(x + dir * w * (t ** 1.18 + (r() - 0.5) * 0.02), y + h * clamp(t ** 0.86 - step * (1 - t * 0.6) * 1.2)); }
            pts.push(x + dir * w, base); return pts;
        };
        const L = side(-1, left), R = side(1, right), body = [...flip(L), ...R.slice(2)];
        const lean = sunLeft ? 1 : -1, dark = sunLeft ? R : L, wide = sunLeft ? right : left, open = sunLeft ? left : right;
        const spine = crooked(r, x, y, x + lean * wide * 0.16, base, 13, 15), shade = [], light = [];
        shade.push([...spine, ...flip(dark)]);
        // spurs: long splinters hanging from the spine and the skyline
        const spur = (px, py, len, tilt, fat) => { const ex = px + tilt * len, ey = Math.min(base, py + len), n = Math.max(3, Math.round(len / 26)); return [...crooked(r, px, py, ex, ey, n, 5 + len * 0.02), ...flip(crooked(r, px + lean * fat * 0.12, py + len * 0.06, ex + lean * fat, ey, n, 7 + len * 0.02)), px, py]; };
        for (let i = 2; i < spine.length / 2 - 2; i++) { const px = spine[i * 2], py = spine[i * 2 + 1], t = (py - y) / h; shade.push(spur(px - lean * 2, py - 6, h * (0.3 + r() * 0.3) * (1 - t * 0.3), -lean * (0.45 + r() * 0.4), 16 + 34 * t + r() * 14)); if (i % 2) light.push(spur(px + lean * 3, py, h * (0.2 + r() * 0.25), lean * (0.5 + r() * 0.35), -(8 + 20 * t + r() * 8))); }
        const lit = sunLeft ? L : R; for (let i = 3; i < 17; i += 2) { const px = lit[i * 2], py = lit[i * 2 + 1], t = i / 22; shade.push(spur(px, py + 2, h * (0.16 + r() * 0.28), lean * (r() * 0.5 - 0.42), 9 + r() * 22 * (0.5 + t))); }
        for (let i = 4; i < 18; i += 3) { const px = dark[i * 2], py = dark[i * 2 + 1]; light.push(spur(px, py + 1, h * (0.12 + r() * 0.2), -lean * (0.1 + r() * 0.3), -(6 + r() * 13))); }
        const cut = (pts) => { c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.clip(); };
        const paint = (a, b, d) => { shape(body, a); for (const s of shade) shape(s, b); for (const s of light) shape(s, d); };
        c.save(); cut(body); paint(down(y, LINE, ink.rock), ink.rockShade, ink.rockSpur);
        // the snow reaches down in fingers, lower on the shaded side
        const edge = []; for (let t = 0, tip = false; t < 1.06; t += tip ? 0.012 + r() * 0.02 : 0.016 + r() * 0.045, tip = !tip) { const q = x - left + (left + right) * t, far = (q - x) * lean > 0 ? 0.13 : 0; edge.push(q, y + h * (snow + far + (tip ? 0.03 + 0.24 * r() ** 1.6 : -0.07 * r()))); }
        c.save(); cut([x - left, y - 40, ...edge, x + right, y - 40]); paint(ink.snow, ink.snowShade, ink.snowSpur); c.restore();
        c.restore();
    };
    const ridge = (seed, y, amp, f, from = -80, to = 1360) => { // a far range, all one colour
        const r = dice(seed), pts = [from, LINE + 4]; let h = y;
        const a = r() * 9, b = r() * 9; for (let q = from; q <= to; q += 9) { h = y - amp * (0.55 * Math.sin(q * 0.011 + a) + 0.3 * Math.sin(q * 0.027 + b)) - Math.abs(((q * 0.021 + a) % 2) - 1) * amp * 0.7 + (r() - 0.5) * amp * 0.24; pts.push(q, h); }
        pts.push(to, LINE + 4); shape(pts, f);
    };

    // ---- a spruce, standing on x, y, with its boughs drooping; lit is the colour on the side facing the sun
    const spruce = (r, x, y, h, f, lit, toSun = 1, full = 1) => {
        const n = Math.round(clamp(h / 6, 6, 26)), w = h * (0.17 + r() * 0.05) * full, half = (s, k, inn) => { const pts = []; for (let i = 0; i < n; i++) { const t = (i + 1) / n, o = w * (0.08 + 0.92 * t ** 0.82) * (0.74 + r() * 0.42) * k; pts.push(x + s * o * 0.5, y - h + h * 0.93 * (t - 0.42 / n), x + s * o, y - h + h * 0.93 * t + o * 0.16, x + s * o * inn, y - h + h * 0.93 * t - h * 0.006); } return pts; };
        shape([x - h * 0.012, y + 2, x - h * 0.01, y - h * 0.3, x + h * 0.01, y - h * 0.3, x + h * 0.012, y + 2], f);
        shape([x, y - h * 1.02, ...half(1, 1, 0.42), ...flip(half(-1, 1, 0.42))], f);
        if (lit) shape([x + toSun * w * 0.03, y - h * 0.97, ...half(toSun, 0.86, 0.5), x + toSun * w * 0.3, y - h * 0.1], lit);
    };

    // ---- the sky, and long flat clouds lit from below
    const paintSky = () => {
        const [sx, sy] = [X(SUN[0]), Y(SUN[1])];
        c.fillStyle = down(0, water, [[0, '#1d5470'], [0.26, '#3f7f93'], [0.5, '#8fb8b0'], [0.68, '#ecd9a8'], [0.84, '#fabd7c'], [1, '#f2936b']]); c.fillRect(0, 0, W, water + 2);
        c.fillStyle = glow(sx, sy, 300 * ky, [[0, 'rgba(255,244,200,.95)'], [0.16, 'rgba(255,230,168,.6)'], [0.5, 'rgba(255,214,150,.2)'], [1, 'rgba(255,214,150,0)']]); c.fillRect(0, 0, W, water + 2);
        oval(sx, sy, 31 * ky, 31 * ky, '#fff6d8');
    };
    const CLOUDS = [[150, 150, 250, 1, 3], [560, 118, 190, 0.8, 8], [1130, 190, 260, 1, 5], [330, 232, 300, 0.9, 12], [700, 262, 210, 0.7, 21], [40, 268, 180, 0.6, 30], [980, 96, 150, 0.6, 17]];
    const cloud = (x, y, w, k, seed) => { // a flat bottom, a heaped top, and streaks trailing off either end
        const r = dice(seed), tone = clamp((y - 80) / 190), top = tone < 0.5 ? '#f7ddb8' : '#ffd9a0', low = tone < 0.5 ? '#e9a88b' : '#f39a72', puffs = Array.from({ length: 9 }, (_, i) => { const t = (i + 0.5) / 9 - 0.5; return [t * w * 0.84, (0.25 - t * t) * 4 * (0.55 + r() * 0.6)]; });
        const streak = (dx, dy, l, h, f) => { c.fillStyle = f; c.beginPath(); c.moveTo(x + dx - l, y + dy); c.quadraticCurveTo(x + dx - l * 0.2, y + dy - h, x + dx + l, y + dy); c.quadraticCurveTo(x + dx + l * 0.2, y + dy + h, x + dx - l, y + dy); c.fill(); };
        streak(-w * 0.18, 5, w * 0.62, 4 * k, low); streak(w * 0.24, 9, w * 0.5, 3 * k, low);
        c.save(); c.beginPath(); c.rect(x - w, y - 90, w * 2, 92); c.clip();
        for (const [dx, h] of puffs) oval(x + dx, y + 1, w * 0.095 + h * 5, 25 * k * h + 3, top);
        for (const [dx, h] of puffs) oval(x + dx - w * 0.012, y + 3, w * 0.1 + h * 4, 13 * k * h + 2, low);
        c.restore(); streak(0, 1, w * 0.56, 3.4 * k, low);
        streak(-w * 0.4, -9 * k, w * 0.2, 2.2 * k, top); streak(w * 0.44, -14 * k, w * 0.16, 2 * k, top);
    };
    const paintClouds = () => { c.save(); c.translate(W / 2, water); c.scale(kx, ky); c.translate(-fx, -LINE); c.globalAlpha = 0.86; for (const [x, y, w, k, s] of CLOUDS) cloud(x, y, w, k, s); c.restore(); };

    // ---- everything between the sky and the water
    const MAIN = { rock: [[0, '#d98f72'], [0.6, '#b97d6d'], [1, '#a98079']], rockShade: '#41627c', rockSpur: '#64798a', snow: '#ffe6c2', snowShade: '#7f9fb9', snowSpur: '#e9c3ae' };
    const BACK = { rock: [[0, '#e2a283'], [1, '#c99384']], rockShade: '#6f8798', rockSpur: '#8f96a0', snow: '#ffe3c0', snowShade: '#9fb4c0', snowSpur: '#efc9b0' };
    const paintLand = () => {
        const sheet = (paint) => { c.save(); c.translate(W / 2, water); c.scale(kx, ky); c.translate(-fx, -LINE); paint(); c.restore(); };
        const haze = (top, f, a) => { c.fillStyle = down(Y(top), water, [[0, `rgba(${f},0)`], [1, `rgba(${f},${a})`]]); c.fillRect(0, Y(top), W, water - Y(top)); };
        sheet(() => { ridge(4, 372, 26, '#f0b28c'); ridge(9, 392, 22, '#d9a08a'); });
        sheet(() => { mountain({ seed: 31, x: 1140, y: 158, left: 300, right: 330, snow: 0.42, ink: BACK }); mountain({ seed: 12, x: 646, y: 214, left: 130, right: 260, snow: 0.36, ink: BACK }); mountain({ seed: 44, x: 236, y: 206, left: 330, right: 190, sunLeft: false, snow: 0.38, ink: BACK }); });
        haze(250, '248,190,140', 0.55);
        sheet(() => { mountain({ seed: 77, x: 862, y: 74, left: 340, right: 380, snow: 0.46, ink: MAIN }); mountain({ seed: 58, x: 42, y: 138, left: 300, right: 320, sunLeft: false, snow: 0.42, ink: MAIN }); });
        haze(270, '246,188,146', 0.62);
        // forest: rows of spruce coming down to the shore, paler the farther back they stand
        const [sx] = [X(SUN[0])], rows = [[388, 40, 26, '#7f9790', '#c5a78c', 1.3], [404, 34, 30, '#567f80', '#a3a287', 1.1], [418, 26, 34, '#33646a', '#7f8f79', 1], [430, 12, 38, '#1d4a53', '#5c7a68', 0.9]];
        rows.forEach(([y, hill, size, f, lit, gap], i) => {
            const r = dice(200 + i), rise = (q) => { const away = clamp(Math.abs(q - SUN[0] - 30) / 420); return y - hill * (away ** 1.3) * (0.7 + 0.5 * Math.sin(q * 0.012 + i * 2)) + (1 - away) * (LINE - y) * 0.8; };
            const pts = [-20, water + 3]; for (let s = -20; s <= W + 20; s += 14) pts.push(s, Math.min(water, Y(rise((s - W / 2) / kx + fx)))); pts.push(W + 20, water + 3); shape(pts, f);
            for (let s = -20; s < W + 20; s += size * u * gap * (0.16 + r() * 0.3)) { const q = (s - W / 2) / kx + fx, away = clamp(Math.abs(q - SUN[0] - 30) / 300); spruce(r, s, Math.min(water, Y(rise(q))) + 2, size * u * (0.55 + r() * 0.75) * (0.42 + 0.58 * away), f, r() > 0.25 ? lit : 0, s < sx ? 1 : -1); }
            if (i < 3) haze(330 + i * 18, '250,200,152', 0.42 - i * 0.07);
        });
        // a cabin with someone home
        const bx = X(CABIN), by = water, k = u * 1.05; c.save(); c.translate(bx, by); c.scale(k, k);
        shape([-15, 1, -15, -13, 15, -13, 15, 1], '#4b3029'); shape([-15, 1, -15, -13, -5, -13, -5, 1], '#6d4334'); shape([-19, -12, -10, -25, 14, -25, 20, -12], '#1a2f38'); shape([-19, -12, -10, -25, -5, -12], '#7d5a48'); shape([7, -24, 7, -31, 11, -31, 11, -24], '#33231f');
        for (const [a, w] of [[-12, 4], [0, 5], [8, 4]]) shape([a, -4, a, -9.500, a + w, -9.500, a + w, -4], '#ffd676'); c.restore();
        c.fillStyle = glow(bx, by - 7 * k, 40 * k, [[0, 'rgba(255,206,110,.5)'], [1, 'rgba(255,190,100,0)']]); c.fillRect(bx - 40 * k, by - 47 * k, 80 * k, 48 * k);
        // the light off the sun, over all of it
        c.fillStyle = glow(X(SUN[0]), Y(SUN[1]), 250 * ky, [[0, 'rgba(255,224,150,.5)'], [0.4, 'rgba(255,206,136,.2)'], [1, 'rgba(255,206,136,0)']]); c.fillRect(0, 0, W, water);
    };
    const CABIN = 694;

    // ---- the near bank, with the trees that frame the view
    const crest = (x) => { const t = x / W; return bank + (W < 700 ? 0.5 : 1) * (10 * Math.sin(t * 5 + 1.2) + 5 * Math.sin(t * 13)) - dog.lift * Math.exp(-(((x - dog.x) / dog.wide) ** 2)); };
    const FLOWERS = ['#f4a261', '#f7d488', '#8fa5e0', '#f28b7d', '#fdf0d5'];
    const fir = (seed, x, y, h, toSun) => { // near enough to see its boughs, each a frond with a ragged underside
        const r = dice(seed), n = 17, F = '#0f3038', LIT = '#2c5f58';
        shape([x - h * 0.013, y + 9, x - h * 0.002, y - h * 0.98, x + h * 0.002, y - h * 0.98, x + h * 0.013, y + 9], '#0c262d');
        for (let i = n; i > 0; i--) for (const s of [-1, 1]) {
            const t = (i - 0.35 + r() * 0.5) / n, w = h * 0.2 * t ** 0.8 * (0.72 + r() * 0.5), y0 = y - h + h * 0.97 * t, drop = h * (0.012 + 0.03 * t), root = y0 - h * 0.052, tip = [x + s * w, y0 + drop], teeth = 5;
            const under = []; for (let k = 0; k < teeth; k++) { const q = 1 - (k + 0.55) / teeth, e = 1 - (k + 1) / teeth; under.push(x + s * w * (q + 0.06), y0 + drop * q + h * (0.012 + 0.016 * r()) * (0.5 + t), x + s * w * e, y0 + drop * e * 0.7 + h * 0.002); }
            c.fillStyle = F; c.beginPath(); c.moveTo(x - s * h * 0.006, root - h * 0.012); c.quadraticCurveTo(x + s * w * 0.45, y0 - h * 0.012, ...tip); for (let k = 0; k < under.length; k += 2) c.lineTo(under[k], under[k + 1]); c.lineTo(x - s * h * 0.006, y0 + h * 0.012); c.fill();
            if (s === toSun) { c.fillStyle = LIT; c.beginPath(); c.moveTo(x + s * w * 0.16, root + h * 0.014); c.quadraticCurveTo(x + s * w * 0.5, y0 - h * 0.008, ...tip); c.quadraticCurveTo(x + s * w * 0.5, y0 + h * 0.008, x + s * w * 0.16, root + h * 0.014); c.fill(); }
        }
    };
    const paintBank = () => {
        const edge = [-10, H + 2]; for (let x = -10; x <= W + 10; x += 6) edge.push(x, crest(x)); edge.push(W + 10, H + 2);
        for (const [x, h, seed] of W < 700 ? [[-6 * u, 0.62, 71], [36 * u, 0.3, 72], [W + 2 * u, 0.44, 75]] : [[W * 0.008, 0.82, 71], [W * 0.008 + 84 * u, 0.52, 72], [W * 0.008 + 142 * u, 0.29, 73], [W - 4 * u, 0.66, 75], [W - 74 * u, 0.36, 76]]) fir(seed, x, crest(x) + 4, bank * h, x < W / 2 ? 1 : -1);
        shape(edge, down(bank - 30, H, [[0, '#17434a'], [0.3, '#0f3038'], [1, '#0a2027']]));
    };
    const seedGrass = () => { const r = dice(9), out = []; for (let x = -4; x < W + 4; x += 2.6 + r() * 4.5) { const tall = r() ** 2; out.push({ x, h: (6 + 17 * tall) * u, lean: (r() - 0.5) * 7 * u, p: r() * TAU, f: r() < 0.3 ? '#2b5b57' : r() < 0.4 ? '#8c8a63' : '#163f45', bloom: r() < 0.13 ? FLOWERS[Math.floor(r() * 5)] : 0, r: (1.5 + r() * 1.5) * u }); } return out; };
    const paintGrass = (t) => {
        c.lineCap = 'round';
        for (const g of grass) {
            const y = crest(g.x) + 3, sway = (Math.sin(t * 1.1 + g.x * 0.012 + g.p * 0.3) * 2.2 + Math.sin(t * 2.3 + g.p) * 0.7) * u * (g.h / (14 * u)), h = g.bloom ? g.h * 1.25 + 5 * u : g.h, x = g.x + g.lean + sway;
            c.strokeStyle = g.f; c.lineWidth = 1.5 * u; c.beginPath(); c.moveTo(g.x, y); c.quadraticCurveTo(g.x + g.lean * 0.2, y - h * 0.6, x, y - h); c.stroke();
            if (g.bloom) oval(x, y - h, g.r, g.r * 0.85, g.bloom);
        }
    };

    // ---- the husky, black and tan, 120 tall: she watches the sun go down, and looks round when she is patted
    const TAN = '#e2a765', COAT = '#26262f', CREAM = '#f7dcb4', RIM = '#f0a873';
    const drawDog = (t, joy) => {
        const wag = Math.sin(t * (joy > 0.1 ? 15 : 1.7)) * (0.07 + 0.22 * joy), look = joy > 0.4, dark = '#1b1a20', breath = 1 + Math.sin(t * 1.9) * 0.006;
        c.save(); c.translate(dog.x, dog.y); c.scale(dog.k, dog.k * breath);
        oval(8, 0, 46, 5, 'rgba(6,20,26,.45)');
        // a brush of a tail, curled up behind
        c.save(); c.translate(27, -8); c.rotate(wag); curve('M-6 8C10 10 30 4 32 -16C33 -30 24 -40 12 -38C20 -32 20 -22 14 -15C9 -9 0 -8 -6 -6Z', COAT); curve('M12 -38C24 -40 33 -30 32 -16C31 -10 29 -6 26 -2C27 -16 25 -30 12 -38Z', '#3a3944'); curve('M12 -38C20 -32 21 -25 18 -19C25 -23 26 -33 12 -38Z', CREAM); c.restore();
        // far foreleg, body, thigh, near foreleg
        curve('M-25 -36L-14 -36L-15 0L-29 0C-30 -4 -26 -6 -24 -6Z', '#b9803f');
        curve('M-6 -94C10 -88 18 -68 26 -46C35 -28 38 -8 31 0L-6 0L-12 -30C-28 -40 -28 -58 -22 -74Z', COAT);
        curve('M-22 -76C-31 -60 -30 -40 -17 -28L-7 -26C-5 -42 -8 -58 -10 -74Z', TAN); curve('M-23 -72C-31 -58 -30 -42 -20 -31C-18 -44 -18 -58 -16 -72Z', CREAM);
        curve('M-17 -38C-10 -42 -3 -38 -3 -30L-5 0L-20 0C-22 -4 -18 -6.5 -15 -7Z', TAN); curve('M-20 0C-22 -4 -18 -6.5 -14 -6.5L-6 -5L-5 0Z', CREAM);
        curve('M2 0C-2 -20 10 -34 22 -30C36 -24 38 -8 31 0Z', '#32313c'); curve('M-1 0C-2 -5 3 -7.5 9 -7.5C18 -7.5 23 -4 23 0Z', TAN);
        c.save(); c.translate(-6, -74); c.rotate(Math.sin(t * 0.55) * 0.035 + (look ? 0.13 * joy : 0));
        if (!look) { // in profile, nose to the sun
            c.translate(6, 74); shape([-21, -101, -17, -117, -8, -102], '#17171d');
            curve('M8 -80C11 -97 -2 -107 -14 -105C-22 -103.5 -26 -98 -28 -92L-41 -88.5C-46 -87 -46 -80 -43 -78C-36 -74 -27 -73 -20 -70C-8 -64 6 -66 8 -80Z', COAT);
            curve('M-45 -82C-42 -76 -33 -75 -23 -71C-12 -65 1 -68 3 -78C-4 -77 -9 -82 -13 -87C-18 -90 -24 -89 -29 -87C-35 -85 -41 -85 -45 -82Z', TAN); curve('M-45 -81C-42 -76 -33 -75 -23 -71C-18 -72 -18 -77 -24 -79C-31 -81 -39 -83 -45 -81Z', CREAM);
            shape([-13, -101, -5, -122, 5, -95], COAT); shape([-9, -103, -5, -116, 0, -99], '#c98a6a'); shape([-13, -101, -5, -122, -6, -115, -10.5, -102], RIM);
            oval(-43.5, -85.5, 3.4, 2.8, dark, -0.2); oval(-21, -99.5, 3.2, 1.9, TAN, -0.4); oval(-20.5, -93, 2.6, 2.9, dark); oval(-21.5, -94, 0.95, 0.95, '#fff');
            c.strokeStyle = dark; c.lineWidth = 1.2; c.stroke(new Path2D('M-43 -80C-37 -75.5 -30 -75.5 -26 -80.5'));
        } else {
            c.translate(0, 68);
            for (const s of [-1, 1]) { shape([s * 21, -76, s * 18, -107 + joy * 5, s * 2, -90], COAT); shape([s * 17.5, -82, s * 16, -100 + joy * 5, s * 7, -89], '#c98a6a'); }
            curve('M0 -95C17 -95 25 -83 24 -71C22 -58 11 -50 0 -50C-11 -50 -22 -58 -24 -71C-25 -83 -17 -95 0 -95Z', COAT);
            curve('M-23.5 -68C-18 -76 -10 -76 -5 -71C-3 -78 3 -78 5 -71C10 -76 18 -76 23.5 -68C21 -57 11 -50 0 -50C-11 -50 -21 -57 -23.5 -68Z', TAN); for (const s of [-1, 1]) oval(s * 8.5, -84, 3.6, 2.4, TAN, s * 0.4);
            curve('M-4 -56H4V-49A4 4 0 0 1 -4 -49Z', '#f0788a'); oval(0, -60, 9.5, 6.5, CREAM); curve('M-4.5 -66C-4.5 -68.5 4.5 -68.5 4.5 -66C4.5 -63 1.5 -61.5 0 -61.5C-1.5 -61.5 -4.5 -63 -4.5 -66Z', dark);
            c.strokeStyle = dark; c.lineWidth = 1.3; c.stroke(new Path2D('M-5 -57.5C-3 -55.5 -.5 -56 0 -59C.5 -56 3 -55.5 5 -57.5'));
            for (const s of [-1, 1]) if (joy > 0.9) { c.lineWidth = 1.8; c.beginPath(); c.arc(s * 10, -72, 3, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); } else { oval(s * 10, -73, 3, 3, dark); oval(s * 10 + 1, -74.2, 1, 1, '#fff'); }
        }
        c.restore(); c.restore();
    };

    // ---- the lake: what stands above it, upside down, pulled about more the nearer it is
    let glints = [], ripples = [];
    const paintLake = (t) => {
        const deep = bank + 40 - water, from = water * dpr, squash = Math.max(0.5, deep / (water * 0.92));
        for (let y = 0; y < deep;) {
            const n = y / deep, h = 1 + n * 2.4, wave = (Math.sin(y * 0.5 / (0.35 + n) - t * 1.5) + 0.5 * Math.sin(y * 0.23 + t * 0.9)) * (0.4 + n * 5) * u, up = y / squash;
            c.drawImage(view, 0, Math.max(0, from - (up + h / squash) * dpr), view.width, h / squash * dpr, wave - 8 * u, water + y, W + 16 * u, h + 0.6); y += h;
        }
        c.fillStyle = down(water, bank + 40, [[0, 'rgba(30,86,104,.12)'], [0.4, 'rgba(24,78,98,.36)'], [1, 'rgba(14,56,74,.78)']]); c.fillRect(0, water, W, deep);
        const lens = (x, y, l, h) => { c.beginPath(); c.moveTo(x - l, y); c.quadraticCurveTo(x, y - h, x + l, y); c.quadraticCurveTo(x, y + h, x - l, y); c.fill(); };
        for (const g of ripples) { c.fillStyle = g.f; c.globalAlpha = 0.16 + 0.16 * Math.sin(t * g.v + g.p); lens(((g.x * W + t * 5 * g.v + 200) % (W + 400)) - 200, water + g.n * deep, g.l * u * (0.3 + g.n), 1.3 * u * (0.4 + g.n)); }
        const sx = X(SUN[0]); c.save(); c.translate(sx, water); c.scale(0.34, 1); c.fillStyle = glow(0, 0, deep * 1.15, [[0, 'rgba(255,226,150,.75)'], [0.5, 'rgba(255,206,132,.3)'], [1, 'rgba(255,196,120,0)']]); c.fillRect(-deep * 1.2, 0, deep * 2.4, deep); c.restore(); c.fillStyle = '#ffedb8';
        for (const g of glints) { const a = Math.sin(t * g.v + g.p); if (a < -0.25) continue; c.globalAlpha = clamp(0.35 + a * 0.6) * (1 - g.n * 0.45); lens(sx + g.x * (10 + g.n * 95) * u, water + g.n * deep, g.l * u * (0.35 + g.n) * (0.7 + 0.3 * a), 1.5 * u * (0.5 + g.n)); }
        c.globalAlpha = 1; c.fillStyle = 'rgba(255,222,170,.55)'; c.fillRect(0, water - 0.6, W, 1.2);
    };
    const birds = (t) => { c.strokeStyle = '#2d5063'; c.lineCap = 'round'; const s = ky; for (const [i, [dx, dy]] of [[0, 0], [-17, 6], [-34, 13], [15, 8], [31, 15]].entries()) { const x = X(540 + ((t * 3) % 520)) + dx * s, y = Y(186 - ((t * 3) % 520) * 0.05) + dy * s, f = Math.sin(t * 5 + i * 1.1) * 2.6; c.lineWidth = 1.5 * s; c.beginPath(); c.moveTo(x - 6 * s, y - f * s); c.quadraticCurveTo(x - 2 * s, y - 2.4 * s, x, y); c.quadraticCurveTo(x + 2 * s, y - 2.4 * s, x + 6 * s, y - f * s); c.stroke(); } };
    const smoke = (t) => { for (let i = 0; i < 9; i++) { const a = (i / 9 + t * 0.045) % 1; c.globalAlpha = 0.34 * (1 - a) * ss(0, 0.12, a); oval(X(CABIN) + (9.500 + a * 20 + Math.sin(a * 7 + t * 0.4) * 3) * u, water - (33 + a * 52) * u, (2 + a * 8) * u, (2 + a * 5) * u, '#fbe6d0'); } c.globalAlpha = 1; };
    const mist = (t) => { for (const [x, y, w, v] of [[250, 424, 260, 1], [700, 421, 330, -0.7], [1080, 425, 280, 0.8]]) { const q = X(x + Math.sin(t * 0.05 * v + x) * 60), z = w * kx; c.save(); c.translate(q, Y(y)); c.scale(1, 0.045); c.fillStyle = glow(0, 0, z, [[0, 'rgba(255,232,204,.6)'], [1, 'rgba(255,226,196,0)']]); c.fillRect(-z, -z, z * 2, z * 2); c.restore(); } };

    // ---- one frame
    let clock = 0, petAt = -9;
    const draw = () => {
        const t = clock, since = t - petAt, joy = ss(0, 0.35, since) * (1 - ss(2.6, 3.2, since)), drift = Math.sin(t * 0.012) * (spare - 2);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        // the clouds creep, so the view is put together twice a second; the lake mirrors that copy, as a canvas drawn onto itself is slow
        if (!(Math.abs(t - viewAt) < 0.5)) { viewAt = t; const v = view.getContext('2d'); v.setTransform(1, 0, 0, 1, 0, 0); v.drawImage(sky, 0, 0); v.drawImage(clouds, Math.round((drift - spare) * dpr * 4) / 4, 0); v.drawImage(land, 0, 0); }
        c.drawImage(view, 0, 0, W, H); birds(t); smoke(t); mist(t);
        paintLake(t); c.drawImage(front, 0, 0, W, H); paintGrass(t); drawDog(t, joy);
        hero.dataset.petting = joy > 0.05;
    };

    // ---- fitting it to the screen: the bank rises to meet the words, and the lake lies between it and the hills
    const fit = () => {
        W = hero.clientWidth; H = hero.clientHeight; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        bank = words.offsetTop - 6; water = bank * 0.755; ky = water / LINE; kx = Math.max(W / 1280, ky * 0.64); u = clamp(ky, 0.62, 1.7); spare = Math.ceil(46 * kx);
        const half = W / 2 / kx; fx = half * 2 >= 1279 ? 640 : clamp(640, half, 1280 - half);
        const k = clamp(bank * 0.0018, 0.66, 1.6); dog = { k, x: W < 700 ? W * 0.72 : W * 0.755, wide: 100 * k, lift: 22 * k }; dog.y = crest(dog.x) + 5 * k;
        dogButton.style.cssText = `left:${dog.x - 46 * k}px;top:${dog.y - 120 * k}px;width:${100 * k}px;height:${124 * k}px`;
        const r = dice(3); glints = Array.from({ length: 210 }, () => ({ n: r() ** 1.2, x: (r() + r() + r() - 1.5) * 0.95, l: 6 + r() * 20, v: 0.8 + r() * 1.8, p: r() * TAU })); ripples = Array.from({ length: 90 }, () => ({ n: 0.06 + 0.94 * r(), x: r() * 1.4, l: 14 + r() * 60, v: 0.3 + r() * 0.8, p: r() * TAU, f: r() < 0.5 ? '#f6cf9f' : '#0f4a60' })); grass = seedGrass();
        sky = layer(paintSky); clouds = layer(paintClouds, spare); land = layer(paintLand); view = layer(() => {}); viewAt = NaN; front = layer(paintBank); draw();
    };

    // ---- running: thirty frames a second, and none when it is paused, hidden or not wanted
    let held = false, last = 0, frame = 0;
    const running = () => !held && !still.matches && !document.hidden;
    const tick = (now) => { frame = 0; if (!running()) return; if (now - last >= 31) { clock += Math.min(0.1, (now - last) / 1000); last = now; draw(); } frame = requestAnimationFrame(tick); };
    const wake = () => { if (!frame && running()) { last = performance.now(); frame = requestAnimationFrame(tick); } };
    document.addEventListener('visibilitychange', wake); still.addEventListener('change', () => { pause.hidden = still.matches; wake(); });
    pause.hidden = still.matches;
    pause.addEventListener('click', () => { held = !held; hero.classList.toggle('paused', held); pause.setAttribute('aria-label', held ? 'Play the animation' : 'Pause the animation'); wake(); });
    dogButton.addEventListener('click', () => {
        petAt = clock; if (!running()) { petAt = clock - 1; draw(); setTimeout(() => { petAt = -9; if (!running()) draw(); }, 1600); } // held still, she looks round and back
        for (let i = 0; i < 4 && !still.matches; i++) { const h = document.createElement('i'); h.className = 'heart'; h.textContent = '♥'; dogButton.append(h); h.animate([{ transform: 'scale(.3)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: `translate(${(Math.random() - 0.4) * 260}%, ${-160 - Math.random() * 200}%) scale(${0.7 + Math.random() * 0.6})`, opacity: 0 }], { duration: 1500 + Math.random() * 600, delay: i * 110, easing: 'ease-out', fill: 'both' }).onfinish = () => h.remove(); }
    });

    let was = ''; const refit = () => { const now = [hero.clientWidth, hero.clientHeight, words.offsetTop, devicePixelRatio].join(); if (now !== was) { was = now; fit(); } };
    new ResizeObserver(refit).observe(hero); new ResizeObserver(refit).observe(words); refit(); wake();
})();
