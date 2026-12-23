#!/usr/bin/env node
// Draws the About page's three pictures as flat shapes, in the homepage's style, and writes them to assets/about/.
//   shore.svg    carries the lake in palmer-lake.jpeg on past its right edge. It is laid out in the photo's own pixels, so its
//                horizon, hills, half-cropped dock and colours pick up where the photo stops.
//   journey.svg  Ohio, Boulder and Austin on one ground line. x 0-1240 is the page's column, 105 units to a year from mid-2015,
//                so each place stands over the years spent there.
//   night.svg    the shore again, after dark.
// Run `node scripts/draw-about-scenes.mjs` after a change.
import { writeFileSync } from 'node:fs';

const OUT = new URL('../assets/about/', import.meta.url);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const n = (v) => String(Math.round(v * 10) / 10);

// ---- the pen
let ids = 0;
const line = (pts) => { let d = ''; for (let i = 0; i < pts.length; i += 2) d += `${i ? 'L' : 'M'}${n(pts[i])} ${n(pts[i + 1])}`; return d; };
const path = (d, f, more = '') => `<path d="${d}" fill="${f}"${more}/>`;
const shape = (pts, f, more) => path(line(pts) + 'z', f, more);
const box = (x, y, w, h, f, more = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${f}"${more}/>`;
const oval = (x, y, rx, ry, f, more = '') => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${f}"${more}/>`;
const stroke = (d, f, w, more = '') => `<path d="${d}" fill="none" stroke="${f}" stroke-width="${w}"${more}/>`;
const lens = (x, y, l, h) => `M${n(x - l)} ${n(y)}Q${n(x)} ${n(y - h)} ${n(x + l)} ${n(y)}Q${n(x)} ${n(y + h)} ${n(x - l)} ${n(y)}`;
const down = (y0, y1, stops) => { const id = `g${ids++}`; return [`url(#${id})`, `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y0}" y2="${y1}">${stops.map(([at, f, a = 1]) => `<stop offset="${at}" stop-color="${f}"${a < 1 ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`]; };
const glow = (x, y, r, stops) => { const id = `g${ids++}`; return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${r}">${stops.map(([at, f, a]) => `<stop offset="${at}" stop-color="${f}" stop-opacity="${a}"/>`).join('')}</radialGradient>` + `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`; };
const save = (name, [x, y, w, h], body) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}">${body}</svg>\n`; writeFileSync(new URL(name, OUT), svg); console.log(name, `${Math.round(svg.length / 1024)} KB`); };
const flip = (pts) => { const out = []; for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]); return out; };

// ---- hills covered in oak and juniper: a line whose edge is made of treetops
const canopy = (r, x0, x1, y, size, base, f) => {
    let x = x0, d = `M${n(x0)} ${base}L${n(x0)} ${n(y(x0))}`;
    while (x < x1) { const w = size * (0.35 + 1.1 * r() ** 1.6), to = x + w, up = size * (0.12 + 0.42 * r() ** 2), sit = r() * size * 0.22; d += `C${n(x + w * 0.08)} ${n(y(x) - up * 1.1)} ${n(x + w * (0.35 + r() * 0.2))} ${n(y(x + w / 2) - up * 1.5)} ${n(x + w * 0.62)} ${n(y(x + w * 0.6) - up)}S${n(to - w * 0.04)} ${n(y(to) - up * 0.5)} ${n(to)} ${n(y(to) + sit)}`; x = to; }
    return path(`${d}L${n(x)} ${base}z`, f);
};
const swell = (seed, lift, wave) => { const r = dice(seed), a = r() * 9, b = r() * 9; return (x) => lift * (0.62 + 0.26 * Math.sin(x / wave + a) + 0.12 * Math.sin(x / wave * 2.7 + b)); };

