// The home page's picture: a mountain lake under the visitor's own hour, drawn in code as flat shapes, so it is sharp at any size
// and there is nothing to download. What holds still (sky, land, bank) is painted once per size and again as the light changes;
// each frame lays those down, mirrors them into the water in thin strips, and draws the few things that move.
// Add ?hour=21.5 to the address to see another time of day.
(() => {
    const hero = document.querySelector('.hero'), words = document.querySelector('.words'), canvas = document.querySelector('.view'), pause = document.querySelector('.pause');
    const main = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
    const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
    const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
    const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

    // The land is laid out on a sheet 1280 wide with the waterline at 430. X and Y put a point of it on the screen; u is the
    // size of things that must not stretch, such as trees.
    const LINE = 430, GAP = 452; // the gap in the hills, where the sun and moon rise and set
    let W, H, dpr, spare, water, bank, kx, ky, fx, u, sky, clouds, land, view, viewAt, front, grass, stars, flies, P, body, c = main;
    const X = (x) => W / 2 + (x - fx) * kx, Y = (y) => water - (LINE - y) * ky;

    // ---- the pen
    const shape = (pts, f) => { c.fillStyle = f; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.fill(); };
    const oval = (x, y, rx, ry, f, turn = 0) => { c.fillStyle = f; c.beginPath(); c.ellipse(x, y, rx, ry, turn, 0, TAU); c.fill(); };
    const down = (y0, y1, stops) => { const g = c.createLinearGradient(0, y0, 0, y1); for (const [at, f] of stops) g.addColorStop(at, f); return g; };
    const glow = (x, y, r, stops) => { const g = c.createRadialGradient(x, y, 0, x, y, r); for (const [at, f] of stops) g.addColorStop(at, f); return g; };
    const layer = (paint, spare = 0, s = document.createElement('canvas')) => { s.width = canvas.width + 2 * spare * dpr; s.height = canvas.height; c = s.getContext('2d'); c.scale(dpr, dpr); c.translate(spare, 0); paint(); c = main; return s; };
    const thin = (f, a) => f.slice(0, 7) + Math.round(clamp(a) * 255).toString(16).padStart(2, '0'); // a colour, see-through

    // a crooked line from one point to another; it wanders most in the middle
    const crooked = (r, x0, y0, x1, y1, n, amp) => { const out = [x0, y0]; for (let i = 1; i < n; i++) { const t = i / n, w = amp * Math.min(1, 4 * t * (1 - t) + 0.25); out.push(lerp(x0, x1, t) + (r() - 0.5) * w * 2, lerp(y0, y1, t) + (r() - 0.5) * w * 0.7); } out.push(x1, y1); return out; };
    const flip = (pts) => { const out = []; for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]); return out; };

    // ---- the light, one set of colours for each time of day; an ink is [rock down the mountain, its shade, its spurs, snow, its shade, its spurs]
    const LIGHT = {
        night: {
            sky: ['#0a1730', '#10244a', '#193560', '#274a76', '#365c84', '#47708f'], glow: ['#e8f1ff', '#a9c4e8', '#7fa3d0'], shine: [0.5, 0.26, 0.1], disc: '#f6f4e6', clouds: ['#33507c', '#26406a', '#3d5c86', '#2e4b74'], cloudy: 0.7, ridges: ['#30527a', '#264568'],
            main: [['#3a547c', '#304a70', '#2c4869'], '#162a4c', '#20365a', '#b9cdea', '#4d6a9a', '#8099c4'], back: [['#3f5c84', '#3b5980', '#375578'], '#243f66', '#2e4a72', '#a9bfdf', '#52709d', '#7d97bf'], haze: ['#3d628c', '#35597f', '#3c6186'], thick: [0.45, 0.42, 0.28],
            wood: [['#2b4b6c', '#42648a'], ['#1f3b5a', '#34557a'], ['#142b46', '#274767'], ['#0c1e34', '#1b3854']], sheen: '#a9c8f0', sheenA: 0.16, cabin: ['#221c26', '#2e242b', '#0b1524', '#35303a', '#17131b'], pane: '#ffce63', lamp: 0.55,
            fir: ['#071525', '#15304a', '#050f1c'], bank: ['#0d2338', '#081828', '#050f1a'], grass: ['#17334b', '#334459', '#0d2134'], bloom: ['#5f5a70', '#77798a', '#4e62a0', '#6a5570', '#8d97ab'],
            lake: ['#122b4c', '#0f2646', '#08172c'], deep: [0.1, 0.36, 0.78], ripple: ['#8fb0dc', '#0a1d3a'], path: '#b9d2f5', pathA: 0.5, glint: '#e6effc', shore: '#9fbce0', shoreA: 0.4, bird: '#0c1e34', birds: 0, smoke: '#8fa5c4', mist: '#8fb0d8', mistA: 0.35, stars: 1, flies: 1,
        },
        dusk: {
            sky: ['#152c52', '#2c4673', '#56628f', '#97799a', '#d98b8a', '#f0a07e'], glow: ['#ffb98c', '#f7a58c', '#d88f9a'], shine: [0.55, 0.35, 0.14], disc: '#fff0d0', clouds: ['#8a83a8', '#c77f8e', '#b58aa0', '#e08a80'], cloudy: 0.8, ridges: ['#b57f8c', '#8d7390'],
            main: [['#8f7690', '#76688a', '#6b6787'], '#2f4268', '#4a5578', '#d3c2d3', '#6578a4', '#a797b5'], back: [['#a0839a', '#967f98', '#8c7a96'], '#535f86', '#6e7093', '#d9c3cf', '#8088ac', '#b5a2ba'], haze: ['#c48a95', '#a87f98', '#9c7f98'], thick: [0.5, 0.5, 0.34],
            wood: [['#596685', '#7d7790'], ['#3c5072', '#5f6380'], ['#253d5a', '#46526c'], ['#162c44', '#324459']], sheen: '#ffb08c', sheenA: 0.25, cabin: ['#33262f', '#4a323a', '#141f30', '#574048', '#231b24'], pane: '#ffd070', lamp: 0.48,
            fir: ['#0e2136', '#274258', '#0b1a2b'], bank: ['#14304a', '#0d2135', '#081624'], grass: ['#23415a', '#5f6070', '#122c42'], bloom: ['#b8786a', '#b8a088', '#6f7cb0', '#b06d74', '#bdb2b8'],
            lake: ['#23406a', '#1c3560', '#10233f'], deep: [0.12, 0.4, 0.8], ripple: ['#e0a49c', '#16305a'], path: '#ffb894', pathA: 0.4, glint: '#ffd2b0', shore: '#e8b0a8', shoreA: 0.45, bird: '#1f3152', birds: 0.4, smoke: '#cdb4c4', mist: '#d0a8bc', mistA: 0.45, stars: 0.35, flies: 0.8,
        },
        sunrise: {
            sky: ['#33577f', '#6f8db3', '#b3aec6', '#efc0bf', '#fbd3ad', '#ffe2ac'], glow: ['#fffbe0', '#ffeab8', '#ffdcc0'], shine: [0.95, 0.6, 0.22], disc: '#fffbe6', clouds: ['#fbe3e0', '#e6a9b4', '#ffe6cf', '#f2a99f'], cloudy: 0.86, ridges: ['#f3c2b4', '#d3a9b4'],
            main: [['#d99a94', '#b98a96', '#a58fa3'], '#56668c', '#7a80a0', '#ffe9e0', '#98a6ca', '#ecc8cc'], back: [['#e2b0a6', '#d5a9a9', '#c9a3ac'], '#8590b0', '#a5a3b8', '#ffeae2', '#b1bbd8', '#f0d0d2'], haze: ['#f7cfc0', '#f3c9c4', '#fadccc'], thick: [0.6, 0.66, 0.5],
            wood: [['#9aa0a8', '#d3b3a8'], ['#6f8594', '#b5a39f'], ['#456476', '#8a8d8f'], ['#2a4a5e', '#66797d']], sheen: '#ffecc0', sheenA: 0.5, cabin: ['#54373a', '#7a4d48', '#263a4c', '#8f6a62', '#3b2a30'], pane: '#ffdf95', lamp: 0.3,
            fir: ['#17344a', '#47697a', '#122a3d'], bank: ['#234a5c', '#153244', '#0b1f2d'], grass: ['#376474', '#9c938a', '#1d4356'], bloom: ['#f4a584', '#f8d9a0', '#98a6e0', '#f09a98', '#fdf0e4'],
            lake: ['#4a6c92', '#35587f', '#1f3f5f'], deep: [0.1, 0.34, 0.76], ripple: ['#ffe0d0', '#2e5478'], path: '#fff0c0', pathA: 0.7, glint: '#fff6d8', shore: '#fff0e4', shoreA: 0.6, bird: '#46597c', birds: 1, smoke: '#fff0ea', mist: '#fff1ea', mistA: 0.95, stars: 0, flies: 0,
        },
        day: {
            sky: ['#1e6091', '#3f8bb8', '#74b3d2', '#a5d0e0', '#cbe5e8', '#e3f0e6'], glow: ['#ffffff', '#fff8dc', '#fdf6dc'], shine: [0.9, 0.4, 0.12], disc: '#fffdf0', clouds: ['#ffffff', '#d3e2ec', '#ffffff', '#dbe8ee'], cloudy: 0.92, ridges: ['#a9c9d8', '#8fb6c8'],
            main: [['#a39a94', '#8f8f8e', '#8d989a'], '#4d6b80', '#6e8492', '#ffffff', '#9dc0dc', '#dcebf5'], back: [['#b3b3b1', '#aeb3b4', '#a9b4b8'], '#7c9aac', '#98aeba', '#fbfdff', '#b3cfe2', '#dfecf4'], haze: ['#cfe4ea', '#c4dfe4', '#cfe6e0'], thick: [0.5, 0.45, 0.3],
            wood: [['#7fa898', '#a9c3a0'], ['#55907c', '#8fb583'], ['#347360', '#6ba070'], ['#1f5a4c', '#4c8a5c']], sheen: '#fffbe6', sheenA: 0.12, cabin: ['#7a4a35', '#9a6244', '#3a4a50', '#b08461', '#5a3d33'], pane: '#cfe3e4', lamp: 0,
            fir: ['#143f3a', '#3f7d5a', '#123531'], bank: ['#23604f', '#144239', '#0c2a29'], grass: ['#3f8a63', '#a9b264', '#1e5a4a'], bloom: ['#ff9a52', '#ffd861', '#8fa0f0', '#f5776b', '#fff8e8'],
            lake: ['#2b7f9e', '#1f7090', '#145571'], deep: [0.1, 0.34, 0.74], ripple: ['#e8f6f8', '#1b6484'], path: '#ffffff', pathA: 0.22, glint: '#ffffff', shore: '#f2fbfa', shoreA: 0.5, bird: '#31536a', birds: 1, smoke: '#ffffff', mist: '#ffffff', mistA: 0.25, stars: 0, flies: 0,
        },
        sunset: {
            sky: ['#1d5470', '#3f7f93', '#8fb8b0', '#ecd9a8', '#fabd7c', '#f2936b'], glow: ['#fff4c8', '#ffe6a8', '#ffd696'], shine: [0.95, 0.6, 0.2], disc: '#fff6d8', clouds: ['#f7ddb8', '#e9a88b', '#ffd9a0', '#f39a72'], cloudy: 0.86, ridges: ['#f0b28c', '#d9a08a'],
            main: [['#d98f72', '#b97d6d', '#a98079'], '#41627c', '#64798a', '#ffe6c2', '#7f9fb9', '#e9c3ae'], back: [['#e2a283', '#d39a83', '#c99384'], '#6f8798', '#8f96a0', '#ffe3c0', '#9fb4c0', '#efc9b0'], haze: ['#f8be8c', '#f6bc92', '#fac898'], thick: [0.55, 0.62, 0.42],
            wood: [['#7f9790', '#c5a78c'], ['#567f80', '#a3a287'], ['#33646a', '#7f8f79'], ['#1d4a53', '#5c7a68']], sheen: '#ffe096', sheenA: 0.5, cabin: ['#4b3029', '#6d4334', '#1a2f38', '#7d5a48', '#33231f'], pane: '#ffd676', lamp: 0.5,
            fir: ['#0f3038', '#2c5f58', '#0c262d'], bank: ['#17434a', '#0f3038', '#0a2027'], grass: ['#2b5b57', '#8c8a63', '#163f45'], bloom: ['#f4a261', '#f7d488', '#8fa5e0', '#f28b7d', '#fdf0d5'],
            lake: ['#1e5668', '#184e62', '#0e384a'], deep: [0.12, 0.36, 0.78], ripple: ['#f6cf9f', '#0f4a60'], path: '#ffe296', pathA: 0.75, glint: '#ffedb8', shore: '#ffdeaa', shoreA: 0.55, bird: '#2d5063', birds: 1, smoke: '#fbe6d0', mist: '#ffe8cc', mistA: 0.6, stars: 0, flies: 0,
        },
    };
    // blending two of them, colour by colour, in Oklab so that orange turns to blue without going through mud
    const toLab = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }), l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; };
    const toHex = ([L, a, b]) => { const l = (L + 0.3963 * a + 0.2158 * b) ** 3, m = (L - 0.1056 * a - 0.0639 * b) ** 3, s = (L - 0.0895 * a - 1.2915 * b) ** 3; return `#${[4.0767 * l - 3.3077 * m + 0.231 * s, -1.2684 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s].map((v) => Math.round(255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('')}`; };
    const blend = (a, b, t) => { if (typeof a === 'number') return lerp(a, b, t); if (typeof a === 'string') { const p = toLab(a), q = toLab(b); return toHex(p.map((v, i) => lerp(v, q[i], t))); } if (Array.isArray(a)) return a.map((v, i) => blend(v, b[i], t)); return Object.fromEntries(Object.keys(a).map((k) => [k, blend(a[k], b[k], t)])); };

    // ---- the hour. Nobody is asked where they are: the length of the day is worked out for 35 degrees from the equator, on the
    // side of it that their clock's summer time suggests, which is within half an hour or so for most visitors
    const daylight = (d) => { const jan = -new Date(d.getFullYear(), 0, 1).getTimezoneOffset() / 60, jul = -new Date(d.getFullYear(), 6, 1).getTimezoneOffset() / 60, day = (d - new Date(d.getFullYear(), 0, 1)) / 864e5, tilt = -0.409 * Math.cos(TAU * (day + 10) / 365) * (jan > jul ? -1 : 1), half = Math.acos(-0.7 * Math.tan(tilt)) * 12 / Math.PI, noon = 12.3 - d.getTimezoneOffset() / 60 - Math.min(jan, jul); return [noon - half, noon + half]; };
    const asked = parseFloat(new URLSearchParams(location.search).get('hour'));
    const SAY = { night: 'at night', dusk: 'at twilight', sunrise: 'at sunrise', day: 'by day', sunset: 'at sunset' };
    const setLight = () => {
        const now = new Date(), [rise, set] = daylight(now), hour = Number.isFinite(asked) ? ((asked % 24) + 24) % 24 : now.getHours() + now.getMinutes() / 60;
        const keys = [[set - 25.5 + 3, 'night'], [rise - 1.7, 'night'], [rise - 0.6, 'dusk'], [rise + 0.35, 'sunrise'], [rise + 1.1, 'sunrise'], [rise + 2.2, 'day'], [set - 2.4, 'day'], [set - 0.9, 'sunset'], [set - 0.15, 'sunset'], [set + 0.55, 'dusk'], [set + 1.5, 'night'], [48, 'night']];
        let i = 0; while (i < keys.length - 2 && hour >= keys[i + 1][0]) i++;
        const [from, a] = keys[i], [to, b] = keys[i + 1], t = a === b ? 0 : ss(from, to, hour);
        P = blend(LIGHT[a], LIGHT[b], t);
        // the sun is up from rise to set, the moon through the dark; both come out of the gap, climb over the lake and go back
        const up = Math.sin(Math.PI * (hour - rise) / (set - rise)), dark = 24 - set + rise - 1.8, since = (hour - set - 0.9 + 48) % 24, moon = since < dark, high = moon ? Math.sin(Math.PI * since / dark) : up;
        body = { moon, high: clamp(high), x: GAP + 293 * clamp(high), y: moon ? 380 - 262 * high : 372 - 254 * Math.max(-0.12, up) };
        canvas.setAttribute('aria-label', `A mountain lake ${SAY[t < 0.5 ? a : b]}, with snowy peaks and a cabin on the far shore`);
        document.querySelector('meta[name="theme-color"]').content = P.sky[0];
    };

    // ---- mountains. One is a lit body with its far side in shade, spurs that catch or lose the light, and snow over the top
    const mountain = ({ seed, x, y, left, right, sunLeft = true, snow = 0.5, ink: [rock, rockShade, rockSpur, white, whiteShade, whiteSpur] }) => {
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
        c.save(); cut(body); paint(down(y, LINE, [[0, rock[0]], [0.6, rock[1]], [1, rock[2]]]), rockShade, rockSpur);
        // the snow reaches down in fingers, lower on the shaded side
        const edge = []; for (let t = 0, tip = false; t < 1.06; t += tip ? 0.012 + r() * 0.02 : 0.016 + r() * 0.045, tip = !tip) { const q = x - left + (left + right) * t, far = (q - x) * lean > 0 ? 0.13 : 0; edge.push(q, y + h * (snow + far + (tip ? 0.03 + 0.24 * r() ** 1.6 : -0.07 * r()))); }
        c.save(); cut([x - left, y - 40, ...edge, x + right, y - 40]); paint(white, whiteShade, whiteSpur); c.restore();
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
        const sx = X(body.x), sy = Y(Math.min(body.y, 372)), r = (body.moon ? 23 : 31) * ky;
        c.fillStyle = down(0, water, [0, 0.26, 0.5, 0.68, 0.84, 1].map((at, i) => [at, P.sky[i]])); c.fillRect(0, 0, W, water + 2);
        c.fillStyle = glow(sx, sy, 300 * ky, [[0, thin(P.glow[0], P.shine[0])], [0.16, thin(P.glow[1], P.shine[1])], [0.5, thin(P.glow[2], P.shine[2])], [1, thin(P.glow[2], 0)]]); c.fillRect(0, 0, W, water + 2);
        c.fillStyle = down(0, 110, [[0, thin(P.sky[0], 0.85)], [0.42, thin(P.sky[0], 0.82)], [1, thin(P.sky[0], 0)]]); c.fillRect(0, 0, W, 110); // the menu needs a deep sky behind it
        oval(sx, Y(body.y), r, r, P.disc);
        if (body.moon) for (const [x, y, k] of [[-0.3, -0.25, 0.26], [0.28, 0.1, 0.32], [-0.2, 0.42, 0.2], [0.35, -0.45, 0.14]]) oval(sx + x * r, Y(body.y) + y * r, k * r, k * r * 0.9, '#d9dbd3');
    };
    const paintStars = (t) => { if (P.stars < 0.02) return; c.fillStyle = '#f2f6ff'; for (const s of stars) { c.globalAlpha = P.stars * s.a * (0.72 + 0.28 * Math.sin(t * s.v + s.p)); c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.fill(); } c.globalAlpha = 1; };
    const CLOUDS = [[150, 150, 250, 1, 3], [560, 118, 190, 0.8, 8], [1130, 190, 260, 1, 5], [330, 232, 300, 0.9, 12], [700, 262, 210, 0.7, 21], [40, 268, 180, 0.6, 30], [980, 96, 150, 0.6, 17]];
    const cloud = (x, y, w, k, seed) => { // a flat bottom, a heaped top, and streaks trailing off either end
        const r = dice(seed), tone = clamp((y - 80) / 190), top = P.clouds[tone < 0.5 ? 0 : 2], low = P.clouds[tone < 0.5 ? 1 : 3], puffs = Array.from({ length: 9 }, (_, i) => { const t = (i + 0.5) / 9 - 0.5; return [t * w * 0.84, (0.25 - t * t) * 4 * (0.55 + r() * 0.6)]; });
        const streak = (dx, dy, l, h, f) => { c.fillStyle = f; c.beginPath(); c.moveTo(x + dx - l, y + dy); c.quadraticCurveTo(x + dx - l * 0.2, y + dy - h, x + dx + l, y + dy); c.quadraticCurveTo(x + dx + l * 0.2, y + dy + h, x + dx - l, y + dy); c.fill(); };
        streak(-w * 0.18, 5, w * 0.62, 4 * k, low); streak(w * 0.24, 9, w * 0.5, 3 * k, low);
        c.save(); c.beginPath(); c.rect(x - w, y - 90, w * 2, 92); c.clip();
        for (const [dx, h] of puffs) oval(x + dx, y + 1, w * 0.095 + h * 5, 25 * k * h + 3, top);
        for (const [dx, h] of puffs) oval(x + dx - w * 0.012, y + 3, w * 0.1 + h * 4, 13 * k * h + 2, low);
        c.restore(); streak(0, 1, w * 0.56, 3.4 * k, low);
        streak(-w * 0.4, -9 * k, w * 0.2, 2.2 * k, top); streak(w * 0.44, -14 * k, w * 0.16, 2 * k, top);
    };
    const paintClouds = () => { c.save(); c.translate(W / 2, water); c.scale(kx, ky); c.translate(-fx, -LINE); c.globalAlpha = P.cloudy; for (const [x, y, w, k, s] of CLOUDS) cloud(x, y, w, k, s); c.restore(); };

    // ---- everything between the sky and the water
    const paintLand = () => {
        const sheet = (paint) => { c.save(); c.translate(W / 2, water); c.scale(kx, ky); c.translate(-fx, -LINE); paint(); c.restore(); };
        const haze = (top, f, a) => { c.fillStyle = down(Y(top), water, [[0, thin(f, 0)], [1, thin(f, a)]]); c.fillRect(0, Y(top), W, water - Y(top)); };
        sheet(() => { ridge(4, 372, 26, P.ridges[0]); ridge(9, 392, 22, P.ridges[1]); });
        sheet(() => { mountain({ seed: 31, x: 1140, y: 158, left: 300, right: 330, snow: 0.42, ink: P.back }); mountain({ seed: 12, x: 646, y: 214, left: 130, right: 260, snow: 0.36, ink: P.back }); mountain({ seed: 44, x: 236, y: 206, left: 330, right: 190, sunLeft: false, snow: 0.38, ink: P.back }); });
        haze(250, P.haze[0], P.thick[0]);
        sheet(() => { mountain({ seed: 77, x: 862, y: 74, left: 340, right: 380, snow: 0.46, ink: P.main }); mountain({ seed: 58, x: 42, y: 138, left: 300, right: 320, sunLeft: false, snow: 0.42, ink: P.main }); });
        haze(270, P.haze[1], P.thick[1]);
        // forest: rows of spruce coming down to the shore, paler the farther back they stand
        const sx = X(GAP), rows = [[388, 40, 26, 1.3], [404, 34, 30, 1.1], [418, 26, 34, 1], [430, 12, 38, 0.9]];
        rows.forEach(([y, hill, size, gap], i) => {
            const [f, lit] = P.wood[i], r = dice(200 + i), rise = (q) => { const away = clamp(Math.abs(q - GAP - 30) / 420); return y - hill * (away ** 1.3) * (0.7 + 0.5 * Math.sin(q * 0.012 + i * 2)) + (1 - away) * (LINE - y) * 0.8; };
            const pts = [-20, water + 3]; for (let s = -20; s <= W + 20; s += 14) pts.push(s, Math.min(water, Y(rise((s - W / 2) / kx + fx)))); pts.push(W + 20, water + 3); shape(pts, f);
            for (let s = -20; s < W + 20; s += size * u * gap * (0.16 + r() * 0.3)) { const q = (s - W / 2) / kx + fx, away = clamp(Math.abs(q - GAP - 30) / 300); spruce(r, s, Math.min(water, Y(rise(q))) + 2, size * u * (0.55 + r() * 0.75) * (0.42 + 0.58 * away), f, r() > 0.25 ? lit : 0, s < sx ? 1 : -1); }
            if (i < 3) haze(330 + i * 18, P.haze[2], P.thick[2] * (1 - i / 6));
        });
        // a cabin with someone home
        const bx = X(CABIN), by = water, k = u * 1.05; c.save(); c.translate(bx, by); c.scale(k, k);
        shape([-15, 1, -15, -13, 15, -13, 15, 1], P.cabin[0]); shape([-15, 1, -15, -13, -5, -13, -5, 1], P.cabin[1]); shape([-19, -12, -10, -25, 14, -25, 20, -12], P.cabin[2]); shape([-19, -12, -10, -25, -5, -12], P.cabin[3]); shape([7, -24, 7, -31, 11, -31, 11, -24], P.cabin[4]);
        for (const [a, w] of [[-12, 4], [0, 5], [8, 4]]) shape([a, -4, a, -9.500, a + w, -9.500, a + w, -4], P.pane); c.restore();
        c.fillStyle = glow(bx, by - 7 * k, 40 * k, [[0, thin('#ffce6e', P.lamp)], [1, '#ffbe6400']]); c.fillRect(bx - 40 * k, by - 47 * k, 80 * k, 48 * k);
        // the light off the sun or moon, over all of it
        c.fillStyle = glow(X(body.x), Y(Math.min(body.y, 372)), 250 * ky, [[0, thin(P.sheen, P.sheenA)], [0.4, thin(P.sheen, P.sheenA * 0.38)], [1, thin(P.sheen, 0)]]); c.fillRect(0, 0, W, water);
    };
    const CABIN = 694;

    // ---- the near bank, with the trees that frame the view
    const crest = (x) => { const t = x / W; return bank + (W < 700 ? 0.5 : 1) * (10 * Math.sin(t * 5 + 1.2) + 5 * Math.sin(t * 13)); };
    const fir = (seed, x, y, h, toSun) => { // near enough to see its boughs, each a frond with a ragged underside
        const r = dice(seed), n = 17, [F, LIT, TRUNK] = P.fir;
        shape([x - h * 0.013, y + 9, x - h * 0.002, y - h * 0.98, x + h * 0.002, y - h * 0.98, x + h * 0.013, y + 9], TRUNK);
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
        shape(edge, down(bank - 30, H, [[0, P.bank[0]], [0.3, P.bank[1]], [1, P.bank[2]]]));
    };
    const seedGrass = () => { const r = dice(9), out = []; for (let x = -4; x < W + 4; x += 2.6 + r() * 4.5) { const tall = r() ** 2; out.push({ x, h: (6 + 17 * tall) * u, lean: (r() - 0.5) * 7 * u, p: r() * TAU, f: r() < 0.3 ? 0 : r() < 0.4 ? 1 : 2, bloom: r() < 0.13 ? 1 + Math.floor(r() * 5) : 0, r: (1.5 + r() * 1.5) * u }); } return out; };
    const paintGrass = (t) => {
        c.lineCap = 'round';
        for (const g of grass) {
            const y = crest(g.x) + 3, sway = (Math.sin(t * 1.1 + g.x * 0.012 + g.p * 0.3) * 2.2 + Math.sin(t * 2.3 + g.p) * 0.7) * u * (g.h / (14 * u)), h = g.bloom ? g.h * 1.25 + 5 * u : g.h, x = g.x + g.lean + sway;
            c.strokeStyle = P.grass[g.f]; c.lineWidth = 1.5 * u; c.beginPath(); c.moveTo(g.x, y); c.quadraticCurveTo(g.x + g.lean * 0.2, y - h * 0.6, x, y - h); c.stroke();
            if (g.bloom) oval(x, y - h, g.r, g.r * 0.85, P.bloom[g.bloom - 1]);
        }
    };

    // ---- the lake: what stands above it, upside down, pulled about more the nearer it is
    let glints = [], ripples = [];
    const paintLake = (t) => {
        const deep = bank + 40 - water, from = water * dpr, squash = Math.max(0.5, deep / (water * 0.92));
        for (let y = 0; y < deep;) {
            const n = y / deep, h = 1 + n * 2.4, wave = (Math.sin(y * 0.5 / (0.35 + n) - t * 1.5) + 0.5 * Math.sin(y * 0.23 + t * 0.9)) * (0.4 + n * 5) * u, up = y / squash;
            c.drawImage(view, 0, Math.max(0, from - (up + h / squash) * dpr), view.width, h / squash * dpr, wave - 8 * u, water + y, W + 16 * u, h + 0.6); y += h;
        }
        c.fillStyle = down(water, bank + 40, [0, 0.4, 1].map((at, i) => [at, thin(P.lake[i], P.deep[i])])); c.fillRect(0, water, W, deep);
        const lens = (x, y, l, h) => { c.beginPath(); c.moveTo(x - l, y); c.quadraticCurveTo(x, y - h, x + l, y); c.quadraticCurveTo(x, y + h, x - l, y); c.fill(); };
        for (const g of ripples) { c.fillStyle = P.ripple[g.f]; c.globalAlpha = 0.16 + 0.16 * Math.sin(t * g.v + g.p); lens(((g.x * W + t * 5 * g.v + 200) % (W + 400)) - 200, water + g.n * deep, g.l * u * (0.3 + g.n), 1.3 * u * (0.4 + g.n)); }
        const sx = X(body.x), wide = 1 + body.high * (body.moon ? 0.5 : 2); c.save(); c.translate(sx, water); c.scale(0.34 * wide, 1); c.fillStyle = glow(0, 0, deep * 1.15, [[0, thin(P.path, P.pathA)], [0.5, thin(P.path, P.pathA * 0.4)], [1, thin(P.path, 0)]]); c.fillRect(-deep * 1.2, 0, deep * 2.4, deep); c.restore(); c.fillStyle = P.glint;
        for (const g of glints) { const a = Math.sin(t * g.v + g.p); if (a < -0.25) continue; c.globalAlpha = clamp(0.35 + a * 0.6) * (1 - g.n * 0.45); lens(sx + g.x * wide * (10 + g.n * 95) * u, water + g.n * deep, g.l * u * (0.35 + g.n) * (0.7 + 0.3 * a), 1.5 * u * (0.5 + g.n)); }
        c.globalAlpha = 1; c.fillStyle = thin(P.shore, P.shoreA); c.fillRect(0, water - 0.6, W, 1.2);
    };
    const birds = (t) => { if (P.birds < 0.02) return; c.strokeStyle = thin(P.bird, P.birds); c.lineCap = 'round'; const s = ky; for (const [i, [dx, dy]] of [[0, 0], [-17, 6], [-34, 13], [15, 8], [31, 15]].entries()) { const x = X(540 + ((t * 3) % 520)) + dx * s, y = Y(186 - ((t * 3) % 520) * 0.05) + dy * s, f = Math.sin(t * 5 + i * 1.1) * 2.6; c.lineWidth = 1.5 * s; c.beginPath(); c.moveTo(x - 6 * s, y - f * s); c.quadraticCurveTo(x - 2 * s, y - 2.4 * s, x, y); c.quadraticCurveTo(x + 2 * s, y - 2.4 * s, x + 6 * s, y - f * s); c.stroke(); } };
    const smoke = (t) => { for (let i = 0; i < 9; i++) { const a = (i / 9 + t * 0.045) % 1; c.globalAlpha = 0.34 * (1 - a) * ss(0, 0.12, a); oval(X(CABIN) + (9.500 + a * 20 + Math.sin(a * 7 + t * 0.4) * 3) * u, water - (33 + a * 52) * u, (2 + a * 8) * u, (2 + a * 5) * u, P.smoke); } c.globalAlpha = 1; };
    const mist = (t) => { for (const [x, y, w, v] of [[250, 424, 260, 1], [700, 421, 330, -0.7], [1080, 425, 280, 0.8]]) { const q = X(x + Math.sin(t * 0.05 * v + x) * 60), z = w * kx; c.save(); c.translate(q, Y(y)); c.scale(1, 0.045); c.fillStyle = glow(0, 0, z, [[0, thin(P.mist, P.mistA)], [1, thin(P.mist, 0)]]); c.fillRect(-z, -z, z * 2, z * 2); c.restore(); } };

    const fireflies = (t) => { if (P.flies < 0.02) return; for (const f of flies) { const a = P.flies * Math.max(0, Math.sin(t * f.v + f.p)) ** 2, x = f.x + (Math.sin(t * 0.23 + f.p) * 26 + Math.sin(t * 0.61 + f.p * 2) * 8) * u, y = crest(f.x) - (f.h + Math.sin(t * 0.37 + f.p * 3) * 9) * u; oval(x, y, 7 * u, 7 * u, thin('#ffe08a', a * 0.16)); oval(x, y, 1.7 * u, 1.7 * u, thin('#fff0a8', a)); } };

    // ---- one frame
    let clock = 0;
    const draw = () => {
        const t = clock, drift = Math.sin(t * 0.012) * (spare - 2);
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        // the clouds creep, so the view is put together twice a second; the lake mirrors that copy, as a canvas drawn onto itself is slow
        if (!(Math.abs(t - viewAt) < 0.5)) { viewAt = t; const v = view.getContext('2d'); v.setTransform(1, 0, 0, 1, 0, 0); v.drawImage(sky, 0, 0); c = v; v.scale(dpr, dpr); paintStars(t); c = main; v.setTransform(1, 0, 0, 1, 0, 0); v.drawImage(clouds, Math.round((drift - spare) * dpr * 4) / 4, 0); v.drawImage(land, 0, 0); }
        c.drawImage(view, 0, 0, W, H); birds(t); smoke(t); mist(t);
        paintLake(t); c.drawImage(front, 0, 0, W, H); paintGrass(t); fireflies(t);
    };

    // ---- fitting it to the screen: the bank rises to meet the words, and the lake lies between it and the hills
    const fit = () => {
        W = hero.clientWidth; H = hero.clientHeight; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        bank = words.offsetTop - 6; water = bank * 0.755; ky = water / LINE; kx = Math.max(W / 1280, ky * 0.64); u = clamp(ky, 0.62, 1.7); spare = Math.ceil(46 * kx);
        const half = W / 2 / kx; fx = half * 2 >= 1279 ? 640 : clamp(640, half, 1280 - half);
        const r = dice(3); glints = Array.from({ length: 210 }, () => ({ n: r() ** 1.2, x: (r() + r() + r() - 1.5) * 0.95, l: 6 + r() * 20, v: 0.8 + r() * 1.8, p: r() * TAU })); ripples = Array.from({ length: 90 }, () => ({ n: 0.06 + 0.94 * r(), x: r() * 1.4, l: 14 + r() * 60, v: 0.3 + r() * 0.8, p: r() * TAU, f: r() < 0.5 ? 0 : 1 })); grass = seedGrass();
        const q = dice(17); stars = Array.from({ length: Math.round(110 + W / 6) }, () => { // clear of the menu, where they would look like full stops
            const y = q() ** 1.3; return { x: q() * W, y: 58 + y * (water * 0.8 - 58), a: (0.55 + 0.45 * q()) * (1 - y * 0.6), r: (0.55 + 1.05 * q() ** 3) * clamp(u, 0.8, 1.2), v: 0.4 + q() * 1.1, p: q() * TAU }; }); flies = Array.from({ length: W < 700 ? 9 : 18 }, () => ({ x: q() * W, h: 12 + q() * 60, v: 0.35 + q() * 0.5, p: q() * TAU }));
        view = layer(() => {}, 0, view); relight();
    };
    const relight = () => { setLight(); sky = layer(paintSky, 0, sky); clouds = layer(paintClouds, spare, clouds); land = layer(paintLand, 0, land); front = layer(paintBank, 0, front); viewAt = NaN; draw(); };

    // ---- running: thirty frames a second, and none when it is paused, hidden or not wanted
    let held = false, last = 0, frame = 0;
    const running = () => !held && !still.matches && !document.hidden;
    const tick = (now) => { frame = 0; if (!running()) return; if (now - last >= 31) { clock += Math.min(0.1, (now - last) / 1000); last = now; draw(); } frame = requestAnimationFrame(tick); };
    const wake = () => { if (!frame && running()) { last = performance.now(); frame = requestAnimationFrame(tick); } };
    let lit = Date.now(); const keepTime = () => { if (!document.hidden && !Number.isFinite(asked) && Date.now() - lit > 110e3) { lit = Date.now(); relight(); } }; // the light moves on every two minutes
    setInterval(keepTime, 120e3);
    document.addEventListener('visibilitychange', () => { keepTime(); wake(); }); still.addEventListener('change', () => { pause.hidden = still.matches; wake(); });
    pause.hidden = still.matches;
    pause.addEventListener('click', () => { held = !held; hero.classList.toggle('paused', held); pause.setAttribute('aria-label', held ? 'Play the animation' : 'Pause the animation'); wake(); });

    let was = ''; const refit = () => { const now = [hero.clientWidth, hero.clientHeight, words.offsetTop, devicePixelRatio].join(); if (now !== was) { was = now; fit(); } };
    new ResizeObserver(refit).observe(hero); new ResizeObserver(refit).observe(words); refit(); wake();
})();
