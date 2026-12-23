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

// ---- spruce, drawn the way shared/home-landscape.js draws them, and oak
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
    // far country: low in Ohio, low again across the plains, then hills
    out += land(A, 420, (x) => G - 44 - 16 * Math.sin(x / 150) - 8 * Math.sin(x / 61), '#c9dbd3');
    out += land(600, B, (x) => G - 24 - 30 * clamp((x - 820) / 200) * (0.9 + 0.5 * Math.sin(x / 120)) - 8 * clamp((x - 640) / 60) * Math.sin(x / 90), '#bccfd0');

    // Boulder: the Flatirons over the meadow at Chautauqua, drawn loosely after a photograph
    // (commons.wikimedia.org/wiki/File:The_Flatirons_and_Bluebell_Road_(52529745372).jpg). Its pixels at 1211 wide, made steeper by at()
    const at = (pts) => pts.map((v, i) => (i % 2 ? G - 38 - (335 - v) * 0.74 : 110 + v * 0.48));
    const along = (pts) => { const p = at(pts); return (x) => { let i = 0; while (i < p.length - 4 && x > p[i + 2]) i += 2; const t = clamp((x - p[i]) / (p[i + 2] - p[i])); return lerp(p[i + 1], p[i + 3], t * t * (3 - 2 * t)); }; };
    out += canopy(dice(6), 40, 700, along([-150, 390, 40, 235, 210, 166, 330, 172, 470, 196, 640, 226, 1220, 390]), 9, G, '#a3bfb6');
    out += canopy(dice(16), 60, 800, along([-110, 390, 40, 300, 200, 250, 330, 230, 440, 196, 560, 206, 660, 214, 780, 186, 860, 186, 1060, 226, 1200, 262, 1330, 330, 1440, 392]), 9, G, '#6f968a');
    const slab = (body, shade, grooves) => { // one lit face, one in shadow, and a few long grooves running up the tilt
        const id = `f${ids++}`, p = at(body);
        return `<clipPath id="${id}"><path d="${line(p)}z"/></clipPath>` + shape(p, '#dba78d') + `<g clip-path="url(#${id})">${shade.map((s) => shape(at(s), '#a96d5a')).join('')}${stroke(grooves.map((g) => line(at(g).map((v, i) => (i % 2 ? v : v + 2.2)))).join(''), '#ebc4ad', 1.8, ' stroke-linecap="round"')}${stroke(grooves.map((g) => line(at(g))).join(''), '#bd846b', 1.6, ' stroke-linecap="round"')}</g>`;
    };
    out += slab([96, 250, 132, 196, 170, 158, 192, 146, 194, 170, 160, 218, 126, 252], [[193, 144, 196, 172, 160, 222, 128, 256, 160, 200]], []);
    out += slab([-6, 330, 22, 282, 60, 246, 84, 236, 84, 258, 54, 300, 26, 336], [[85, 234, 86, 260, 54, 304, 28, 340, 56, 284]], []);
    out += slab([-20, 400, 48, 322, 84, 306, 146, 258, 214, 228, 200, 276, 140, 330, 90, 400], [[216, 226, 204, 280, 100, 400, 84, 400, 160, 296]], [[20, 380, 80, 326], [60, 370, 150, 284]]);
    out += slab([60, 420, 150, 316, 214, 258, 262, 214, 345, 152, 372, 144, 388, 128, 400, 132, 416, 114, 436, 122, 424, 150, 422, 184, 440, 212, 446, 262, 400, 330, 300, 420], [[438, 120, 426, 150, 422, 184, 446, 214, 450, 270, 400, 340, 300, 430, 210, 430, 330, 282, 398, 194, 416, 146]], [[120, 392, 236, 262], [150, 406, 330, 200], [260, 240, 340, 172], [210, 384, 300, 280], [330, 226, 402, 142]]);
    out += slab([500, 400, 536, 292, 580, 232, 628, 192, 668, 176, 694, 172, 690, 204, 640, 300, 600, 400], [[696, 170, 692, 206, 640, 300, 610, 400, 590, 400, 640, 262]], [[540, 340, 610, 236], [570, 360, 650, 226]]);
    out += slab([580, 420, 648, 268, 700, 194, 748, 146, 752, 180, 778, 208, 792, 240, 818, 268, 800, 420], [[750, 144, 754, 180, 778, 208, 822, 268, 810, 420, 700, 420, 744, 300, 730, 218]], [[620, 380, 690, 252], [660, 390, 716, 270], [690, 224, 736, 170]]);
    out += slab([780, 420, 806, 300, 826, 200, 856, 140, 884, 112, 904, 122, 930, 124, 968, 154, 990, 182, 1030, 196, 1066, 226, 1072, 280, 1040, 420], [[968, 150, 990, 182, 1030, 196, 1070, 224, 1080, 290, 1050, 420, 930, 420, 980, 300, 958, 226]], [[820, 350, 890, 226], [830, 262, 876, 172], [860, 380, 940, 232], [880, 206, 924, 140], [900, 390, 950, 300]]);
    out += canopy(dice(31), 70, 800, along([-120, 392, 0, 340, 90, 344, 200, 330, 330, 306, 440, 282, 520, 306, 620, 326, 720, 314, 800, 290, 880, 312, 980, 306, 1080, 270, 1200, 300, 1320, 350, 1440, 394]), 9, G, '#4a7266');
    // the meadow, and pines standing about in it
    out += land(90, 720, (x) => G - 24 * Math.sin(clamp((x - 90) / 630) * Math.PI) ** 0.8, '#a9c37f') + land(300, 720, (x) => G - 13 * Math.sin(clamp((x - 300) / 420) * Math.PI), '#bccf8c');
    const grove = dice(12); for (const [x, y, h] of [[156, 5, 34], [172, 7, 46], [188, 8, 36], [204, 10, 58], [219, 11, 42], [262, 15, 48], [275, 16, 34], [342, 19, 40], [356, 19, 56], [371, 19, 44], [440, 20, 42], [456, 19, 64], [470, 19, 48], [484, 18, 34], [548, 15, 38], [584, 12, 44], [598, 11, 62], [612, 10, 50], [626, 9, 58], [641, 8, 42], [656, 6, 52], [672, 5, 36], [318, 6, 24], [326, 5, 17], [412, 8, 27], [523, 5, 22]]) out += spruce(grove, x, G - y, h, grove() < 0.5 ? '#27514b' : '#33625a', '#6d9a80');

    // Ohio: Upham Hall and the Beta Bell Tower on Miami's lawn, drawn loosely after photographs
    // (commons.wikimedia.org/wiki/File:Upham_Hall_Arch_Miami_University_Oxford_Ohio.jpg and File:Miami_Bell_Tower.JPG)
    const ebb = (x) => clamp((170 - x) / 110) ** 2; // the lawn runs out under the mountain
    out += land(A, 176, (x) => G - ebb(x) * (30 + 15 * Math.sin(x / 118 + 1) + 5 * Math.sin(x / 40)), '#a9c48c');
    for (const [x, h] of [[-1010, 58], [-905, 46], [-800, 60], [-690, 50], [-590, 62], [-480, 52], [-385, 64], [-300, 54], [-222, 66], [-150, 56], [-96, 68], [-30, 62], [4, 54], [62, 58], [92, 50]]) out += oak(r, x, G - 8, h, '#6d9468', '#8fb07b');
    out += land(A, 176, (x) => G - ebb(x) * (9 + 3 * Math.sin(x / 96 + 3.4)), '#bdd394');
    const BRICK = '#b9583f', DIM = '#8f3f30', STONE = '#f3e8d6', SHADE = '#d3c2a8', SLATE = '#66727f', DUSK = '#4d5863';
    const panes = (xs, ys, w, h) => path(xs.flatMap((x) => ys.map((y) => `M${n(x - w / 2)} ${n(-y)}h${w}v${-h}h${-w}z`)).join(''), STONE) + path(xs.flatMap((x) => ys.map((y) => `M${n(x - w / 2 + 0.5)} ${n(-y - 0.5)}h${n(w - 1)}v${n(1 - h)}h${n(1 - w)}z`)).join(''), '#5d7486');
    // each is drawn standing on 0, 0; the hall is the same on both sides of its arch
    let hall = box(-64, -33, 128, 33, BRICK) + shape([-65, -33, -60, -43, 60, -43, 65, -33], SLATE) + [-52, -27, 27, 52].map((x) => box(x - 1.8, -50, 3.6, 9, BRICK) + box(x + 0.4, -50, 1.4, 9, DIM) + box(x - 2.3, -51, 4.6, 1.4, STONE)).join('');
    hall += panes([-60.5, -36, -30.5, -25, 25, 30.5, 36, 60.5], [3, 13, 23.5], 3, 6);
    for (const x of [-47, 47]) hall += box(x - 8, -34, 16, 34, BRICK) + box(x + 8, -34, 1.6, 34, DIM) + shape([x - 9.5, -34, x, -44, x + 9.5, -34], STONE) + shape([x - 6.5, -34.9, x, -42, x + 6.5, -34.9], BRICK) + oval(x, -37.4, 1.4, 1.4, STONE) + panes([x - 4.8, x, x + 4.8], [3, 13, 23.5], 2.8, 6);
    hall += box(-65, -11.2, 130, 1, STONE) + box(-65, -33.6, 130, 1.4, STONE);
    hall += box(-21, -40, 42, 40, BRICK) + box(21, -40, 1.8, 40, DIM) + shape([-22.5, -40, -8, -55, 8, -55, 22.5, -40], SLATE) + shape([8, -55, 22.5, -40, 9, -40, 3, -55], DUSK) + box(-22.5, -41.4, 45.5, 2, STONE) + box(-21, -13.6, 43.8, 1.2, STONE);
    hall += panes([-16, -9.6, -3.2, 3.2, 9.6, 16], [17, 28], 3.2, 7) + panes([-15.5, 15.5], [3], 3.2, 7);
    hall += path('M-8.5 0V-6.500A8.5 8.5 0 0 1 8.5 -6.500V0z', STONE) + path('M-6.3 0V-6.300A6.3 6.3 0 0 1 6.3 -6.300V0z', '#5a2f2a') + path('M-3.6 0V-5A3.6 3.6 0 0 1 3.6 -5V0z', '#bfd6dd') + path('M-3.6 0V-2.600H3.600V0z', '#a9c48c');
    // the cupola: a railed deck, a square stage, an arched lantern, a small dome
    hall += box(-9, -58, 18, 3, STONE) + box(-6, -63, 12, 5, '#fffaf0') + box(2.5, -63, 3.5, 5, SHADE) + box(-6.8, -64, 13.6, 1.3, STONE) + box(-4.6, -76, 9.2, 12, '#fffaf0') + box(2.2, -76, 2.4, 12, SHADE) + path('M-1.9 -65V-71A1.9 1.9 0 0 1 1.9 -71V-65z', '#7d93a2') + box(-5.6, -77.2, 11.2, 1.5, STONE) + path('M-4.6 -77.200C-4.6 -82 -1.5 -83.5 0 -84.500C1.5 -83.5 4.6 -82 4.6 -77.200z', '#8fa1b0') + box(-0.4, -90, 0.8, 6, DUSK);
    out += `<g transform="translate(28 ${G - 7}) scale(1.06)">${hall}</g>`;
    const tower = box(-6.5, -78, 13, 78, BRICK) + box(2.2, -78, 4.3, 78, DIM) + box(-8, -3, 16, 3, STONE) + panes([-2.2], [60], 3.4, 11) + box(-7.6, -80, 15.2, 2.4, STONE) + box(-6, -88, 12, 8, '#fffaf0') + box(2.2, -88, 3.8, 8, SHADE) + box(-7, -89.6, 14, 1.8, STONE) + box(-4.8, -102, 9.6, 12.6, '#fffaf0') + box(2, -102, 2.8, 12.6, SHADE) + path('M-2.3 -90V-97A2.3 2.3 0 0 1 2.3 -97V-90z', '#5d7486') + oval(0, -94, 1.3, 1.5, '#c9a92c') + box(-5.8, -103.4, 11.6, 1.6, STONE) + path('M-5 -103.400Q-3 -108 0 -109.500Q3 -108 5 -103.400z', '#8fa1b0') + box(-0.4, -114, 0.8, 5, DUSK);
    out += `<g transform="translate(-57 ${G - 6})">${tower}</g>`;
    // the walk up to the arch, then redbuds in flower and two near oaks
    out += shape([22, G - 7, 34, G - 7, 48, G, 8, G], '#eadfca');
    for (const [x, y, h] of [[-36, 4, 27], [-12, 3, 23], [70, 4, 26], [92, 3, 30], [-82, 3, 25], [-258, 4, 28], [-420, 4, 26]]) out += oak(r, x, G - y, h, '#c77f9f', '#e3a9bf');
    for (const [x, h] of [[-126, 58], [-192, 50], [-340, 60], [-520, 56], [-650, 50], [-760, 58], [-960, 60]]) out += oak(r, x, G - 3, h, '#5f8a5d', '#83a870');

    // the plains between, and their wind
    out += land(596, 960, (x) => G - 11 * Math.sin(clamp((x - 596) / 364) * Math.PI), '#dcc98a');
    for (const [x, h, turn] of [[668, 104, 12], [724, 82, 50], [770, 118, 84], [822, 74, 30]]) { out += shape([x - 1.9, G - 4, x - 0.9, G - h, x + 0.9, G - h, x + 1.9, G - 4], '#fbfcfd') + shape([x + 0.2, G - 4, x + 0.2, G - h, x + 0.9, G - h, x + 1.9, G - 4], '#a9bccb'); for (let i = 0; i < 3; i++) out += `<path transform="translate(${x} ${G - h}) rotate(${turn + i * 120})" d="M-1.300 0L-.4 ${n(-h * 0.4)}H.5L1.800 -6z" fill="#fbfcfd" stroke="#a9bccb" stroke-width=".5"/>`; out += oval(x, G - h, 2, 2, '#8fa1b0'); }

    // Austin: downtown from the south shore of Lady Bird Lake, west to east. Heights are the towers' own, 0.16 units to a foot
    const S = 258; // the far shore's waterline
    out += canopy(dice(9), 826, B, (x) => G - 12 * clamp((x - 826) / 60) - 62 * bell(x, 920, 70) - 30 * bell(x, 1110, 120) - 74 * bell(x, 1330, 80) - 40 * bell(x, 1600, 160) - 52 * bell(x, 2050, 200), 13, G, '#8aa886');
    let city = '';
    const floors = (x, w, y0, y1, gap, f, a = 0.45) => { let d = ''; for (let y = y0 + gap; y < y1 - 1; y += gap) d += `M${n(x)} ${n(y)}h${n(w)}`; return stroke(d, f, 0.8, ` opacity="${a}"`); };
    const block = (x, w, h, lit, dark, { foot = 0, gap = 4, turn = 0.64, rule = '#fff' } = {}) => box(x, S - h, w, h - foot, lit) + box(x + w * turn, S - h, w * (1 - turn), h - foot, dark) + floors(x, w, S - h, S - foot, gap, rule); // lit from the left
    for (const [x, w, h] of [[930, 15, 40], [970, 18, 56], [996, 14, 48], [1036, 16, 72], [1078, 13, 60], [1120, 12, 66], [1158, 13, 34], [1182, 12, 54], [1210, 14, 62], [1240, 14, 74], [1290, 16, 50], [1306, 14, 34]]) city += box(x, S - h, w, h, '#bccbd6') + box(x + w * 0.62, S - h, w * 0.38, h, '#a9bbc9');
    // the Independent: four blocks, stacked out of line, under an open crown
    city += block(947, 25, 34, '#8fb0c6', '#64879f') + block(951, 25, 60, '#a5c2d4', '#7496ac', { foot: 34 }) + block(946, 25, 84, '#8fb0c6', '#64879f', { foot: 60 }) + block(951, 21, 102, '#a5c2d4', '#7496ac', { foot: 84 }) + stroke(`M953 ${S - 102}v-9h16v9M958.3 ${S - 111}v9M963.6 ${S - 111}v9`, '#64879f', 1.4);
    // the 360: a rounded shoulder and a mast
    city += path(`M982 ${S}V${S - 66}Q983 ${S - 78} 999 ${S - 80}V${S}z`, '#dfe3e2') + path(`M993 ${S}V${S - 78.5}Q996 ${S - 79.8} 999 ${S - 80}V${S}z`, '#a7b3ba') + floors(983, 16, S - 72, S, 4, '#7d93a2') + shape([994.5, S - 79, 995.4, S - 96, 996.3, S - 79], '#8798a4');
    // the sail
    city += path(`M1006 ${S}C1007 ${S - 44} 1016 ${S - 78} 1036 ${S - 96}V${S}z`, '#b9d6e2') + path(`M1027 ${S}V${S - 87}Q1031 ${S - 92} 1036 ${S - 96}V${S}z`, '#6d9ab2') + stroke([12, 24, 36, 48, 60, 72, 82].map((h) => `M${n(1006 + 30 * (h / 96) ** 2.2)} ${S - h}H1036`).join(''), '#fff', 0.9, ' opacity=".6"');
    // Sixth and Guadalupe: steps up to a narrow top
    city += block(1047, 31, 58, '#7fa3ba', '#547891') + block(1050, 25, 104, '#93b5c9', '#6388a0', { foot: 58 }) + block(1055, 20, 140, '#a9c6d6', '#7598ae', { foot: 104 });
    // the Austonian: slim, pale, its crown cut on a curve
    city += path(`M1094 ${S}V${S - 98}Q1104 ${S - 113} 1115 ${S - 109}V${S}z`, '#efe6d6') + path(`M1107 ${S}V${S - 109.3}Q1111 ${S - 110.2} 1115 ${S - 109}V${S}z`, '#c2b39d') + floors(1094, 21, S - 96, S, 4, '#8fa3ae', 0.6) + path(`M1094 ${S - 98}Q1104 ${S - 113} 1115 ${S - 109}V${S - 103}Q1104 ${S - 106} 1094 ${S - 92}z`, '#7fa3ba');
    // the Capitol's dome, up Congress Avenue
    city += box(1159, S - 24, 26, 24, '#d9a992') + box(1166, S - 33, 12, 10, '#e3b8a2') + box(1173, S - 33, 5, 10, '#bd8a75') + stroke(`M1168 ${S - 32}v8M1170.5 ${S - 32}v8M1173 ${S - 32}v8M1175.5 ${S - 32}v8`, '#bd8a75', 0.7) + path(`M1165.5 ${S - 33}C1166 ${S - 42} 1170 ${S - 44} 1172 ${S - 44}S1178 ${S - 42} 1178.5 ${S - 33}z`, '#e3b8a2') + path(`M1172 ${S - 44}C1174 ${S - 44} 1178 ${S - 42} 1178.5 ${S - 33}H1174z`, '#bd8a75') + box(1170.6, S - 48, 2.8, 4.5, '#e3b8a2') + box(1171.6, S - 51, 0.8, 3.5, '#bd8a75');
    // Frost Bank: setbacks up to a crown of folded glass
    city += block(1125, 33, 34, '#c3d3dc', '#8ba3b4') + block(1128, 27, 54, '#cfdde4', '#97aebd', { foot: 34 }) + block(1131, 21, 64, '#c3d3dc', '#8ba3b4', { foot: 54 });
    city += shape([1129, S - 62, 1133, S - 78, 1137, S - 68, 1141.5, S - 86, 1146, S - 68, 1150, S - 78, 1154, S - 62], '#c2dce9') + shape([1133, S - 78, 1137, S - 68, 1136, S - 62, 1132.5, S - 62], '#93b6c9') + shape([1141.5, S - 86, 1146, S - 68, 1144.5, S - 62, 1141.5, S - 62], '#7ea3b8') + shape([1150, S - 78, 1154, S - 62, 1149.5, S - 62], '#668ba2');
    // the Marriott, the Fairmont and its mast
    city += block(1190, 23, 66, '#e9dcc6', '#bda98c', { rule: '#8f9da3', gap: 4.5 }) + block(1220, 24, 74, '#9dbccd', '#6a8da4') + box(1224, S - 80, 14, 6, '#7f9fb3') + shape([1230, S - 80, 1231, S - 97, 1232, S - 80], '#6a8da4');
    // Waterline, the tallest in Texas
    city += block(1250, 30, 46, '#86a9be', '#587c95') + block(1253, 25, 108, '#9cbdcf', '#6a8fa6', { foot: 46 }) + block(1256, 20, 156, '#b0ccda', '#7a9db2', { foot: 108 }) + shape([1256, S - 156, 1256, S - 164, 1269, S - 160, 1269, S - 156], '#b0ccda') + shape([1269, S - 160, 1276, S - 158, 1276, S - 156, 1269, S - 156], '#7a9db2');
    city += canopy(dice(12), 880, 1370, (x) => S - 8 - 5 * Math.sin(x / 23) ** 2, 9, S, '#6f9a72') + canopy(dice(10), 880, 1370, (x) => S - 4 - 3 * Math.sin(x / 31 + 1) ** 2, 8, S, '#4f7d5f');
    out += `<g id="city">${city}</g>`;
    // the lake, holding all of it upside down
    out += box(880, S, 490, G - S, put(down(S, G, [[0, '#b4d3e2'], [0.45, '#8fbad1'], [1, '#6397b7']])));
    out += `<clipPath id="lake"><path d="M880 ${S}h490v${G - S}h-490z"/></clipPath><g clip-path="url(#lake)"><use href="#city" transform="matrix(1 0 0 -.3 0 ${n(S * 1.3)})" opacity=".4"/></g>` + box(880, S, 490, G - S, put(down(S, G, [[0.2, '#7fafc9', 0], [1, '#6397b7', 0.9]])));
    const wet = dice(27), ripples = (count, f, a) => { let d = ''; for (let i = 0; i < count; i++) { const t = wet(), k = 0.4 + t; d += lens(890 + wet() * 470, S + 3 + t * (G - S - 5), (7 + wet() * 15) * k, (0.4 + wet() * 0.4) * k); } out += path(d, f, ` opacity="${a}"`); };
    ripples(70, '#eaf4f8', 0.7); ripples(46, '#4f86a8', 0.4);
    // a kayak and two paddleboards
    out += path(lens(1192, 284, 17, 2.4), '#d9573f') + shape([1189, 283, 1190, 276, 1194, 276, 1195, 283], '#f7c35f') + oval(1192, 273.6, 2.1, 2.3, '#6b4636') + stroke('M1181 281L1203 274', '#46536b', 1) + path(lens(1192, 288, 15, 0.9), '#4f86a8', ' opacity=".6"');
    for (const [x, y, k, shirt] of [[1026, 288, 1, '#c8683f'], [1072, 275, 0.7, '#27355a']]) out += `<g transform="translate(${x} ${y}) scale(${k})">${path(lens(0, 0, 15, 1.7), '#fdf0d5') + stroke('M-1.5 -.5L-1 -8M2 -.5L1 -8', '#6b4636', 1.7) + shape([-2.4, -7, -2, -15, 2.4, -15, 2.4, -7], shirt) + oval(0.2, -17.6, 2, 2.2, '#6b4636') + stroke('M1 -13.500L6 -11M7 -18L4.5 1', '#46536b', 1) + path(lens(0, 3.6, 13, 0.8), '#4f86a8', ' opacity=".6"')}</g>`;
    // the near banks, closing the lake off at either side
    out += canopy(dice(19), 1318, B, (x) => G + 2 - clamp((x - 1318) / 50) * (44 + 9 * Math.sin(x / 130) + 24 * bell(x, 1385, 55)), 13, G + 2, '#5f8a68');
    out += canopy(dice(21), 826, 950, (x) => G + 2 - 50 * bell(x, 886, 27), 12, G + 1, '#4b7558');
    save('journey.svg', [A, 0, B - A, G], defs + out);
}