// ---- long flat clouds, as on the homepage: a level foot, a heaped top, streaks off either end
const cloud = (x, y, w, k, seed, top, low) => {
    const r = dice(seed), id = `c${ids++}`, puffs = Array.from({ length: 9 }, (_, i) => { const t = (i + 0.5) / 9 - 0.5; return [t * w * 0.84, (0.25 - t * t) * 4 * (0.55 + r() * 0.6)]; });
    return `<clipPath id="${id}"><path d="M${x - w} ${y - 120}h${w * 2}v121h${-w * 2}z"/></clipPath>` + path(lens(x - w * 0.18, y + 5, w * 0.62, 4 * k) + lens(x + w * 0.24, y + 10, w * 0.5, 3 * k), low)
        + `<g clip-path="url(#${id})">${puffs.map(([dx, h]) => oval(x + dx, y + 1, w * 0.095 + h * 5, 25 * k * h + 3, top)).join('')}${puffs.map(([dx, h]) => oval(x + dx - w * 0.012, y + 3, w * 0.1 + h * 4, 12 * k * h + 2, low)).join('')}</g>`
        + path(lens(x, y + 1, w * 0.56, 3.4 * k), low) + path(lens(x - w * 0.42, y - 10 * k, w * 0.2, 2.2 * k) + lens(x + w * 0.46, y - 15 * k, w * 0.16, 2 * k), top);
};

