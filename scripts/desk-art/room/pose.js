// Where every joint is, for r = how far down to the dog, plus typing and stroking.
const { sin, cos, PI, hypot, max, min } = Math, mix = (a, b, t) => a + (b - a) * t, mv = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), len = (a) => hypot(...a), nor = (a) => { const l = len(a) || 1; return a.map((v) => v / l); }, dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const HIP = [0, .56, .30];
function pose({ r = 0, stroke = 0, tapL = [0, 0, 0, 0], tapR = [0, 0, 0, 0], sway = 0, nod = 0, dx = 0 }) {
  const e = r * r * (3 - 2 * r), lean = .63 * e + sway * .012, fwd = .05 - .10 * e + sway * .006, twist = -.22 * e;
  // the shader maps world to rest with R(lean) in xy then R(fwd) in yz then the twist; undo them here
  const rot = (a, x, y) => [cos(a) * x + sin(a) * y, -sin(a) * x + cos(a) * y]; // inverse of GLSL's R(a)*v
  const world = (q) => { let [x, y, z] = sub(q, HIP); const t = twist * min(1, max(0, y / .5)); const irot = (a, u, v) => [cos(a) * u + sin(a) * v, -sin(a) * u + cos(a) * v]; [x, z] = irot(t, x, z);[y, z] = irot(fwd, y, z);[x, y] = irot(lean, x, y); return add([x, y, z], HIP); };
  const ik = (s, w, a, b, pole) => { const d = sub(w, s), D = min(len(d), a + b - .002), u = nor(d), k = (a * a - b * b + D * D) / (2 * D), h = Math.sqrt(max(0, a * a - k * k)); let p = sub(pole, u.map((v) => v * dot(pole, u))); p = nor(p); return { e: add(add(s, u, k), p, h), w: add(s, u, D) }; };
  const frame = (fw, up) => { const z = nor(fw), x = nor(cross(up, z)), y = cross(z, x); return [...x, ...y, ...z]; };
  const sR = world([.185, 1.085, .262]), sL = world([-.185, 1.085, .262]);
  const typeR = [.115 + dx, .800 + .004 * sway, -.085], typeL = [-.115 + dx, .800 - .004 * sway, -.085];
  const mid = [.46, .66, .30], pet = [.425 + .050 * stroke, .352 + .008 * sin(stroke * PI), .545];
  const q = e < .5 ? null : 1, wR = [0, 1, 2].map((i) => (1 - e) ** 2 * typeR[i] + 2 * e * (1 - e) * mid[i] + e * e * pet[i]);
  const R = ik(sR, wR, .285, .262, mv([.75, -.55, .35], [.9, .1, -.55], e)), L = ik(sL, mv(typeL, [-.16, .775, -.06], e), .285, .262, [-.75, -.55, .35]);
  const fR = nor(mv([-.12, -.10, -1], [.80, -.40, .34], e)), uR = nor(mv([0, 1, -.08], [.36, .90, .22], e));
  return { uLean: lean, uFwd: fwd, uTwist: twist, uHead: [-.50 * e + dx, .10 + .30 * e + nod * .03, -.20 * e], uSR: sR, uER: R.e, uWR: R.w, uSL: sL, uEL: L.e, uWL: L.w, uHR: frame(fR, uR), uHL: frame([.12, -.10, -1], [0, 1, -.08]), uCR: [0, 1, 2, 3].map((i) => mix(.42 + .28 * tapR[i], .16 + .07 * i * .4, e)), uCL: [0, 1, 2, 3].map((i) => .42 + .28 * tapL[i]) };
}
module.exports = { pose };
