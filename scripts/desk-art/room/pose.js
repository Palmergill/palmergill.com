// Where every joint is, for r = how far down to the dog, plus typing and stroking.
const { sin, cos, PI, hypot, max, min } = Math, mix = (a, b, t) => a + (b - a) * t, mv = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), len = (a) => hypot(...a), nor = (a) => { const l = len(a) || 1; return a.map((v) => v / l); }, dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const HIP = [0, .56, .30];
function pose({ r = 0, stroke = 0, tapL = [0, 0, 0, 0], tapR = [0, 0, 0, 0], sway = 0, nod = 0, dx = 0, look = 0 }) {
  const e = r * r * (3 - 2 * r), lean = .63 * e + sway * .012, fwd = .05 - .10 * e + sway * .006, twist = -.22 * e;
  // the shader maps world to rest with R(lean) in xy then R(fwd) in yz then the twist; undo them here
  const rot = (a, x, y) => [cos(a) * x + sin(a) * y, -sin(a) * x + cos(a) * y]; // inverse of GLSL's R(a)*v
  const world = (q) => { let [x, y, z] = sub(q, HIP); const t = twist * min(1, max(0, y / .5)); const irot = (a, u, v) => [cos(a) * u + sin(a) * v, -sin(a) * u + cos(a) * v]; [x, z] = irot(t, x, z);[y, z] = irot(fwd, y, z);[x, y] = irot(lean, x, y); return add([x, y, z], HIP); };
  const ik = (s, w, a, b, pole) => { const d = sub(w, s), D = min(len(d), a + b - .002), u = nor(d), k = (a * a - b * b + D * D) / (2 * D), h = Math.sqrt(max(0, a * a - k * k)); let p = sub(pole, u.map((v) => v * dot(pole, u))); p = nor(p); return { e: add(add(s, u, k), p, h), w: add(s, u, D) }; };
  const frame = (fw, up) => { const z = nor(fw), x = nor(cross(up, z)), y = cross(z, x); return [...x, ...y, ...z]; };
  const sR = world([.185, 1.085, .262]), sL = world([-.185, 1.085, .262]);
  const typeR = [.115 + dx, .800 + .004 * sway, -.085], typeL = [-.115 + dx, .800 - .004 * sway, -.085];
  const mid = [.64, .90, .40], pet = [.468 + .030 * stroke, .402 - .012 * stroke, .520 + .055 * stroke];
  const q = e < .5 ? null : 1, wR = [0, 1, 2].map((i) => (1 - e) ** 2 * typeR[i] + 2 * e * (1 - e) * mid[i] + e * e * pet[i]);
  const R = ik(sR, wR, .285, .262, mv([.75, -.55, .35], [.9, .1, -.55], e * e)), L = ik(sL, mv(typeL, [-.16, .775, -.06], e), .285, .262, [-.75, -.55, .35]);
  // off the keys, hanging by his side with the thumb forward, then palm down over her head
  const quat = (m) => { const [a, b, c, d, f, g, h, i, j] = m, t = a + f + j; let q; if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [s / 4, (g - i) / s, (h - c) / s, (b - d) / s]; } else if (a > f && a > j) { const s = 2 * Math.sqrt(1 + a - f - j); q = [(g - i) / s, s / 4, (b + d) / s, (c + h) / s]; } else if (f > j) { const s = 2 * Math.sqrt(1 + f - a - j); q = [(h - c) / s, (b + d) / s, s / 4, (g + i) / s]; } else { const s = 2 * Math.sqrt(1 + j - a - f); q = [(b - d) / s, (c + h) / s, (g + i) / s, s / 4]; } return q; };
  const unquat = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  const q0 = quat(frame([-.12, -.10, -1], [0, 1, -.08])), qm = quat(frame([-.38, -.90, .15], [.95, -.35, .1])), q1 = quat(frame([.34, -.42, .84], [.16, .91, .40])), near = (a, b) => (dot(a, b) < 0 ? a.map((v) => -v) : a), Q0 = near(q0, qm), Q1 = near(q1, qm), hR = unquat(nor(qm.map((v, i) => (1 - e) ** 2 * Q0[i] + 2 * e * (1 - e) * v + e * e * Q1[i])));
  return { uLean: lean, uFwd: fwd, uTwist: twist, uHead: [-.50 * e + dx + look, .10 + .30 * e + nod * .03, -.20 * e], uSR: sR, uER: R.e, uWR: R.w, uSL: sL, uEL: L.e, uWL: L.w, uHR: hR, uHL: frame([.12, -.10, -1], [0, 1, -.08]), uCR: [0, 1, 2, 3].map((i) => mix(.42 + .28 * tapR[i], .16 + .07 * i * .4, e)), uCL: [0, 1, 2, 3].map((i) => .42 + .28 * tapL[i]) };
}
// The dog. breath 0-1; up = head raised to look; pet = under the hand; lid 0 open, 1 shut; ear = laid back; tail = wag
function dog({ breath = 0, up = 0, pet = 0, stroke = 0, lid = 0, ear = 0, tail = 0, turn = 0 }) {
  const s = (t) => t * t * (3 - 2 * t), u = s(up), k = s(pet), rest = [-.270, .128 + .006 * breath, .125], high = [-.285, .235 + .005 * breath, .095], held = [-.285 + .010 * stroke, .198 + .003 * breath - .010 * stroke, .110 + .010 * stroke];
  const at = mv(mv(rest, high, u), held, k), fw = nor(mv(mv([-.50 + turn, -.16, .85], [-.66, .16, .72], u), [-.50 + .06 * stroke, -.02 - .10 * stroke, .86], k)), upv = nor(mv(mv([-.16, 1, .15], [.06, 1, .1], u), [-.10 - .08 * stroke, 1, .1], k));
  const z = fw, x = nor(cross(upv, z)), y = cross(z, x);
  return { uDH: at, uDF: [...x, ...y, ...z], uDB: breath, uDE: ear, uDL: lid, uDT: tail };
}
module.exports = { pose, dog };