// ---- the lake shore, by day and by night. Coordinates are the photo's pixels; it is 768 wide with its waterline at 527
const LINE = 527, X0 = 640, X1 = 3640;
const shore = (sky, ink, night, seam) => {
    const r = dice(5); let out = '', defs = '';
    const put = ([url, def]) => { defs += def; return url; };
    out += box(X0, 0, X1 - X0, LINE + 2, put(down(0, LINE, sky)));
    if (seam) defs += `<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="740" x2="1240"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="seam"><path d="M${X0} 0h700v${LINE + 2}h-700z" fill="url(#fade)"/></mask>`, out += box(X0, 0, 700, LINE + 2, put(down(0, LINE, seam)), ' mask="url(#seam)"');
    if (night) {
        let dots = ['', '', '']; for (let i = 0; i < 420; i++) { const x = X0 + r() * (X1 - X0), y = r() ** 1.4 * 440, s = 0.7 + r() ** 5 * 1.9; dots[i % 3] += `M${n(x - s)} ${n(y)}a${n(s)} ${n(s)} 0 1 0 ${n(2 * s)} 0a${n(s)} ${n(s)} 0 1 0 ${n(-2 * s)} 0`; }
        out += dots.map((d, i) => path(d, ['#fdf0d5', '#c9d8ef', '#fff'][i], ` opacity="${[0.8, 0.55, 0.35][i]}"`)).join('');
    } else {
        for (const [x, y, w, k, s] of [[1660, 402, 250, 0.7, 12], [2300, 372, 330, 0.8, 5], [2900, 396, 280, 0.7, 21], [1180, 432, 210, 0.42, 8]]) out += `<g opacity=".8">${cloud(x, y, w, k, s, '#fbeedd', '#f0c9ae')}</g>`;
    }
    // three folds of hill, each nearer and darker; the first starts at the height the photo's hill leaves its edge
    const rise = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
    const far = swell(41, 92, 330), mid = swell(17, 74, 260), near = swell(63, 50, 200);
    out += canopy(dice(1), X0, X1, (x) => LINE - 22 - far(x) * rise(700, 1150, x), 16, LINE + 2, ink.far);
    out += canopy(dice(2), X0, X1, (x) => LINE - 26 - mid(x) * rise(700, 1300, x) * 0.9, 19, LINE + 2, ink.mid);
    // limestone showing between the trees
    const bluff = dice(33); for (const x of [1230, 1318, 1790, 1860, 2440, 2530, 3100]) { const w = 34 + bluff() * 46, y = LINE - 8 - bluff() * 10; out += shape([x, y, x + w * 0.12, y - 11, x + w * 0.45, y - 14, x + w * 0.8, y - 9, x + w, y, x + w * 0.6, y + 4], ink.rock); }
    out += canopy(dice(3), X0, X1, (x) => LINE - 9 - Math.max(0, near(x) - 14) * rise(900, 1500, x) - 26 * (1 - rise(690, 960, x)), 15, LINE + 2, ink.near);
    out += shape([X0, LINE - 7, 860, LINE - 8, 1120, LINE - 2, 1120, LINE + 2, X0, LINE + 2], ink.bank);
    // the water, with the hills hanging in it
    out += box(X0, LINE, X1 - X0, 1024 - LINE, put(down(LINE, 1024, ink.water)));
    let mirror = ''; for (let i = 0; i < 520; i++) { const t = r() ** 1.7, x = X0 + r() * (X1 - X0), y = LINE + 1 + t * 78; mirror += lens(x, y, (26 + r() * 52) * (1 - t * 0.5), 1.3 + t * 1.8); }
    out += path(mirror, ink.mid, ` opacity="${night ? 0.5 : 0.34}"`);
    const ripple = (count, f, a, from) => { let d = ''; for (let i = 0; i < count; i++) { const t = from + (1 - from) * r(), k = 0.25 + t * t * 1.7; d += lens(X0 + r() * (X1 - X0), LINE + 6 + t * 490, (18 + r() * 60) * k, (0.8 + r() * 1.1) * k * 1.6); } out += path(d, f, ` opacity="${a}"`); };
    ripple(420, ink.glint, night ? 0.16 : 0.55, 0.05); ripple(380, ink.trough, night ? 0.35 : 0.3, 0.2);
    // the dock the photo cuts in half: its roof meets the edge at 520, its deck at 546
    out += shape([738, 519, 748, 513, 842, 513, 850, 519], ink.roof) + box(738, 519, 112, 3.4, ink.eave);
    for (const x of [748, 790, 838]) out += box(x, 522, 2.6, 24, ink.post);
    out += box(716, 543, 142, 6.5, ink.deck) + box(716, 549.5, 142, 2.5, ink.eave) + shape([764, 543, 768, 536, 818, 535, 826, 543], ink.hull) + shape([782, 535.5, 788, 529, 802, 529, 806, 535.3], ink.glass);
    out += path(lens(788, 558, 74, 3.4) + lens(796, 565, 56, 2.6) + lens(780, 572, 38, 2), ink.eave, ' opacity=".45"');
    // two boats under sail
    for (const [x, y, k] of [[1488, 556, 1], [2210, 546, 0.7]]) {
        const at = (pts) => pts.map((v, i) => (i % 2 ? y : x) + v * k);
        out += shape(at([0, -4, 0, -58, 25, -7]), ink.sail) + shape(at([-3, -6, -3, -50, -19, -8]), ink.jib) + shape(at([-24, -3, 27, -3, 19, 4, -16, 4]), ink.hull) + path([10, 17, 25, 34].map((dy, i) => lens(x + 3 * k, y + dy * k, (19 - i * 4) * k, 2 * k)).join(''), ink.sail, ' opacity=".5"');
    }
    if (night) {
        const lights = dice(8); let lamps = '', trail = '';
        for (let i = 0; i < 46; i++) { const x = 900 + lights() * 2760, y = LINE - 5 - lights() ** 1.6 * 46; lamps += `M${n(x)} ${n(y)}h3v-3h-3z`; if (y > LINE - 24) trail += lens(x + 1.5, LINE + 7, 5, 1.1) + lens(x + 1.5, LINE + 14, 7, 1.2) + lens(x + 1.5, LINE + 23, 5, 1.2); }
        out += path(lamps, '#ffd676') + path(trail, '#ffcf7a', ' opacity=".5"') + glow(792, 528, 60, [[0, '#ffd27a', 0.6], [1, '#ffc060', 0]]) + oval(792, 525, 3, 2.4, '#fff0c4');
    }
    return defs + out;
};
save('shore.svg', [X0, 0, X1 - X0, 1024], shore(
    [[0, '#98bee6'], [0.23, '#9cc2e4'], [0.38, '#a8c9e6'], [0.53, '#b3cee3'], [0.68, '#c2d2da'], [0.78, '#d5d5d2'], [0.88, '#e6d2c5'], [1, '#f1cdb0']],
    { far: '#8fa3b2', mid: '#64808f', near: '#405c6d', bank: '#7b979b', rock: '#c9c4ba', water: [[0, '#93abb6'], [0.05, '#c0ced8'], [0.2, '#c5ced6'], [0.36, '#bfccd5'], [0.52, '#a9c0cc'], [0.7, '#8ea9ba'], [0.86, '#7893a4'], [1, '#6b8494']], glint: '#e8edf0', trough: '#5f7e94', roof: '#a9bccb', eave: '#48606f', post: '#6b7f8c', deck: '#7c8f99', hull: '#f3f1ea', glass: '#48606f', sail: '#fffaf0', jib: '#f0d9c0' }, false,
    // the sky exactly as it is down the photo's right edge, giving way to the warmer one above
    [[0, '#98bee6'], [0.23, '#9cc2e4'], [0.38, '#a8c9e6'], [0.53, '#b3cee3'], [0.68, '#c0d1d9'], [0.76, '#d3d4d3'], [0.84, '#cbced1'], [0.92, '#cbcacd'], [1, '#cdcbcf']]));
