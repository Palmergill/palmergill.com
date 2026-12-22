// The husky at the edge of the desk: hair by hair over a modelled head. node scripts/desk-art/husky.js
const { chromium } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const out = process.env.OUT || path.join(__dirname, '../../assets/desk'), HAIRS = Number(process.env.HAIRS || 420000);
const paint = (HAIRS) => {
  const X0 = -1.4, X1 = 1.4, Y0 = -1.0, Y1 = 1.5, K = 660, W = Math.round((X1 - X0) * K), H = Math.round((Y1 - Y0) * K), EDGE = -.56;
  let seed = 7; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, hyp = Math.hypot;
  const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return mix(mix(h2(i, j), h2(i + 1, j), u), mix(h2(i, j + 1), h2(i + 1, j + 1), u), v); };
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
  const ell = (x, y, z, cx, cy, cz, a, b, c) => { const p = (x - cx) / a, q = (y - cy) / b, r = (z - cz) / c, k0 = hyp(p, q, r), k1 = hyp(p / a, q / b, r / c); return k0 * (k0 - 1) / (k1 || 1e-6); };
  // ears: t runs base to tip, u across
  const earAt = (ax, y) => { const bx = .50, by = .62, tx = .645, ty = 1.36, dx = tx - bx, dy = ty - by, L = hyp(dx, dy), px = ax - bx, py = y - by, t = (px * dx + py * dy) / (L * L), s = (px * dy - py * dx) / L, w = .335 * Math.pow(clamp(1 - t, .0001, 1.2), .72) * (1 - .12 * ss(.3, 0, t)); return { t, u: s / w, w }; };
  const head = (x, y, z) => { const ax = Math.abs(x);
    let d = ell(ax, y, z, 0, .30, 0, .80, .60, .72);
    d = smin(d, ell(ax, y, z, .44, -.06, .02, .40, .47, .50), .25);
    d = smin(d, ell(ax, y, z, .27, .30, .50, .22, .17, .20), .16);
    d = smin(d, ell(ax, y, z, 0, .02, .62, .20, .26, .42), .2);
    d = smin(d, ell(ax, y, z, .10, -.25, .88, .235, .20, .42), .14);
    d = smin(d, ell(ax, y, z, 0, -.45, .66, .22, .13, .38), .1);
    // sockets
    d = Math.max(d, -ell(ax, y, z, .325, .10, .80, .15, .10, .16)) ; return d; };
  const ear = (x, y, z) => { const e = earAt(Math.abs(x), y); if (e.t < -.1) return 1; const zc = -.12 - .1 * e.t, c = .05 * (1 - e.u * e.u) * (e.t < 1 ? 1 : 0); return (hyp(e.u, (z - zc + c) / .10, Math.max(0, e.t - .96) * 12) - 1) * .07; };
  const chest = (x, y, z) => ell(x, y, z, 0, -.75, -.75, 1.12, .98, .55);
  const paw = (x, y, z) => { const ax = Math.abs(x) - .92; let d = ell(ax, y, z, 0, -.60, .9, .235, .15, .4); for (let i = 0; i < 4; i++) { const o = (i - 1.5) * .105; d = smin(d, ell(ax, y, z, o, -.70 + Math.abs(i - 1.5) * .018, 1.22, .062, .085, .13), .035); } return d; };
  const parts = [chest, ear, head, paw];
  const map = (x, y, z) => Math.min(head(x, y, z), ear(x, y, z), chest(x, y, z), paw(x, y, z));
  const cast = (f, x, y) => { let z = 1.7; for (let i = 0; i < 90; i++) { const d = f(x, y, z); if (d < .002) return z; z -= Math.max(d * .7, .002); if (z < -1.5) break; } return null; };
  const normal = (f, x, y, z) => { const e = .012, a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = hyp(a, b, c) || 1; return [a / l, b / l, c / l]; };
  const Lt = [-.52, .66, .55], light = (x, y, z, n) => { const l = Math.max(0, (n[0] * Lt[0] + n[1] * Lt[1] + n[2] * Lt[2] + .28) / 1.28); let ao = 1; for (const s of [.07, .16, .32]) ao -= clamp((s - map(x + n[0] * s, y + n[1] * s, z + n[2] * s)) / s) * .3; let sh = 1; for (let s = .1; s < 1.1; s *= 1.45) sh = Math.min(sh, clamp(.35 + map(x + Lt[0] * s, y + Lt[1] * s, z + Lt[2] * s) * 7 / s * .35 + .3)); return [l * sh, clamp(ao, .22, 1), Math.max(0, n[0] * .8 - n[1] * .1 + n[2] * .2)]; };
  // how white the coat is here: muzzle, cheeks, brows and chest, with a dark cap and widow's peak
  const white = (k, x, y, z) => { const ax = Math.abs(x), nz = (noise(x * 9 + 20, y * 9) - .5) * .09 + (noise(x * 34, y * 34 + 9) - .5) * .05; if (k === 0) return ss(.62, .42, ax + nz) * .9 + .08; if (k === 3) return 1; if (k === 1) return 0;
    const pts = [[0, .17], [.05, .19], [.13, .37], [.27, .47], [.40, .43], [.50, .27], [.62, .14], [.76, .0], [.9, -.2], [1.2, -.4]]; let b = -.4; for (let i = 1; i < pts.length; i++) if (ax <= pts[i][0]) { const t = (ax - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); b = mix(pts[i - 1][1], pts[i][1], t * t * (3 - 2 * t)); break; }
    let w = ss(.05, -.05, y - b + nz);
    // the grey smudge from the inner eye up to the peak, and a faint bridge
    w *= 1 - .75 * ss(.085, .02, hyp((ax - .215) * .8, (y - .20) * .55)) * ss(.02, .12, y); w *= 1 - .3 * ss(.1, .03, ax) * ss(-.12, .05, y); return w; };
  const cv = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }, sx = (x) => (x - X0) * K, sy = (y) => (Y1 - y) * K, gam = (v) => 255 * Math.pow(clamp(v / (1 + v * .16)), 1 / 2.2), rgb = (c, a = 1) => `rgba(${gam(c[0]) | 0},${gam(c[1]) | 0},${gam(c[2]) | 0},${a})`;
  const lit = (alb, [d, ao, fill], m = 1) => [alb[0] * (d * 1.28 + ao * .25 + fill * .13) * m, alb[1] * (d * 1.19 + ao * .24 + fill * .10) * m, alb[2] * (d * 1.06 + ao * .245 + fill * .075) * m];
  const EX = .325, EY = .085, eyeIn = (x, y, g = 0) => { const s = x < 0 ? -1 : 1, u = (x * s - EX), v = y - EY - u * .2, w = .118 + g, top = .086 + g, bot = .072 + g, k = 1 - (u / w) ** 2; if (k <= 0) return -1; return Math.min(top * Math.pow(k, .55) - v, v + bot * Math.pow(k, .6)); };

  const lidPath = (z, s, f, g = 0) => { z.beginPath(); for (let i = 0; i <= 60; i++) { const u = -(.118 + g) + (i / 60) * 2 * (.118 + g), k = Math.max(0, 1 - (u / (.118 + g)) ** 2), y = EY + u * .2 + (.086 + g) * Math.pow(k, .55); z[i ? 'lineTo' : 'moveTo'](sx(s * (EX + u)), sy(y)); } for (let i = 60; i >= 0; i--) { const u = -(.118 + g) + (i / 60) * 2 * (.118 + g), k = Math.max(0, 1 - (u / (.118 + g)) ** 2), y = EY + u * .2 - (.072 + g) * Math.pow(k, .6); z.lineTo(sx(s * (EX + u)), sy(y)); } z.closePath(); };
  const c = cv(), q = c.getContext('2d'), main = q; q.lineCap = 'round';
  // skin under the hair
  { const s = 3, w = Math.ceil(W / s), h = Math.ceil(H / s), t = document.createElement('canvas'); t.width = w; t.height = h; const tq = t.getContext('2d'), im = tq.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = X0 + (i + .5) * s / K, y = Y1 - (j + .5) * s / K; let bz = -9, bk = -1; parts.forEach((f, k) => { if (k === 0 && y < EDGE) return; const z = cast(f, x, y); if (z !== null && z > bz) { bz = z; bk = k; } }); if (bk < 0) continue; const n = normal(parts[bk], x, y, bz), wv = white(bk, x, y, bz), a = lit([mix(.05, .5, wv), mix(.05, .48, wv), mix(.055, .45, wv)], light(x, y, bz, n), .62), o = (j * w + i) * 4; im.data[o] = gam(a[0]); im.data[o + 1] = gam(a[1]); im.data[o + 2] = gam(a[2]); im.data[o + 3] = 255; }
    tq.putImageData(im, 0, 0); q.imageSmoothingQuality = 'high'; q.drawImage(t, 0, 0, w * s, h * s); }
  // dark skin round the eyes, nose and lips, before the hair closes over it
  const NX = 0, NY = -.165;
  const hairs = [];
  for (let i = 0; i < HAIRS; i++) {
    const x = X0 + rnd() * (X1 - X0), y = Y0 + rnd() * (Y1 - Y0); let bz = -9, k = -1;
    for (let j = 0; j < 4; j++) { if (j === 0 && y < EDGE - .02) continue; const z = cast(parts[j], x, y); if (z !== null && z > bz) { bz = z; k = j; } }
    if (k < 0) continue; if (k === 1 && (earAt(Math.abs(x), y).t < .02 || Math.abs(earAt(Math.abs(x), y).u) > 1.05)) continue; const z = bz, n = normal(parts[k], x, y, z), ax = Math.abs(x), sgn = x < 0 ? -1 : 1;
    const lid = k === 2 && eyeIn(x, y, .06) > 0, inEye = k === 2 && eyeIn(x, y, .022) > 0; if (k === 2 && hyp(x / .142, (y - NY) / .1) < 1) continue;
    let g, len, lift = .3, e = null;
    if (k === 2) { const mz = ss(.42, .2, hyp(x, y + .28)) * ss(.55, .8, z); g = [x * 1.25, (y - .02) * (y > 0 ? 1.1 : .75) - .10, z - 1.35]; const chk = ss(.35, .8, ax) * ss(.45, .0, y); g[1] -= chk * .45; g[0] += sgn * chk * .35; len = mix(.085, .05, mz) + .15 * ss(.42, .85, ax) * ss(.6, .1, y) + .05 * ss(-.42, -.55, y); lift = .28 + .15 * chk; const er = eyeIn(x, y, .09); if (er > 0) { len *= .5; } if (mz > .3 && y < -.1) { g[1] -= .25; } }
    else if (k === 1) { e = earAt(ax, y); const inner = Math.abs(e.u) < .66 && e.t < .84 && e.t > -.05; e.inner = inner; if (inner) { g = [-Math.sign(e.u) * sgn * .55 + sgn * .1, 1, .3]; len = .20 * (1 - e.t * .55) * (.55 + Math.abs(e.u)); lift = .5; } else { g = [sgn * (.16 + e.u * .22), 1, 0]; len = .055; lift = .2; } }
    else if (k === 0) { g = [x * .8, -.75, -.1]; len = .30; lift = .3; }
    else { const px = ax - .92; g = [px * sgn * .5, -.5, .5]; len = .05; lift = .2; }
    const dn = g[0] * n[0] + g[1] * n[1] + g[2] * n[2]; let t = [g[0] - n[0] * dn, g[1] - n[1] * dn, g[2] - n[2] * dn]; const l = hyp(...t) || 1; const cl = noise(x * 16 + k * 9, y * 16) - .5, c2 = noise(x * 45, y * 45 + 5) - .5, jit = .34;
    t = t.map((v, i2) => v / l + n[i2] * lift + (rnd() - .5) * jit + (i2 === 0 ? cl * .75 + c2 * .5 : i2 === 1 ? c2 * .4 : 0)); const tl = hyp(...t); t = t.map((v) => v / tl);
    let wv = white(k, x, y, z); if (rnd() < .05) wv = mix(wv, rnd(), .7); hairs.push({ lid, inEye, x, y, z, k, n, t, len: len * (.65 + rnd() * .7), wv: k === 2 && rnd() < .5 ? (wv > .5 ? Math.min(1, wv * 1.2) : wv * .8) : wv, r: rnd(), cl, e });
  }
  const order = [0, 1, 2, 3]; hairs.sort((a, b) => order[a.k] - order[b.k] || a.z - b.z);
  let clip = null;
  const shut = cv(), Z = shut.getContext('2d'); Z.lineCap = 'round'; for (const s of [-1, 1]) { Z.save(); lidPath(Z, s, 0, .04); Z.clip(); Z.drawImage(c, 0, 0); Z.restore(); }
  for (const o of hairs) {
    if (o.k !== clip) { if (clip === 0) q.restore(); clip = o.k; if (clip === 0) { q.save(); q.beginPath(); q.rect(0, 0, W, sy(EDGE)); q.clip(); } }
    const li = light(o.x, o.y, o.z, o.n), sp = (() => { const Hh = [-.33, .42, .85], d = o.t[0] * Hh[0] + o.t[1] * Hh[1] + o.t[2] * Hh[2]; return Math.pow(Math.max(0, 1 - d * d), 14); })();
    const v = .78 + o.r * .42 + o.cl * .35; let root = [mix(.062, .52, o.wv), mix(.060, .49, o.wv), mix(.062, .455, o.wv)], tip = [mix(.036, .93, o.wv), mix(.037, .905, o.wv), mix(.042, .865, o.wv)];
    if (o.wv < .5 && o.r > .76) tip = [.25, .24, .235]; if (o.e?.inner) { const deep = 1 - Math.abs(o.e.u); root = [.42, .33, .29]; tip = [.86 - deep * .30, .79 - deep * .34, .72 - deep * .34]; }
    const shade = (a, m) => { const r = lit(a, li, v * m), s = sp * li[0] * (.05 + .10 * o.wv); return [r[0] + s, r[1] + s, r[2] + s * 1.05]; };
    const x1 = o.x + o.t[0] * o.len * .5, y1 = o.y + o.t[1] * o.len * .5, dr = o.len * .16, x2 = o.x + o.t[0] * o.len + o.cl * dr, y2 = o.y + o.t[1] * o.len - dr * (o.k === 1 ? 0 : 1);
    for (const q of o.lid ? (o.inEye ? [Z] : [Z, main]) : [main]) {
    const wd = (o.k === 0 || o.len > .13 ? 2.5 : 2.0) * (.7 + o.r * .5);
    q.strokeStyle = rgb(shade(root, .8), .8); q.lineWidth = wd; q.beginPath(); q.moveTo(sx(o.x), sy(o.y)); q.lineTo(sx(x1), sy(y1)); q.stroke();
    q.strokeStyle = rgb(shade(tip, 1), .85); q.lineWidth = wd * .62; q.beginPath(); q.moveTo(sx(mix(o.x, x1, .7)), sy(mix(o.y, y1, .7))); q.quadraticCurveTo(sx(x1), sy(y1), sx(x2), sy(y2)); q.stroke(); }
  }
  // mouth
  const curve = (pts, w, col) => { q.strokeStyle = col; q.lineWidth = w * K; q.beginPath(); q.moveTo(sx(pts[0]), sy(pts[1])); q.bezierCurveTo(sx(pts[2]), sy(pts[3]), sx(pts[4]), sy(pts[5]), sx(pts[6]), sy(pts[7])); q.stroke(); };
  q.save(); q.filter = 'blur(5px)'; for (const s of [-1, 1]) { curve([0, -.345, s * .03, -.43, s * .13, -.435, s * .25, -.36], .034, 'rgba(38,28,26,.62)'); } curve([0, -.24, 0, -.28, 0, -.32, 0, -.35], .022, 'rgba(30,24,24,.75)'); q.filter = 'blur(1.5px)'; for (const s of [-1, 1]) curve([0, -.35, s * .035, -.425, s * .13, -.43, s * .235, -.367], .013, 'rgba(14,10,10,.92)'); q.restore();
  for (let i = 0; i < 1800; i++) { const s = rnd() < .5 ? -1 : 1, u = rnd() * .235, y = -.35 - .062 * Math.sin(clamp(u / .235) * 2.75) + .008 + rnd() * .03; const x = s * u; const w = (.85 + rnd() * .45) * (s < 0 ? 1.05 : .72); q.strokeStyle = rgb([w, w * .95, w * .89], .5); q.lineWidth = 1.6; q.beginPath(); q.moveTo(sx(x), sy(y)); q.lineTo(sx(x + s * .012 + (rnd() - .5) * .01), sy(y - .025 - rnd() * .02)); q.stroke(); }
  // nose leather
  { const w = Math.round(.345 * K), h = Math.round(.275 * K), t = document.createElement('canvas'); t.width = w; t.height = h; const tq = t.getContext('2d'), im = tq.createImageData(w, h);
    const inN = (u, v) => { const top = 1 - Math.pow(Math.abs(u) / 1.0, 2.6) * .55, wid = v > 0 ? 1 - v * v * .28 : 1 - Math.pow(-v, 1.7) * .62; return Math.min(wid - Math.abs(u), top * .92 - v, v + .95 - Math.abs(u) * .12); };
    const hgt = (u, v) => { const d = inN(u, v); let z = Math.sqrt(clamp(d * 1.7)) * .42; for (const s of [-1, 1]) { const a = (u - s * .46) / .27, b = (v + .10 - Math.abs(u) * .1) / .24; z -= .42 * Math.exp(-(a * a + b * b) * 2.2); const a2 = (Math.abs(u) - .80) / .28, b2 = (v + .22) / .10; z -= .13 * Math.exp(-(a2 * a2 + b2 * b2)); } z -= .10 * Math.exp(-((u / .045) ** 2)) * ss(.35, -.1, v); return z + .017 * noise(u * 26 + 40, v * 24 + 40) + .008 * noise(u * 60, v * 55); };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const u = (i / w * 2 - 1) * 1.2, v = -(j / h * 2 - 1) * 1.25, d = inN(u, v); if (d <= -.02) continue; const e = .012, z = hgt(u, v), gx = -(hgt(u + e, v) - z) / e, gy = -(hgt(u, v + e) - z) / e, l = hyp(gx, gy, 1.1), n = [gx / l, gy / l, 1.1 / l]; const df = Math.max(0, n[0] * Lt[0] + n[1] * Lt[1] + n[2] * Lt[2]), hz = [-.29, .50, .82], s = Math.max(0, n[0] * hz[0] + n[1] * hz[1] + n[2] * hz[2]), hole = Math.max(...[-1, 1].map((k) => Math.exp(-((((u - k * .46) / .2) ** 2) + (((v + .12) / .17) ** 2)) * 1.6))); const m = 1 - hole * .93, a = [(.030 + .055 * df) * m + Math.pow(s, 38) * .30 * m + Math.pow(s, 7) * .035 * m, 0, 0]; a[1] = a[0] * .96; a[2] = a[0] * 1.0; const o = (j * w + i) * 4; im.data[o] = gam(a[0]); im.data[o + 1] = gam(a[1]); im.data[o + 2] = gam(a[2]); im.data[o + 3] = 255 * ss(-.02, .06, d); }
    tq.putImageData(im, 0, 0); q.drawImage(t, sx(NX) - w / 2, sy(NY) - h / 2); }
  // short hairs lapping the nose's top edge
  for (let i = 0; i < 1500; i++) { const a = rnd() * Math.PI, x = Math.cos(a) * .146, y = NY + .012 + Math.sin(a) * .1; const w = (.7 + rnd() * .5) * (x < 0 ? 1.05 : .8); q.strokeStyle = rgb([w, w * .95, w * .89], .5); q.lineWidth = 1.5; q.beginPath(); q.moveTo(sx(x * .98), sy(y - .004)); q.lineTo(sx(x * 1.18 + (rnd() - .5) * .01), sy(y + Math.sin(a) * .03 + (rnd() - .5) * .012)); q.stroke(); }
  // claws
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = s * .92 + (i - 1.5) * .105, y = -.775 + Math.abs(i - 1.5) * .016; const g = q.createRadialGradient(sx(x) - 5, sy(y) - 6, 1, sx(x), sy(y), 17); g.addColorStop(0, '#8d8178'); g.addColorStop(.5, '#3b332f'); g.addColorStop(1, '#1d1816'); q.fillStyle = g; q.beginPath(); q.ellipse(sx(x), sy(y), 11, 17, 0, 0, 7); q.fill(); }

  // --- eyes: shut first (a copy), then open with a hole for the iris to move behind
  const z = Z; for (const s of [-1, 1]) {
    const lid = (w, col, f) => { z.save(); z.filter = f; z.strokeStyle = col; z.lineWidth = w; z.beginPath(); for (let i = 0; i <= 40; i++) { const u = -.122 + i / 40 * .25; z[i ? 'lineTo' : 'moveTo'](sx(s * (EX + u)), sy(EY + u * .2 - .045 + 2.6 * u * u)); } z.stroke(); z.restore(); }; lid(24, 'rgba(40,30,27,.6)', 'blur(6px)'); lid(9, '#120d0c', 'blur(1px)');
}
  for (const s of [-1, 1]) { q.save(); q.filter = 'blur(6px)'; lidPath(q, s, 0, .03); q.fillStyle = 'rgba(28,20,18,.78)'; q.fill(); q.filter = 'blur(1.5px)'; lidPath(q, s, 0, .016); q.fillStyle = '#0f0b0b'; q.fill(); q.restore();
    // wet rim
    q.save(); q.filter = 'blur(1px)'; lidPath(q, s, 0, .006); q.strokeStyle = 'rgba(150,130,125,.35)'; q.lineWidth = 2; q.stroke(); q.restore();
    q.save(); q.globalCompositeOperation = 'destination-out'; lidPath(q, s, 0); q.fill(); q.restore();
    // lid shadow and the window's reflection sit on the eye, and stay put as it turns
    q.save(); lidPath(q, s, 0); q.clip(); const g = q.createLinearGradient(0, sy(EY + .09), 0, sy(EY - .02)); g.addColorStop(0, 'rgba(8,8,14,.88)'); g.addColorStop(.45, 'rgba(8,10,18,.35)'); g.addColorStop(1, 'rgba(8,10,18,0)'); q.fillStyle = g; q.fillRect(sx(s * EX) - .2 * K, sy(EY + .2), .4 * K, .4 * K);
    q.filter = 'blur(1.6px)'; q.translate(sx(s * EX - .03), sy(EY + .034)); q.rotate(-.12); q.fillStyle = 'rgba(248,251,255,.94)'; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) q.fillRect(-15 + a * 16, -13 + b * 14, 14, 12); q.filter = 'blur(5px)'; q.fillStyle = 'rgba(190,215,240,.28)'; q.beginPath(); q.ellipse(38, 44, 24, 10, -.5, 0, 7); q.fill(); q.restore();
}
  // whiskers, on both
  for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, a = rnd(), x = s * (.14 + rnd() * .14), y = -.24 - rnd() * .12, L = .32 + rnd() * .34; q.strokeStyle = `rgba(250,248,242,${.4 + rnd() * .35})`; q.lineWidth = 2; q.beginPath(); q.moveTo(sx(x), sy(y)); q.quadraticCurveTo(sx(x + s * L * .55), sy(y + (a - .35) * .16), sx(x + s * L), sy(y + (a - .5) * .4 - .06)); q.stroke(); }

  // iris
  const I = 300, ic = document.createElement('canvas'); ic.width = ic.height = I; const ig = ic.getContext('2d'), ii = ig.createImageData(I, I); for (let j = 0; j < I; j++) for (let i = 0; i < I; i++) { const u = (i + .5) / I * 2 - 1, v = (j + .5) / I * 2 - 1, r = hyp(u, v), a = Math.atan2(v, u); if (r > 1) continue; const fib = noise(a * 26 + 90, r * 5) * .55 + noise(a * 60 + 300, r * 9) * .45, P = .40; let col = [mix(.16, .50, fib), mix(.40, .74, fib), mix(.66, .95, fib)]; const col2 = ss(.62, .44, r) * .55; col = [mix(col[0], .72, col2), mix(col[1], .84, col2), mix(col[2], .90, col2)]; const limb = ss(.72, .97, r), pup = ss(P + .03, P - .015, r); const dark = (1 - limb * .88) * (1 - pup) * (.72 + .42 * ss(-.7, .9, v)); const o = (j * I + i) * 4; ii.data[o] = gam(col[0] * dark * .8 + .003); ii.data[o + 1] = gam(col[1] * dark * .8 + .003); ii.data[o + 2] = gam(col[2] * dark * .8 + .005); ii.data[o + 3] = 255 * ss(1, .97, r); } ig.putImageData(ii, 0, 0);
  // tongue
  const tc = document.createElement('canvas'); tc.width = 220; tc.height = 300; { const t = tc.getContext('2d'); t.beginPath(); t.moveTo(35, 10); t.bezierCurveTo(20, 120, 12, 285, 110, 288); t.bezierCurveTo(208, 285, 200, 120, 185, 10); t.closePath(); const g = t.createLinearGradient(20, 0, 200, 60); g.addColorStop(0, '#e58a8d'); g.addColorStop(.45, '#d66f76'); g.addColorStop(1, '#a94a55'); t.fillStyle = g; t.fill(); t.clip(); t.filter = 'blur(6px)'; const d = t.createLinearGradient(0, 0, 0, 120); d.addColorStop(0, 'rgba(50,8,14,.9)'); d.addColorStop(1, 'rgba(50,8,14,0)'); t.fillStyle = d; t.fillRect(0, 0, 220, 130); t.strokeStyle = 'rgba(120,35,48,.65)'; t.lineWidth = 9; t.beginPath(); t.moveTo(110, 20); t.quadraticCurveTo(104, 130, 110, 235); t.stroke(); t.strokeStyle = 'rgba(255,225,225,.55)'; t.lineWidth = 12; t.beginPath(); t.moveTo(58, 110); t.quadraticCurveTo(46, 190, 66, 240); t.stroke(); t.filter = 'none'; for (let i = 0; i < 2600; i++) { t.fillStyle = rnd() < .5 ? 'rgba(255,200,200,.10)' : 'rgba(110,30,40,.10)'; t.beginPath(); t.arc(rnd() * 220, rnd() * 300, 2, 0, 7); t.fill(); } }
  const save = (a, w, h, ql = .86) => { const o = document.createElement('canvas'); o.width = w; o.height = h; const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, w, h); return o.toDataURL('image/webp', ql); };
  return { husky: save(c, W / 2, H / 2), 'husky-shut': save(shut, W / 2, H / 2), 'husky-iris': save(ic, 100, 100, .92), 'husky-tongue': save(tc, 110, 150) };
};
(async () => { fs.mkdirSync(out, { recursive: true }); const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), p = await b.newPage(); p.on('console', (m) => console.log(m.text())); await p.setContent('<p>'); const t = Date.now(); const r = await p.evaluate(paint, HAIRS); for (const k in r) { const f = Buffer.from(r[k].split(',')[1], 'base64'); fs.writeFileSync(path.join(out, k + '.webp'), f); console.log(k, (f.length / 1024).toFixed(0) + 'KB'); } console.log(((Date.now() - t) / 1000).toFixed(0) + 's'); await b.close(); })().catch((e) => { console.error(e); process.exit(1); });
