// The homepage's pictures: flat shapes drawn in code, so they stay sharp at any zoom and there is nothing to download.
// SCENES(c) answers one function per place; each fills W by H. a (0 to 1) is how far its things have come in, t is seconds.
window.SCENES = (c) => {
    const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
    const ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, late = (a, from, to = 1) => clamp((a - from) / (to - from));
    const land = (k) => (k < 0.65 ? (k / 0.65) ** 2 : 1 - 0.1 * Math.sin((k - 0.65) / 0.35 * Math.PI)), pop = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // falls and gives; springs up a little too far
    const rnd = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
    const font = (w, s) => { c.font = `${w} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`; };

    // ---- the pen
    const paths = new Map(), P = (d) => { let p = paths.get(d); if (!p) paths.set(d, p = new Path2D(d)); return p; };
    const path = (d, f) => { c.fillStyle = f; c.fill(P(d)); }, rect = (x, y, w, h, f, r = 0) => { c.fillStyle = f; if (!r) return c.fillRect(x, y, w, h); c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
    const oval = (x, y, rx, ry, f, turn = 0) => { c.fillStyle = f; c.beginPath(); c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), turn, 0, TAU); c.fill(); }, dot = (x, y, r, f) => oval(x, y, r, r, f);
    const poly = (pts, f) => { c.fillStyle = f; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.fill(); };
    const line = (pts, f, w, close) => { c.strokeStyle = f; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); if (close) c.closePath(); c.stroke(); };
    const ring = (x, y, r, f, w) => { c.strokeStyle = f; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
    const at = (x, y, s, turn, draw, sy = s) => { c.save(); c.translate(x, y); if (turn) c.rotate(turn); c.scale(s, sy); draw(); c.restore(); };
    const inside = (d, draw) => { c.save(); c.clip(typeof d === 'string' ? P(d) : d); draw(); c.restore(); };
    // a frame that covers the screen, with 0, 0 in the middle: 1600 by 1000, or 900 by 1600 on a tall one
    const frame = (W, H, draw) => { const tall = W <= H, k = tall ? Math.max(W / 900, H / 1600) : Math.max(W / 1600, H / 1000); at(W / 2, H / 2, k, 0, () => draw(tall, W / 2 / k, H / 2 / k)); };

    // ---- things that turn up in more than one place
    const SPADE = 'M0 -50C10 -30 45 -15 45 12C45 32 20 36 8 22C8 36 14 44 20 50L-20 50C-14 44 -8 36 -8 22C-20 36 -45 32 -45 12C-45 -15 -10 -30 0 -50Z', HEART = 'M0 46C-14 28 -46 8 -46 -18C-46 -46 -12 -50 0 -26C12 -50 46 -46 46 -18C46 8 14 28 0 46Z';
    const BALL = 'M-100 0C-62 -64 62 -64 100 0C62 64 -62 64 -100 0Z';
    const ball = () => {
        path(BALL, '#a8502a');
        inside(BALL, () => { path('M-110 8C-50 44 60 44 110 -8L110 80L-110 80Z', '#8a3d1f'); for (const s of [-1, 1]) { c.strokeStyle = '#fff4e2'; c.lineWidth = 10; c.beginPath(); c.ellipse(s * 40, 0, 26, 62, 0, s > 0 ? -1.4 : Math.PI - 1.4, s > 0 ? 1.4 : Math.PI + 1.4); c.stroke(); } });
        line([-30, -23, 30, -23], '#fff4e2', 5); for (let i = -2; i <= 2; i++) line([i * 12, -32, i * 12, -14], '#fff4e2', 5);
    };
    const B = 'M-46 -84H22a40 41 0 0 1 0 82H-26M22 -2H30a43 43 0 0 1 0 86H-46M-26 -84V84M-12 -84V-112M22 -84V-112M-12 84V112M22 84V112';
    const coin = (detail) => { // 200 across
        dot(0, 0, 100, '#c97f12'); dot(0, 0, 93, '#f7b52c'); dot(0, 0, 76, '#e89a1b');
        if (detail) { for (let i = 0; i < 60; i++) { const a = i / 60 * TAU; dot(Math.cos(a) * 84.5, Math.sin(a) * 84.5, 2.1, '#fff0b8'); } ring(0, 0, 76, '#c97f12', 1.6); }
        c.save(); c.rotate(0.22); c.scale(0.44, 0.44); c.lineWidth = 25; c.lineCap = 'butt'; c.lineJoin = 'miter'; if (detail) { c.save(); c.translate(7, 9); c.strokeStyle = '#b86d0c'; c.stroke(P(B)); c.restore(); } c.strokeStyle = '#fff4cf'; c.stroke(P(B)); c.restore();
    };
    const castle = (t) => { // 100 wide, standing on 0
        const flag = Math.sin(t * 4) * 2;
        line([0, -70, 0, -112], '#6b4a34', 2.5); poly([1, -112, 24, -106 + flag, 1, -99], '#2f7de1');
        rect(-22, -82, 44, 50, '#d9bd8d'); for (const x of [-22, -7, 8]) rect(x, -89, 14, 9, '#d9bd8d'); rect(-5, -72, 10, 14, '#6b4a34', 5);
        rect(-36, -54, 72, 54, '#ecd3a4'); for (let i = 0; i < 5; i++) rect(-34 + i * 14.6, -61, 9, 9, '#ecd3a4'); rect(-36, -50, 72, 5, '#d9bd8d');
        for (const s of [-1, 1]) { rect(s * 38 - 13, -76, 26, 76, '#f7e2b8'); rect(s * 38 + 3, -76, 10, 76, '#dcc08f'); poly([s * 38 - 18, -75, s * 38, -106, s * 38 + 18, -75], '#e5483d'); poly([s * 38, -106, s * 38 + 18, -75, s * 38 + 3, -75], '#b92f2a'); rect(s * 38 - 4, -62, 8, 13, '#6b4a34', 4); rect(s * 38 - 4, -36, 8, 13, '#6b4a34', 4); }
        path('M-15 0V-20A15 15 0 0 1 15 -20V0Z', '#6b4a34'); path('M-10 0V-19A10 10 0 0 1 10 -19V0Z', '#33231c');
    };
    const chip = (col) => { dot(0, 0, 50, col); c.save(); c.setLineDash([26.18, 26.18]); c.lineCap = 'butt'; ringed(0, 0, 43, '#fff', 14); c.restore(); dot(0, 0, 30, '#fff'); dot(0, 0, 25, col); }, ringed = (x, y, r, f, w) => { c.strokeStyle = f; c.lineWidth = w; c.lineCap = 'butt'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
    const card = (n, suit = SPADE, ink = '#22252e') => { // 140 by 200
        rect(-70, -100, 140, 200, '#fffdf6', 12); c.textAlign = 'center'; c.textBaseline = 'middle'; for (const f of [0, 1]) { c.save(); c.rotate(f * Math.PI); c.fillStyle = ink; font(800, 28); c.fillText(n, -50, -78); at(-50, -52, 0.2, 0, () => path(suit, ink)); c.restore(); }
        if (n === 'A') at(0, 0, 0.72, 0, () => path(suit, ink)); else if (n === '10') for (const [x, y] of [[-1, -3], [1, -3], [-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 3], [1, 3], [0, -2], [0, 2]]) at(x * 20, y * 23, 0.2, y > 0 ? Math.PI : 0, () => path(suit, ink)); else { rect(-32, -66, 64, 132, '#ffd35c', 6); c.fillStyle = ink; font(800, 62); c.fillText(n, 0, 4); }
    };
    const gift = (w, h, paper, ribbon, dark, spots) => { // standing on 0
        rect(-w / 2, -h, w, h, paper, 4); if (spots) for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) { const X = -w / 2 + (x + (y % 2 ? 0.25 : 0.75)) * w / 6, Y = -h + (y + 0.8) * h / 5; if (Math.abs(X) > w * 0.12) dot(X, Y, w * 0.022, spots); }
        rect(w * 0.22, -h, w * 0.28, h, dark); rect(-w * 0.08, -h, w * 0.16, h, ribbon); rect(-w * 0.55, -h - 2, w * 1.1, h * 0.17, paper, 4); rect(w * 0.22, -h - 2, w * 0.33, h * 0.17, dark, 4); rect(-w * 0.08, -h - 2, w * 0.16, h * 0.17, ribbon);
        at(0, -h - 1, w / 100, 0, () => { path('M0 0C-14 -34 -44 -30 -36 -10C-32 0 -14 2 0 0Z', ribbon); path('M0 0C14 -34 44 -30 36 -10C32 0 14 2 0 0Z', ribbon); dot(0, -3, 7, ribbon); path('M-8 -6C-16 -20 -30 -20 -28 -11C-26 -5 -16 -4 -8 -6Z', dark); path('M8 -6C16 -20 30 -20 28 -11C26 -5 16 -4 8 -6Z', dark); });
    };

    // ---- the desk, in metres up from the floor: x from the chair, y upward is negative
    const TEE = '#4a86c5', TEE2 = '#37699f', SKIN = '#f0b88c', SKIN2 = '#d99a6d', TAN = '#e2a765', COAT = '#2b2a33';
    const THINGS = {
        castle: (t) => at(0.17, 0, 0.0033, 0, () => castle(t)), btc: () => at(0.135, -0.135, 0.00135, 0, () => coin()),
        stock: () => at(0, 0, 0.01, 0, () => { rect(0, -31, 41, 31, '#f7f1e3'); rect(3, -28, 35, 4, '#3a3d47'); for (let i = 0; i < 4; i++) rect(27, -21 + i * 4.6, 11, 2, '#c9c1b0'); poly([3, -3, 3, -10, 8, -13, 12, -10, 17, -17, 24, -21, 24, -3], '#3fae74'); }),
        casino: () => at(0.15, 0, 0.01, 0, () => { at(-4, -17, 0.135, -0.2, () => card('A')); at(5, -16, 0.135, 0.16, () => card('A', HEART, '#d8323f')); at(-3, -5, 0.1, 0, () => chip('#2f7de1')); at(6, -5, 0.1, 0, () => chip('#2ea866')); }),
        stadium: () => at(0.19, -0.11, 0.0019, 0, ball), gifts: () => at(0.145, 0, 0.0021, 0, () => gift(118, 98, '#e5483d', '#fff1d0', '#c23530', '#ff9a8a')),
    };
    const SPOTS = { wide: { castle: [-2.12, 1.325], btc: [-1.55, 1.325], stock: [-1.92, 0.775], casino: [1.28, 1.325], stadium: [1.77, 1.325], gifts: [1.57, 0.775] }, tall: { castle: [-0.12, 2.135], stadium: [0.345, 2.135], casino: [0.86, 2.135], stock: [-0.15, 1.58], btc: [0.4, 1.58], gifts: [0.88, 1.58] } };
    const CODE = [[0, 5, '#ff8fb1', 9, '#fff', 4, '#7fd6ff'], [0], [0, 4, '#fff', 3, '#7fd6ff', 11, '#ffd479'], [0], [0, 3, '#ff8fb1', 12, '#8be28b'], [2, 16, '#8a90b8'], [2, 4, '#ff8fb1', 6, '#fff', 8, '#7fd6ff'], [4, 9, '#fff', 12, '#ffd479'], [4, 5, '#ff8fb1', 9, '#fff'], [2, 7, '#ff8fb1', 6, '#8be28b']];
    const dog = (t, joy) => { // sitting, 104 tall
        const wag = Math.sin(t * (joy > 0.1 ? 15 : 3)) * (0.12 + 0.3 * joy), blink = (t + 1.3) % 4.4 < 0.13 || joy > 0.6;
        oval(3, 0, 38, 5, 'rgba(70,40,40,.22)');
        at(18, -8, 1, wag, () => { c.lineCap = 'round'; c.lineWidth = 14; c.strokeStyle = COAT; c.stroke(P('M0 0C18 2 32 -10 28 -30')); c.lineWidth = 9; c.strokeStyle = TAN; c.stroke(P('M29 -24C29 -28 28 -31 26 -34')); });
        path('M-25 0C-34 -28 -22 -60 0 -62C22 -60 34 -28 25 0Z', COAT); oval(-20, -9, 11, 10, '#201f27'); oval(20, -9, 11, 10, '#201f27');
        path('M-13 -56C-17 -34 -10 -16 0 -13C10 -16 17 -34 13 -56Z', TAN); path('M-8 -54C-10 -38 -6 -26 0 -24C6 -26 10 -38 8 -54Z', '#f7dcb4');
        for (const s of [-1, 1]) { rect(s * 8 - 5, -26, 10, 25, TAN, 5); oval(s * 8.5, -2, 7, 4, '#f7dcb4'); }
        at(0, -58, 1, Math.sin(t * 0.7) * 0.05 + joy * 0.16, () => { c.translate(0, 58 - joy * 2);
            for (const s of [-1, 1]) { poly([s * 21, -76, s * 18, -106 + joy * 6, s * 2, -90], COAT); poly([s * 17.5, -82, s * 16, -99 + joy * 6, s * 7, -89], '#c98a6a'); }
            path('M0 -95C17 -95 25 -83 24 -71C22 -58 11 -50 0 -50C-11 -50 -22 -58 -24 -71C-25 -83 -17 -95 0 -95Z', COAT);
            path('M-23.5 -68C-18 -76 -10 -76 -5 -71C-3 -78 3 -78 5 -71C10 -76 18 -76 23.5 -68C21 -57 11 -50 0 -50C-11 -50 -21 -57 -23.5 -68Z', TAN); for (const s of [-1, 1]) oval(s * 8.5, -84, 3.6, 2.4, TAN, s * 0.4);
            if (joy > 0.2) path('M-4 -56H4V-49A4 4 0 0 1 -4 -49Z', '#f0788a'); oval(0, -60, 9.5, 6.5, '#f7dcb4'); path('M-4.5 -66C-4.5 -68.5 4.5 -68.5 4.5 -66C4.5 -63 1.5 -61.5 0 -61.5C-1.5 -61.5 -4.5 -63 -4.5 -66Z', '#1b1a20');
            c.strokeStyle = '#1b1a20'; c.lineWidth = 1.3; c.stroke(P('M-5 -57.5C-3 -55.5 -.5 -56 0 -59C.5 -56 3 -55.5 5 -57.5'));
            for (const s of [-1, 1]) if (blink) { c.lineWidth = 1.8; c.beginPath(); c.arc(s * 10, -72, 3, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); } else { dot(s * 10, -73, 3, '#1b1a20'); dot(s * 10 + 1, -74.2, 1, '#fff'); }
        });
    };
    const limb = (x, y, X, Y, bend, l1, l2) => { const d = Math.min(l1 + l2 - 0.5, Math.hypot(X - x, Y - y)), g = Math.atan2(Y - y, X - x), k = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)) * bend; return [x + Math.cos(g + k) * l1, y + Math.sin(g + k) * l1, x + Math.cos(g) * d, y + Math.sin(g) * d]; };
    const desk = (W, H, o) => {
        const { t, pet = 0, lift = {}, room: r } = o, tall = r.tall, L = -9, R = 9, joy = ss(0.55, 1, pet);
        c.save(); c.translate(W / 2 - r.cx * r.s, H - 0.866 * r.s); c.scale(r.s, r.s);
        rect(L, -9, 18, 9, '#2f5f6b'); dot(0.82, -1.08, 1.75, '#386b74'); dot(0.82, -1.08, 1.12, '#4a7d7c'); dot(0.82, -1.08, 0.62, '#6d9880');
        rect(L, -0.115, 18, 0.115, '#f3e6d0'); rect(L, -0.02, 18, 0.02, '#d8c4a6'); rect(L, 0, 18, 3, '#b8703f');
        for (let i = 0; i < 7; i++) { rect(L, i * 0.135, 18, 0.008, '#9c5a30'); for (let k = 0; k < 9; k++) rect(L + k * 2.1 + rnd(i) * 2, i * 0.135, 0.008, 0.135, '#9c5a30'); }
        poly([-1.28, 0.2, 2.02, 0.2, 2.66, 0.95, -1.92, 0.95], '#f6e7cc'); c.save(); c.beginPath(); for (const [x, y] of [[-1.2, 0.235], [1.94, 0.235], [2.5, 0.95], [-1.76, 0.95]]) c.lineTo(x, y); c.clip(); for (let i = -9; i < 12; i++) for (const s of [-1, 1]) line([i * 0.42 + 0.37, 0.2, i * 0.42 + 0.37 + s * 0.95, 0.95], '#e08a5b', 0.018); c.restore(); line([-1.2, 0.235, 1.94, 0.235], '#e08a5b', 0.018);
        // his name, and the shelves
        c.textBaseline = 'alphabetic'; c.textAlign = 'left'; const nx = tall ? 0.05 : -0.52, ny = tall ? -2.52 : -1.565, ns = tall ? 0.168 : 0.186; at(nx, ny - ns * 0.285, ns / 100, 0, () => { font(700, 100); c.fillStyle = '#1f444e'; c.fillText('Palmer Gill', 3, 4); c.fillStyle = '#ffcf6b'; c.fillText('Palmer Gill', 0, 0); });
        for (const [x, y, w] of tall ? [[-0.28, 2.135, 1.62], [-0.28, 1.58, 1.62]] : [[-2.32, 1.325, 1.22], [-2.16, 0.775, 0.92], [1.1, 1.325, 1.22], [1.26, 0.775, 0.92]]) { rect(x + 0.04, -y + 0.03, w - 0.08, 0.05, '#264f5a'); rect(x, -y, w, 0.038, '#c97b45'); rect(x, -y + 0.026, w, 0.012, '#a45e31'); }
        for (const [n, [x, y]] of Object.entries(SPOTS[tall ? 'tall' : 'wide'])) { const u = lift[n] || 0; at(x, -y - 0.035 * u, 1, 0, () => THINGS[n](t)); }
        // the monitor
        rect(-0.07, -0.95, 0.12, 0.22, '#1d2230'); rect(-0.2, -0.752, 0.38, 0.016, '#1d2230'); rect(-0.65, -1.465, 1.275, 0.575, '#1d2230', 0.02); rect(-0.63, -1.445, 1.235, 0.535, '#343a63'); rect(-0.63, -1.445, 0.2, 0.535, '#2b3054');
        for (let i = 0; i < 6; i++) rect(-0.61 + (i % 3 ? 0.02 : 0), -1.41 + i * 0.04, 0.06 + 0.07 * rnd(i + 3), 0.012, i === 3 ? '#fff' : '#7a81b5');
        const typed = 40 + (t * 9) % 190; let n = 0; CODE.forEach((l, i) => { let x = -0.4 + l[0] * 0.022; for (let k = 1; k < l.length; k += 2) { const show = clamp(typed - n, 0, l[k]); n += l[k]; if (show > 0) rect(x, -1.405 + i * 0.045, show * 0.0125, 0.015, l[k + 1], 0.005); x += (l[k] + 1) * 0.0125; } });
        const dr = r.doorAt; rect(dr.x - 0.004, -dr.y - dr.h - 0.026, dr.w + 0.008, dr.h + 0.03, '#11141f', 0.008); o.window(dr);
        // the desk and what stands on it
        for (const x of [-1.04, 0.92]) { rect(x, -0.7, 0.05, 0.9, '#23303a'); } for (const x of [-0.9, 0.78]) rect(x, -0.7, 0.035, 0.68, '#1c4550');
        rect(-1.11, -0.74, 2.14, 0.055, '#d98a4e'); rect(-1.11, -0.703, 2.14, 0.018, '#b26a36');
        rect(-0.95, -0.785, 0.28, 0.045, '#3b7dd8', 0.006); rect(-0.91, -0.83, 0.24, 0.045, '#e5605a', 0.006); poly([-0.86, -0.93, -0.73, -0.93, -0.745, -0.83, -0.845, -0.83], '#f0a070'); at(-0.795, -0.93, 0.01, 0, () => { for (const [a, l] of [[-1.05, 15], [-0.6, 19], [-0.15, 22], [0.35, 20], [0.85, 16]]) at(0, 0, 1, a + Math.sin(t * 0.8 + a) * 0.02, () => { c.fillStyle = a < 0 ? '#3fa66b' : '#2f8a57'; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-6, -l * 0.6, 0, -l); c.quadraticCurveTo(6, -l * 0.6, 0, 0); c.fill(); }); });
        poly([0.63, -0.74, 1.01, -0.74, 0.95, -0.975, 0.69, -0.975], 'rgba(255,226,140,.28)'); rect(0.81, -0.99, 0.02, 0.24, '#23303a'); rect(0.75, -0.76, 0.14, 0.02, '#23303a', 0.008); poly([0.735, -1.19, 0.905, -1.19, 0.95, -0.97, 0.69, -0.97], '#ffe9a8'); poly([0.86, -1.19, 0.905, -1.19, 0.95, -0.97, 0.885, -0.97], '#ffd479');
        ring(0.6, -0.79, 0.024, '#fff', 0.012); rect(0.505, -0.84, 0.09, 0.1, '#fff', 0.012); rect(0.572, -0.84, 0.023, 0.1, '#d5dfe2', 0.008); for (const k of [0, 1]) { const u = (t * 0.35 + k * 0.5) % 1; c.globalAlpha = 0.5 * Math.sin(u * Math.PI); line([0.54 + k * 0.02 + Math.sin(u * 7) * 0.008, -0.87 - u * 0.1, 0.545 + k * 0.02 + Math.sin(u * 7 + 1) * 0.01, -0.9 - u * 0.1], '#fff', 0.008); c.globalAlpha = 1; }
        // Palmer, from behind; asked nicely, he rolls over and gives her a pat
        const roll = 0.17 * pet, lean = 0.27 * pet, X = -0.07 + roll;
        at(X, 0, 0.01, 0, () => {
            oval(0, 27, 40, 5, 'rgba(70,40,40,.2)');
            for (const s of [-1, 1]) { rect(s * 14 - 7, -10, 14, 27, '#3a4f7a', 4); rect(s * 14 - 8, 13, 16, 8, '#fff', 4); }
            const spin = (x, y) => { const X0 = x, Y0 = y + 22; return [X0 * Math.cos(lean) - Y0 * Math.sin(lean), X0 * Math.sin(lean) + Y0 * Math.cos(lean) - 22]; };
            const arm = (side, reach) => { const [x, y] = spin(side * 29, -98), tap = Math.sin(t * 13 + side * 2) * 0.8 * (Math.sin(t * 0.9) > -0.6), hx = lerp(side * 21, 88 - roll * 100 + Math.sin(t * 7) * 5, reach), hy = lerp(-76 + tap, -31, reach), [ex, ey, X1, Y1] = limb(x, y, hx, hy, side > 0 ? -1 : 1, 30, reach > 0.02 ? lerp(24, 46, reach) : 24); line([x, y, ex, ey, X1, Y1], SKIN, 9); dot(X1, Y1, 5.5, SKIN); line([x, y, lerp(x, ex, 0.8), lerp(y, ey, 0.8)], TEE2, 14); };
            arm(-1, 0); if (pet < 0.02) arm(1, 0);
            c.save(); c.translate(0, -22); c.rotate(lean); c.translate(0, 22);
            rect(-6.5, -120, 13, 18, SKIN2); path('M-24 -20L-29 -68C-38 -84 -36 -102 -22 -106C-12 -109 12 -109 22 -106C36 -102 38 -84 29 -68L24 -20Z', TEE); path('M8 -108C12 -108 18 -107 22 -106C36 -102 38 -84 29 -68L24 -20H10C18 -50 20 -84 8 -108Z', TEE2);
            at(0, -116, 1, -lean * 0.4 + Math.sin(t * 0.6) * 0.03, () => { for (const s of [-1, 1]) oval(s * 13, -10, 3, 5, SKIN2); oval(0, -12, 13, 16, SKIN); path('M-13.5 -11C-17 -36 17 -36 13.5 -11C13 -4 9 0 8 3C4 5 -4 5 -8 3C-9 0 -13 -4 -13.5 -11Z', '#6b4227'); path('M2 -30C14 -30 15 -20 13.5 -11C13 -4 9 0 8 3C6 4 4 4.5 2 4.6C9 -8 9 -22 2 -30Z', '#56331d'); });
            c.restore(); if (pet >= 0.02) arm(1, ss(0.1, 0.9, pet));
            for (const s of [-1, 1]) { line([0, 14, s * 30, 22], '#23303a', 4); dot(s * 30, 25, 3.5, '#15181f'); line([0, 14, s * 17, 28], '#23303a', 4); dot(s * 17, 31, 3.5, '#15181f'); } rect(-2.5, -14, 5, 30, '#23303a');
            rect(-31, -28, 62, 16, '#ef8a4f', 7); rect(-31, -19, 62, 7, '#c96a34', 4);
            c.save(); c.translate(0, -22); c.rotate(lean * 0.45); c.translate(0, 22); rect(-3, -50, 6, 30, '#23303a'); rect(-28, -78, 56, 44, '#ef8a4f', 9); path('M10 -78H19A9 9 0 0 1 28 -69V-43A9 9 0 0 1 19 -34H10C16 -48 16 -64 10 -78Z', '#d87238'); c.restore();
        });
        if (!o.nodog) at(0.98, 0.5, 0.0083, 0, () => dog(t, joy)); c.restore();
    };

    // ---- Castle Defense: the map from above
    const GRASS = '#86c95a';
    const route = (tall) => (tall ? [[430, 420], [250, 330], [-60, 260], [-260, 130], [-160, -40], [120, -70], [260, -190], [180, -300], [60, -345]] : [[560, 600], [470, 390], [130, 330], [-60, 190], [120, 60], [420, 50], [530, -30], [390, -100], [240, -112]]);
    const smooth = (p) => { const out = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], d = p[i + 1], e = p[Math.min(p.length - 1, i + 2)]; for (let k = 0; k < 12; k++) { const u = k / 12, f = (j) => 0.5 * (2 * b[j] + (d[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * u * u + (3 * b[j] - a[j] - 3 * d[j] + e[j]) * u ** 3); out.push([f(0), f(1)]); } } out.push(p.at(-1)); return out; };
    const maps = {}, mapOf = (tall) => maps[tall] || (maps[tall] = (() => {
        const way = smooth(route(tall)), home = tall ? [60, -350] : [240, -118], pond = tall ? [-300, -250] : [-420, -120], dive = tall ? [40, 90] : [-230, 60], guns = tall ? [[-60, 130], [90, -190], [330, 200]] : [[40, 190], [300, -40], [330, 200]], w = tall ? 500 : 860, h = tall ? 860 : 560, trees = [];
        for (let y = -h; y < h; y += 78) for (let x = -w; x < w; x += 92) { const i = trees.length + x * 0.13 + y * 0.7, X = x + (rnd(i) - 0.5) * 66, Y = y + (rnd(i + 5) - 0.5) * 50, off = (p, r, q = 1) => Math.hypot(X - p[0], (Y - p[1]) * q) > r; if (rnd(i + 9) < 0.14) continue; if (off(pond, 150, 1.5) && off(dive, 150) && off([home[0], home[1] - 120], 235) && guns.every((g) => off(g, 74)) && way.every((p) => off(p, 74) && off([p[0], p[1] + 50], 50))) trees.push([X, Y, 0.8 + rnd(i + 2) * 0.45, rnd(i + 3) > 0.5]); }
        let len = 0; const run = way.map((p, i) => (len += i ? Math.hypot(p[0] - way[i - 1][0], p[1] - way[i - 1][1]) : 0)); return { way, run, len, home, pond, dive, guns, trees, flat: way.flat() };
    })());
    const onWay = (m, d) => { let i = 1; while (i < m.run.length - 1 && m.run[i] < d) i++; const k = clamp((d - m.run[i - 1]) / (m.run[i] - m.run[i - 1])), p = m.way[i - 1], q = m.way[i]; return [lerp(p[0], q[0], k), lerp(p[1], q[1], k), q[0] < p[0] ? -1 : 1]; };
    const zombie = (step) => { // 84 tall
        const s = Math.sin(step); oval(0, 0, 22, 7, 'rgba(40,80,30,.35)'); rect(-11, -26 + Math.max(0, s) * -5, 9, 26, '#3c3a5c', 3); rect(3, -26 + Math.max(0, -s) * -5, 9, 26, '#3c3a5c', 3);
        c.rotate(s * 0.06); rect(-15, -56, 30, 36, '#8a5cc7', 7); rect(5, -56, 10, 36, '#6f45a8', 6); rect(4, -52 + s * 2, 30, 8, '#7a4fb8', 4); rect(28, -52 + s * 2, 11, 8, '#9fdb7a', 4); rect(-15, -84, 31, 30, '#9fdb7a', 10); path('M-16 -72C-18 -92 18 -92 17 -78C6 -76 -4 -80 -8 -70Z', '#2f3350'); dot(4, -68, 3.6, '#fff'); dot(12, -68, 3.6, '#fff'); dot(5, -68, 1.7, '#222'); dot(13, -68, 1.7, '#222'); rect(4, -61, 9, 2.5, '#4f7f3c', 1);
    };
    const castleScene = (W, H, { t, a }) => frame(W, H, (tall, hw, hh) => {
        const m = mapOf(tall); rect(-hw * 3, -hh * 3, hw * 6, hh * 6, GRASS);
        for (let i = 0; i < 16; i++) { const x = (rnd(i + 40) - 0.5) * hw * 2.4, y = (rnd(i + 70) - 0.5) * hh * 2.4; if (Math.hypot(x - m.dive[0], y - m.dive[1]) > 260) oval(x, y, 90 + 70 * rnd(i), 34 + 20 * rnd(i + 1), '#93d566'); }
        const [px, py] = m.pond; oval(px, py, 142, 84, '#f2dca4'); oval(px, py, 124, 68, '#4fb8e8'); oval(px + 16, py + 9, 104, 52, '#6fcbf2'); for (const k of [0, 1]) line([px - 50 + k * 60 + Math.sin(t + k) * 9, py - 16 + k * 30, px - 14 + k * 60 + Math.sin(t + k) * 9, py - 16 + k * 30], '#d6f3ff', 5);
        line(m.flat, '#d9b876', 74); line(m.flat, '#f2dca4', 60); for (let i = 3; i < m.way.length - 2; i += 3) oval(m.way[i][0] + (rnd(i) - 0.5) * 30, m.way[i][1] + (rnd(i + 1) - 0.5) * 24, 7, 4.5, '#dfc386');
        const items = m.trees.map(([x, y, s, k]) => [y, () => at(x, y, s, 0, () => { oval(7, 1, 30, 9, '#68ab45'); rect(-5, -14, 10, 15, '#8a5a34'); for (const [b, w, h] of [[-10, 32, 42], [-34, 26, 38], [-57, 19, 34]]) { poly([-w, b, 0, b - h, w, b], k ? '#2f8f57' : '#37a063'); poly([0, b - h, w, b, w * 0.2, b], k ? '#24784a' : '#2b8653'); } })]);
        items.push([m.home[1], () => at(m.home[0], m.home[1], tall ? 2.7 : 2.9, 0, () => { oval(6, 0, 66, 9, '#68ab45'); castle(t); })]);
        const gap = 190, walkers = []; for (let k = 0; k < 6; k++) { const d = ((t * 34 + k * gap) % (gap * 6)) * m.len / (gap * 6) * ss(0, 1, 0.35 + a), [x, y, f] = onWay(m, d), out = ss(m.len - 6, m.len - 50, d); walkers.push([x, y]); items.push([y + 1, () => at(x, y, f * out, 0, () => zombie(t * 7 + k * 2), out)]); }
        m.guns.forEach(([x, y], g) => { const [zx, zy] = walkers.reduce((b, w) => (Math.hypot(w[0] - x, w[1] - y) < Math.hypot(b[0] - x, b[1] - y) ? w : b)), up = pop(late(a, 0.35 + g * 0.12, 0.75 + g * 0.12)), aim = Math.atan2(zy - 40 - (y - 62), zx - x), beat = (t * 1.1 + g * 0.37) % 1, near = Math.hypot(zx - x, zy - y) < 230;
            if (up > 0) items.push([y, () => at(x, y, up, 0, () => { oval(6, 0, 42, 13, '#68ab45'); rect(-29, -50, 58, 50, '#cfd6df', 5); rect(9, -50, 20, 50, '#a9b3c0', 5); for (const k of [-1, 0, 1]) rect(k * 23 - 9, -64, 18, 18, k === 1 ? '#a9b3c0' : '#e2e7ed', 3); at(0, -66, 1, aim, () => { rect(-16 - (near && beat < 0.12 ? 6 : 0), -11, 56, 22, '#f2a93b', 9); rect(32 - (near && beat < 0.12 ? 6 : 0), -13, 9, 26, '#cf8420', 4); }); dot(0, -66, 9, '#cf8420'); })]);
            if (near && a > 0.98 && beat < 0.4) items.push([9e3, () => dot(lerp(x + Math.cos(aim) * 40, zx, beat / 0.4), lerp(y - 66 + Math.sin(aim) * 40, zy - 40, beat / 0.4), 8, '#2c3140')]); });
        items.sort((p, q) => p[0] - q[0]).forEach((i) => i[1]());
    });

    // ---- Fantasy: on the grass, behind the ball
    const TURF = '#2f9e58', crowds = {};
    const crowd = (tall) => crowds[tall] || (crowds[tall] = (() => { const cols = ['#ff7a45', '#fff1d6', '#4c8dff', '#ffd15c'], heads = new Path2D(), ps = cols.map(() => new Path2D()); for (let r = 0; r < 7; r++) for (let i = 0; i < 52; i++) { const x = -1040 + i * 40 + (r % 2) * 20, y = -170 + r * 42, p = ps[Math.floor(rnd(r * 60 + i) * 4)]; p.roundRect(x - 13, y - 4, 26, 34, 11); heads.moveTo(x + 9, y - 12); heads.arc(x, y - 12, 9, 0, TAU); } return { cols, ps, heads }; })());
    const ballAt = (tall) => (tall ? [165, 205, 1.75, -0.3] : [430, 205, 2.5, -0.3]);
    const stadium = (W, H, { t, a, noball }) => frame(W, H, (tall, hw, hh) => {
        rect(-hw * 1.1, -hh * 1.1, hw * 2.2, hh * 2.2, '#16204d'); rect(-hw * 1.1, -260, hw * 2.2, 500, '#1f2c66');
        for (const s of [-1, 1]) { const x = s * (tall ? 350 : 660), y = tall ? -560 : -400; poly([x - 60, y, x + 60, y, x - s * 380, 260, x - s * 900, 260], 'rgba(255,244,200,.07)'); rect(x - 7, y, 14, 400, '#0f1738'); rect(x - 80, y - 48, 160, 82, '#0f1738', 8); for (let i = 0; i < 8; i++) dot(x - 57 + (i % 4) * 38, y - 26 + Math.floor(i / 4) * 38, 14, '#fff6cf'); }
        rect(-hw * 1.1, -205, hw * 2.2, 330, '#2a3a80'); const q = crowd(tall); q.ps.forEach((p, i) => { c.save(); c.translate(0, -Math.abs(Math.sin(t * 2.4 + i * 1.3)) * 7); c.fillStyle = q.cols[i]; c.fill(p); c.restore(); }); c.fillStyle = '#f0b88c'; c.fill(q.heads);
        rect(-hw * 1.1, 100, hw * 2.2, 46, '#fff1d6'); rect(-hw * 1.1, 122, hw * 2.2, 24, '#ff7a45');
        const gx = tall ? -20 : -170, by = tall ? -420 : -390; rect(gx - 130, by + 200, 22, 330, '#0f1738'); rect(gx + 108, by + 200, 22, 330, '#0f1738'); rect(gx - 250, by, 500, 262, '#0f1738', 14); rect(gx - 234, by + 16, 468, 230, '#1a2350', 8);
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffd15c'; font(800, 84); c.fillText('4TH & 1', gx, by + 88); font(800, 42); c.fillText('DOGS 24   CATS 21', gx, by + 184);
        line([gx - 285, by - 260, gx - 285, 0, gx + 285, 0, gx + 285, by - 260], '#ffd400', 17); line([gx, 0, gx, 150], '#ffd400', 21); rect(gx - 19, 50, 38, 100, '#4c8dff', 6);
        rect(-hw * 1.1, 146, hw * 2.2, hh * 3, TURF); rect(-hw * 1.1, 146, hw * 2.2, 26, '#3bb068'); rect(-hw * 1.1, 200, hw * 2.2, 44, '#3bb068'); rect(-hw * 1.1, 176, hw * 2.2, 7, '#eafff0'); rect(-hw * 1.1, 252, hw * 2.2, 11, '#eafff0');
        const [bx, y, s, turn] = ballAt(tall); oval(bx, y + s * 58, s * 72, s * 9, '#24834a'); poly([bx - 40, y + s * 60, bx - 22, y + s * 38, bx + 22, y + s * 38, bx + 40, y + s * 60], '#ff7a45');
        if (!noball) { const k = late(a, 0.05), up = 1 - land(k); at(bx - 140 * up, y - up * hh * 2.1, s, turn - 5 * (1 - k) ** 2 + Math.sin(t * 1.3) * 0.02 * k, ball); }
    });

    // ---- Casino: straight down on the felt
    const FELT = '#c4243c', SHADE = 'rgba(82,4,24,.38)';
    const casino = (W, H, { a }) => frame(W, H, (tall, hw, hh) => {
        rect(-hw * 2, -hh * 2, hw * 4, hh * 4, FELT); const cx = tall ? 0 : 190, cy = tall ? -1290 : -1330, R0 = tall ? 1010 : 1270; ring(cx, cy, R0, '#ffcf6b', 7); ring(cx, cy, R0 + 104, '#ffcf6b', 7); ring(cx, cy, R0 + 640, '#b01c33', 400);
        c.textAlign = 'center'; c.textBaseline = 'middle'; font(800, tall ? 43 : 58); c.fillStyle = '#ffcf6b'; const words = 'BLACKJACK PAYS 3 TO 2', step = (tall ? 33 : 45) / R0; [...words].forEach((l, i) => { c.save(); c.translate(cx, cy); c.rotate(-(i - (words.length - 1) / 2) * step); c.fillText(l, 0, R0 + 54); c.restore(); });
        const put = (x, y, s, draw, high = 9) => { at(x + high, y + high * 1.3, s, 0, () => dot(0, 0, 50, SHADE)); at(x, y, s, 0, draw); };
        const stacks = tall ? [[-270, -560, '#2f7de1', 5], [-160, -470, '#ffb62e', 3], [250, -590, '#2ea866', 6], [300, -440, '#2b2a33', 2]] : [[-130, -330, '#2f7de1', 5], [0, -390, '#ffb62e', 3], [-20, -260, '#2b2a33', 2], [620, -300, '#2ea866', 6], [700, -160, '#ffb62e', 1]];
        stacks.forEach(([x, y, col, n], k) => { for (let i = 0; i < n; i++) { const u = pop(late(a, 0.1 + k * 0.08 + i * 0.03, 0.4 + k * 0.08 + i * 0.03)); if (u > 0) put(x - i * 3, y - i * 7, 1.15 * u, () => chip(col), i ? 3 : 10); } });
        const hx = tall ? 0 : 330, hy = tall ? 60 : 190, big = tall ? 1.75 : 1.6; ['10', 'J', 'Q', 'K', 'A'].forEach((n, k) => { const u = 1 - (1 - late(a, 0.15 + k * 0.09, 0.6 + k * 0.09)) ** 3, turn = (2 - k) * 0.25; c.save(); c.translate(hx + (1 - u) * 1100, hy + 420 + (1 - u) * 700); c.rotate(turn + (1 - u) * 3); c.translate(0, -420); for (const f of [1, 0]) at(f * 8, f * 10, big, 0, () => (f ? rect(-70, -100, 140, 200, SHADE, 12) : card(n))); c.restore(); });
        for (const [x, y, turn, n] of tall ? [[20, -590, 0.4, 5], [100, -480, -0.3, 4]] : [[250, -330, 0.4, 5], [370, -270, -0.3, 4]]) { const u = 1 - (1 - late(a, 0.45, 1)) ** 3; for (const f of [1, 0]) at(x + f * 12 + (1 - u) * 900, y + f * 15 - (1 - u) * 500, 1, turn + (1 - u) * 7, () => { rect(-40, -40, 80, 80, f ? SHADE : '#fffdf6', 15); if (!f) for (const [i, j] of [[-1, -1], [1, 1], [-1, 1], [1, -1]].concat(n === 5 ? [[0, 0]] : [])) dot(i * 20, j * 20, 8, '#22252e'); }); }
    });

    // ---- Portfolio: the city a long way off
    const NIGHT = '#2a1f5c';
    const skyline = (W, H, { t, a }) => frame(W, H, (tall, hw, hh) => {
        const sea = tall ? 330 : 400, top = -hh * 1.1; [[NIGHT, top], ['#432a77', -hh * 0.62], ['#6c3a8c', -hh * 0.3], ['#a84d8f', -hh * 0.02], ['#e56b7f', hh * 0.2], ['#ffa06b', hh * 0.4], ['#ffd08a', hh * 0.56]].forEach(([f, y], i) => { c.fillStyle = f; c.beginPath(); c.moveTo(-hw * 1.1, y); if (i) for (let x = -hw * 1.1; x <= hw * 1.1; x += 40) c.lineTo(x, y + Math.sin(x * 0.004 + i * 2) * 16); else c.lineTo(hw * 1.1, y); c.lineTo(hw * 1.1, hh * 1.1); c.lineTo(-hw * 1.1, hh * 1.1); c.fill(); });
        for (let i = 0; i < 46; i++) { c.globalAlpha = 0.45 + 0.4 * Math.sin(t * 1.5 + i * 2.1); dot((rnd(i) * 2 - 1) * hw, -hh + rnd(i + 90) * hh * 0.8, 1.6 + rnd(i + 4) * 2.2, '#fff'); } c.globalAlpha = 1;
        const mx = tall ? -190 : 430, my = tall ? -500 : -210, mr = tall ? 100 : 118; dot(mx, my, mr * 1.5, 'rgba(255,236,190,.10)'); dot(mx, my, mr * 1.24, 'rgba(255,236,190,.14)'); dot(mx, my, mr, '#ffeebf'); dot(mx - mr * 0.3, my - mr * 0.2, mr * 0.2, '#f2d79c'); dot(mx + mr * 0.35, my + mr * 0.3, mr * 0.26, '#f2d79c'); dot(mx + mr * 0.25, my - mr * 0.45, mr * 0.12, '#f2d79c');
        const block = (x, w, h, f, lit, i) => { rect(x, sea - h, w, h + 4, f); if (i % 3 === 0) rect(x + w * 0.2, sea - h - 20, w * 0.6, 21, f); if (i % 4 === 1) line([x + w / 2, sea - h, x + w / 2, sea - h - 58], f, 5); if (!lit) return; const n = Math.floor((w - 14) / 19); for (let r = 0; r * 28 < h - 34; r++) for (let k = 0; k < n; k++) if (rnd(i * 71 + r * 9 + k) > 0.42) rect(x + 12 + k * 19, sea - h + 18 + r * 28, 10, 15, rnd(i + r * 3 + k) > 0.3 ? '#ffd479' : '#ff9d6b'); };
        const n = tall ? 13 : 23, w = hw * 2.2 / n; for (let i = 0; i < n; i++) block(-hw * 1.1 + i * w, w * 0.94, (130 + 190 * rnd(i + 21)) * pop(late(a, i / n * 0.35, 0.5 + i / n * 0.35)), '#5a2f78', 0, i);
        const m = tall ? 7 : 11, x0 = tall ? -330 : -330, gap = tall ? 104 : 98, hs = [110, 170, 140, 215, 180, 265, 235, 320, 295, 375, 430].slice(0, m); if (tall) hs[6] = 340; hs.forEach((h, i) => block(x0 + i * gap, gap * 0.86, h * (tall ? 1.25 : 1) * pop(late(a, 0.12 + i * 0.05, 0.5 + i * 0.05)), i % 2 ? '#2b1c50' : '#352260', 1, i + 30));
        rect(-hw * 1.1, sea, hw * 2.2, hh * 2, '#3a2468'); for (let i = 0; i < 16; i++) { const y = sea + 16 + i * 17, l = 40 + 90 * rnd(i + 8), x = (i % 3 ? (rnd(i) * 2 - 1) * hw : mx) + Math.sin(t * 0.9 + i) * 14; line([x - l / 2, y, x + l / 2, y], i % 3 ? '#6c3a8c' : '#ffd08a', 5); }
        const pts = hs.map((h, i) => [x0 + (i + 0.43) * gap, sea - h * (tall ? 1.25 : 1) - 62]), go = late(a, 0.45) * (m - 1), out = pts.slice(0, Math.floor(go) + 1), f = go % 1, k = Math.floor(go); if (f && pts[k + 1]) out.push([lerp(pts[k][0], pts[k + 1][0], f), lerp(pts[k][1], pts[k + 1][1], f)]);
        if (go > 0) { line(out.flat(), '#3ff0b4', 10); out.slice(0, k + 1).forEach(([x, y]) => dot(x, y, 10, '#3ff0b4')); const [p, e] = [out.at(-2), out.at(-1)]; at(e[0], e[1], 1, Math.atan2(e[1] - p[1], e[0] - p[0]), () => poly([-4, -20, 32, 0, -4, 20], '#3ff0b4')); }
    });

    // ---- Bitcoin: right up against the coin
    const VOID = '#0e0b14', coinAt = (tall) => (tall ? [20, -110, 4.3] : [-330, 30, 5.6]), glint = (tall) => (tall ? [-130, -330] : [-590, -250]);
    const bitcoin = (W, H, { t, a }) => frame(W, H, (tall, hw, hh) => {
        rect(-hw * 1.2, -hh * 1.2, hw * 2.4, hh * 2.4, VOID); const [x, y, s] = coinAt(tall); for (const [r, f] of [[196, '#15101a'], [164, '#1f1620'], [132, '#2f1f22']]) dot(x, y, r * s, f);
        for (let i = 0; i < 26; i++) { const u = (rnd(i) + t * 0.012 * (1 + rnd(i + 3))) % 1, X = (rnd(i + 50) * 2 - 1) * hw * 1.05; at(X, lerp(hh * 1.1, -hh * 1.1, u), 1, t * 0.4 + i, () => (i % 5 ? rect(-5, -5, 10, 10, '#7a4a14') : rect(-13, -13, 26, 26, '#c97f12'))); }
        const k = 0.6 + 0.4 * pop(late(a, 0.1)); at(x + 6 * s, y + 7 * s, s * k, 0, () => dot(0, 0, 100, 'rgba(0,0,0,.45)')); at(x, y, s * k, Math.sin(t * 0.4) * 0.03, () => { coin(true); const disc = new Path2D(); disc.arc(0, 0, 93, 0, TAU); inside(disc, () => { const b = -260 + ((t * 0.16 + 0.35) % 1) * 620; c.globalAlpha = 0.26; poly([b, -110, b + 34, -110, b - 46, 110, b - 80, 110], '#fff'); poly([b + 46, -110, b + 56, -110, b - 24, 110, b - 34, 110], '#fff'); c.globalAlpha = 1; }); });
        const [gx, gy] = glint(tall), f = Math.max(0, Math.sin(t * 0.9)) ** 6; if (f > 0.02) at(gx, gy, 74 * f, t * 0.2, () => star('#fff'));
    });
    const star = (f) => { c.fillStyle = f; c.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 0.2 : i % 4 ? 0.62 : 1, a = i * Math.PI / 4; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); };

    // ---- Gifts: a bright room, and snow outside
    const CREAM = '#fff3dc';
    const gifts = (W, H, { t, a }) => frame(W, H, (tall, hw, hh) => {
        const fl = tall ? 170 : 210, wx = tall ? -210 : -440, wy = tall ? -330 : -170, tx = tall ? 110 : 300; rect(-hw * 1.1, -hh * 1.2, hw * 2.2, hh * 2.4, CREAM); for (let x = -900; x < 900; x += 120) rect(x, -hh * 1.2, 50, hh * 1.2 + fl, '#ffecca');
        rect(-hw * 1.1, fl - 34, hw * 2.2, 34, '#fffaf0'); rect(-hw * 1.1, fl, hw * 2.2, hh * 2, '#f3b98a'); rect(-hw * 1.1, fl, hw * 2.2, 8, '#dd9c6c'); oval(tx - 60, fl + 150, tall ? 470 : 640, 118, '#e5605a'); oval(tx - 60, fl + 150, tall ? 435 : 600, 100, '#ffe3c2');
        const ww = tall ? 130 : 180, wh = tall ? 180 : 200; rect(wx - ww - 20, wy - wh - 20, ww * 2 + 40, wh * 2 + 40, '#fff', 10); c.save(); c.beginPath(); c.rect(wx - ww, wy - wh, ww * 2, wh * 2); c.clip(); rect(wx - ww, wy - wh, ww * 2, wh * 2, '#8fd0f0'); oval(wx - 70, wy + wh + 10, 220, 120, '#fff'); oval(wx + 130, wy + wh + 30, 190, 130, '#e4f3fb'); for (let i = 0; i < 26; i++) dot(wx - ww + ((rnd(i) * ww * 2 + Math.sin(t + i) * 14) % (ww * 2)), wy - wh + ((rnd(i + 7) + t * (0.05 + 0.04 * rnd(i + 2))) % 1) * wh * 2, 3 + rnd(i + 5) * 4, '#fff'); c.restore();
        rect(wx - 6, wy - wh, 12, wh * 2, '#fff'); rect(wx - ww, wy - 6, ww * 2, 12, '#fff'); rect(wx - ww - 38, wy + wh + 14, ww * 2 + 76, 20, '#f0dcb8', 5);
        const ts = tall ? 0.94 : 1; at(tx, fl + 90, ts, 0, () => { oval(0, 6, 150, 24, '#f0c79c'); rect(-20, -60, 40, 62, '#8a5a34'); poly([-52, -44, 52, -44, 40, 6, -40, 6], '#e5605a'); const sway = Math.sin(t * 0.8) * 0.006; for (const [b, w, h] of [[-54, 218, 190], [-170, 176, 170], [-276, 134, 150], [-372, 92, 130]]) { c.rotate(sway); poly([-w, b, 0, b - h, w, b], '#2f9e63'); poly([0, b - h, w, b, w * 0.18, b], '#25834f'); for (let i = 0; i < 7; i++) dot(-w + w * 2 * (i + 0.5) / 7, b - 2, w / 7, i > 3 ? '#25834f' : '#2f9e63'); }
            const cols = ['#ffcf3f', '#e5483d', '#fff', '#4c8dff']; for (let r = 0; r < 4; r++) for (let i = 0; i < 6 - r; i++) { const y = -84 - r * 106, w = 178 - r * 42, x = -w + 2 * w * (i + 0.5) / (6 - r), j = r * 6 + i; if (j % 2) dot(x, y - 14, 13, cols[j % 4]); else { c.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3 + j); dot(x, y + 6, 14, 'rgba(255,224,120,.5)'); dot(x, y + 6, 7, '#fff3b0'); c.globalAlpha = 1; } }
            at(0, -506, 46, -Math.PI / 2, () => { c.fillStyle = '#ffcf3f'; c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.45 : 1; c.lineTo(Math.cos(i * Math.PI / 5) * r, Math.sin(i * Math.PI / 5) * r); } c.fill(); }); });
        const g = tall ? [[-210, 130, 150, 190, '#2ea88a', '#ffe08a', '#23896f', '', 0.1], [-60, 175, 190, 150, '#4c8dff', '#fff', '#3a72d8', '#cfe0ff', 0.4], [235, 150, 180, 170, '#e5483d', '#ffe08a', '#c23530', '#ffa79c', 0.25]] : [[20, 140, 170, 215, '#2ea88a', '#ffe08a', '#23896f', '', 0.1], [560, 130, 210, 170, '#e5483d', '#ffe08a', '#c23530', '#ffa79c', 0.2], [545, -58, 130, 96, '#ffb62e', '#fff', '#e09412', '', 0.5], [215, 190, 230, 175, '#4c8dff', '#fff', '#3a72d8', '#cfe0ff', 0.38]];
        for (const [x, y, w, h, p, r, d, s, from] of g) { const u = land(late(a, from, from + 0.45)); if (late(a, from) > 0) { if (y > 0) oval(x + 8, fl + y, w * 0.6 * u, 12 * u, '#f0c79c'); at(x, fl + y - (1 - u) * hh * 2, 1, 0, () => gift(w, h, p, r, d, s)); } }
    });

    return { desk, castle: castleScene, stadium, casino, skyline, bitcoin, gifts, ball, ballAt, star, glint, colours: { GRASS, TURF, FELT, NIGHT, VOID, CREAM, LEATHER: '#8a3d1f' }, dive: (tall) => mapOf(tall).dive };
};