save('night.svg', [X0, 0, X1 - X0, 1024], shore(
    [[0, '#131c33'], [0.45, '#1b2a4a'], [0.75, '#2c4367'], [0.92, '#4b6182'], [1, '#6d7488']],
    { far: '#2f4260', mid: '#203250', near: '#15223c', bank: '#1a2a45', rock: '#4a5a73', water: [[0, '#3f5575'], [0.1, '#2b4164'], [0.45, '#1b2b4a'], [1, '#131c33']], glint: '#a9bfe0', trough: '#0f182c', roof: '#33476a', eave: '#0f182c', post: '#4a5f82', deck: '#3a4d6e', hull: '#8494ae', glass: '#ffd676', sail: '#7f90ad', jib: '#66789a' }, true));

// ---- mountains and spruce, drawn the way shared/home-landscape.js draws them
const crooked = (r, x0, y0, x1, y1, k, amp) => { const out = [x0, y0]; for (let i = 1; i < k; i++) { const t = i / k, w = amp * Math.min(1, 4 * t * (1 - t) + 0.25); out.push(lerp(x0, x1, t) + (r() - 0.5) * w * 2, lerp(y0, y1, t) + (r() - 0.5) * w * 0.7); } out.push(x1, y1); return out; };
const mountain = ({ seed, x, y, left, right, snow, ink, base }) => { // lit from the left
    const r = dice(seed), h = base - y;
    const side = (dir, w) => { const pts = [x, y]; for (let i = 1; i <= 18; i++) { const t = i / 18; pts.push(x + dir * w * (t ** 1.15 + (r() - 0.5) * 0.03), y + h * clamp(t ** 0.88 + (r() - 0.6) * 0.04)); } pts.push(x + dir * w, base); return pts; };
    const L = side(-1, left), R = side(1, right), body = [...flip(L), ...R.slice(2)], spine = crooked(r, x, y, x + right * 0.18, base, 9, h * 0.05), shade = [[...spine, ...flip(R)]], light = [];
    const spur = (px, py, len, tilt, fat) => { const ex = px + tilt * len, ey = Math.min(base, py + len); return [...crooked(r, px, py, ex, ey, 4, 2 + len * 0.03), ...flip(crooked(r, px + fat * 0.12, py + len * 0.06, ex + fat, ey, 4, 3 + len * 0.03))]; };
    for (let i = 1; i < 8; i++) { const px = spine[i * 2], py = spine[i * 2 + 1], t = i / 9; shade.push(spur(px - 1, py - 3, h * (0.24 + r() * 0.25), -(0.45 + r() * 0.4), h * 0.05 + h * 0.13 * t)); if (i % 2) light.push(spur(px + 2, py, h * (0.18 + r() * 0.2), 0.5 + r() * 0.3, -h * (0.03 + 0.08 * t))); }
    for (let i = 3; i < 15; i += 3) shade.push(spur(L[i * 2], L[i * 2 + 1] + 1, h * (0.14 + r() * 0.2), r() * 0.4 - 0.4, h * (0.04 + r() * 0.07)));
    const id = `m${ids++}`, edge = []; for (let t = 0, tip = false; t < 1.06; t += tip ? 0.02 + r() * 0.02 : 0.03 + r() * 0.05, tip = !tip) edge.push(x - left + (left + right) * t, y + h * (snow + (t > 0.5 ? 0.1 : 0) + (tip ? 0.04 + 0.2 * r() : -0.06 * r())));
    const all = (a, b, c) => shape(body, a) + shade.map((s) => shape(s, b)).join('') + light.map((s) => shape(s, c)).join('');
    return `<clipPath id="${id}"><path d="${line(body)}z"/></clipPath><clipPath id="${id}s"><path d="${line([x - left, y - 9, ...edge, x + right, y - 9])}z"/></clipPath><g clip-path="url(#${id})">${all(ink.rock, ink.shade, ink.spur)}<g clip-path="url(#${id}s)">${all(ink.snow, ink.snowShade, ink.snowSpur)}</g></g>`;
};
const spruce = (r, x, y, h, f, lit) => {
    const k = Math.round(clamp(h / 6, 5, 11)), w = h * (0.17 + r() * 0.05), half = (s, m, inn) => { const pts = []; for (let i = 0; i < k; i++) { const t = (i + 1) / k, o = w * (0.08 + 0.92 * t ** 0.82) * (0.74 + r() * 0.42) * m; pts.push(x + s * o, y - h + h * 0.93 * t + o * 0.16, x + s * o * inn, y - h + h * 0.93 * t - h * 0.006); } return pts; };
    return box(x - h * 0.012, y - h * 0.2, h * 0.024, h * 0.2 + 1, f) + shape([x, y - h, ...half(1, 1, 0.42), ...flip(half(-1, 1, 0.42))], f) + (lit ? shape([x - w * 0.03, y - h * 0.97, ...half(-1, 0.86, 0.5), x - w * 0.3, y - h * 0.1], lit) : '');
};
const oak = (r, x, y, h, f, lit) => { // a round crown in a few lobes, lit from the left
    let a = '', b = ''; for (let i = 0; i < 6; i++) { const t = i / 5 - 0.5, rx = h * (0.24 + r() * 0.1), cy = y - h * (0.58 + 0.2 * (1 - 4 * t * t)) + r() * h * 0.06; a += oval(x + t * h * 0.8, cy, rx, rx * 0.86, f); if (i < 4) b += oval(x + t * h * 0.8 - rx * 0.2, cy - rx * 0.24, rx * 0.62, rx * 0.48, lit); }
    return shape([x - h * 0.05, y + 1, x - h * 0.025, y - h * 0.5, x + h * 0.03, y - h * 0.5, x + h * 0.055, y + 1], '#5a4438') + a + b;
};

// ---- the journey
const G = 300, A = -1080, B = 2320; { // G is the ground line
    let out = '', defs = ''; const r = dice(14), put = ([url, def]) => { defs += def; return url; };
    const bell = (x, m, s) => Math.exp(-(((x - m) / s) ** 2));
    const land = (x0, x1, y, f) => { const pts = [x0, G]; for (let x = x0; x <= x1; x += 8) pts.push(x, y(x)); pts.push(x1, G); return shape(pts, f); };
    // far country: low in Ohio, the Rockies, low again across the plains, then hills
    out += land(A, 420, (x) => G - 44 - 16 * Math.sin(x / 150) - 8 * Math.sin(x / 61), '#c9dbd3');
    const DAY = { rock: '#a9b4c0', shade: '#7b8fa5', spur: '#93a3b3', snow: '#ffffff', snowShade: '#b6c9dc', snowSpur: '#e6eef5' };
    for (const m of [[7, 214, 138, 170, 190, 0.44], [23, 574, 122, 190, 210, 0.4], [31, 318, 84, 220, 210, 0.46], [52, 466, 44, 250, 260, 0.46]]) out += mountain({ seed: m[0], x: m[1], y: m[2], left: m[3], right: m[4], snow: m[5], ink: DAY, base: G });
    out += land(600, B, (x) => G - 24 - 30 * clamp((x - 820) / 200) * (0.9 + 0.5 * Math.sin(x / 120)) - 8 * clamp((x - 640) / 60) * Math.sin(x / 90), '#bccfd0');

    // Ohio: folded fields, a red barn, its silo
    out += land(A, 300, (x) => G - 30 - 15 * Math.sin(x / 118 + 1) - 5 * Math.sin(x / 40), '#a9c48c');
    out += land(A, 250, (x) => G - 13 - 9 * Math.sin(x / 96 + 3.4), '#e2c877');
    let rows = ''; for (let i = -40; i < 12; i++) rows += `M${i * 27} ${G}q8 -9 22 -13`; out += stroke(rows, '#c9a94f', 2);
    for (const [x, h] of [[-960, 52], [-905, 40], [-700, 58], [-640, 44], [-420, 50], [-300, 62], [-240, 44], [-150, 56], [-92, 40], [-34, 60], [14, 42], [126, 46]]) out += oak(r, x, G - 4, h, '#6d9468', '#8fb07b');
    out += box(82, G - 78, 17, 78, '#dfe5ea') + box(91, G - 78, 8, 78, '#b9c5cf') + path(`M82 ${G - 78}a8.5 9 0 0 1 17 0z`, '#8fa1b0');
    out += shape([34, G, 34, G - 34, 41, G - 51, 57, G - 61, 73, G - 51, 80, G - 34, 80, G], '#b8493a') + shape([30, G - 33, 38, G - 52, 57, G - 65, 76, G - 52, 84, G - 33, 79, G - 33, 72, G - 49, 57, G - 59, 42, G - 49, 35, G - 33], '#5d4b4d');
    out += box(48, G - 25, 18, 25, '#8f3329') + stroke(`M48 ${G - 25}h18v25M48 ${G - 25}v25M48 ${G - 25}l18 25M66 ${G - 25}l-18 25`, '#f6e9dc', 1.6) + box(53, G - 46, 8, 8, '#f6e9dc');

    // Boulder: the Flatirons, leaning back against a dark green mountain
    out += canopy(dice(6), 96, 690, (x) => G + 3 - 112 * bell(x, 330, 110) - 66 * bell(x, 490, 92), 10, G + 4, '#5b7f72');
    const slab = (x, w, h, seed) => { // a tilted plate: one long lit face up to a broken crest, a thin shaded edge, cracks running with the slope
        const q = dice(seed), y = G - 6, crest = [x, y, x + w * 0.16, y - h * 0.3, x + w * 0.2, y - h * 0.29, x + w * 0.4, y - h * 0.68, x + w * 0.45, y - h * 0.66, x + w * 0.6, y - h, x + w * 0.66, y - h * 0.93], back = [x + w * 0.7, y - h * 0.74, x + w * 0.76, y - h * 0.7, x + w * 0.84, y - h * 0.4, x + w * 0.92, y - h * 0.34, x + w, y];
        let crack = ''; for (let i = 0; i < 6; i++) { const t = 0.14 + i * 0.12 + q() * 0.05, l = 0.35 + q() * 0.4; crack += `M${n(x + w * t)} ${y}L${n(x + w * (t + (0.62 - t) * l))} ${n(y - h * 0.92 * l)}`; }
        return shape([...crest, ...back], '#d08a68') + shape([x + w * 0.6, y - h, x + w * 0.66, y - h * 0.93, ...back, x + w * 0.8, y, x + w * 0.74, y - h * 0.36, x + w * 0.65, y - h * 0.52], '#9a5643') + stroke(crack, '#b26b51', 1.5, ' stroke-linecap="round"');
    };
    for (const s of [[402, 92, 70, 4], [346, 104, 94, 3], [280, 112, 112, 2], [222, 100, 94, 1], [176, 82, 62, 5]]) out += slab(...s);
    out += land(150, 700, (x) => G - 26 * bell(x, 340, 190), '#7fa283');
    for (let x = 158; x < 620; x += 5 + r() * 13) { const h = 20 + r() * 26 + 16 * bell(x, 560, 60); out += spruce(r, x, G - 2 + r() * 3 - 10 * bell(x, 330, 160) * r(), h, r() < 0.5 ? '#2f5d57' : '#3f7065', '#6d9a80'); }

    // the plains between, and their wind
    out += land(596, 960, (x) => G - 11 * Math.sin(clamp((x - 596) / 364) * Math.PI), '#dcc98a');
    for (const [x, h, turn] of [[668, 104, 12], [724, 82, 50], [770, 118, 84], [822, 74, 30]]) { out += shape([x - 1.9, G - 4, x - 0.9, G - h, x + 0.9, G - h, x + 1.9, G - 4], '#fbfcfd') + shape([x + 0.2, G - 4, x + 0.2, G - h, x + 0.9, G - h, x + 1.9, G - 4], '#a9bccb'); for (let i = 0; i < 3; i++) out += `<path transform="translate(${x} ${G - h}) rotate(${turn + i * 120})" d="M-1.300 0L-.4 ${n(-h * 0.4)}H.5L1.800 -6z" fill="#fbfcfd" stroke="#a9bccb" stroke-width=".5"/>`; out += oval(x, G - h, 2, 2, '#8fa1b0'); }

    // Austin: limestone hills, the lake, and the 360 bridge across it
    out += canopy(dice(9), 826, B, (x) => G - 12 * clamp((x - 826) / 60) - 62 * bell(x, 940, 70) - 74 * bell(x, 1290, 90) - 40 * bell(x, 1600, 160) - 52 * bell(x, 2050, 200), 13, G, '#8aa886');
    out += box(930, G - 12, 360, 12, put(down(G - 12, G, [[0, '#a9cde0'], [1, '#6fa3c0']])));
    out += shape([874, G, 884, G - 46, 912, G - 53, 946, G - 48, 962, G - 26, 972, G], '#efe3cb') + shape([912, G - 53, 946, G - 48, 962, G - 26, 972, G, 934, G, 926, G - 24], '#d2bf9f') + stroke(`M880 ${G - 30}l46 -5 36 8M877 ${G - 14}l52 -4 40 6`, '#bda883', 1.4);
    out += shape([1240, G, 1250, G - 28, 1268, G - 47, 1306, G - 51, 1334, G - 44, 1346, G], '#efe3cb') + shape([1306, G - 51, 1334, G - 44, 1346, G, 1296, G, 1292, G - 26], '#d2bf9f');
    out += canopy(dice(10), 866, 958, (x) => G - 50 - 5 * Math.sin((x - 866) / 30), 11, G - 44, '#5f8a68') + canopy(dice(12), 1262, 1350, () => G - 47, 11, G - 41, '#5f8a68') + canopy(dice(19), 1318, B, (x) => G + 2 - clamp((x - 1318) / 90) * (15 + 13 * Math.abs(Math.sin(x / 130))), 13, G + 2, '#5f8a68');
    const deck = G - 45, foot = G - 13, a0 = 962, a1 = 1250, arch = (x, h) => { const t = (x - a0) / (a1 - a0); return foot - 4 * h * t * (1 - t); }, rib = (h) => { const p = []; for (let i = 0; i <= 40; i++) { const x = lerp(a0, a1, i / 40); p.push(x, arch(x, h)); } return p; };
    let hang = ''; for (let x = a0 + 16; x < a1 - 10; x += 14.6) if (arch(x, 104) < deck - 3) hang += `M${n(x)} ${n(arch(x, 104))}V${deck}`;
    out += stroke(hang, '#8b5a46', 1.3) + shape([...rib(107), ...flip(rib(100).map((v, i) => (i % 2 ? v + 2 : v)))], '#a5583c') + stroke(line(rib(100)), '#74392a', 2.6) + box(936, deck, 340, 5, '#8c4a34') + box(936, deck + 5, 340, 2.4, '#5f2f25');
    out += path([[1010, 4], [1070, 7], [1130, 3.5], [1190, 7], [1100, 10]].map(([x, y]) => lens(x, G - 12 + y, 22, 0.9)).join(''), '#e6f1f6');
    out += canopy(dice(21), 838, 930, (x) => G + 1 - 17 * bell(x, 884, 26), 12, G, '#4b7558');
    save('journey.svg', [A, 0, B - A, G], defs + out);
}
