// The one-minute loop: traces the poses it needs, then lays in the dog's photo and the code on the monitor.
//   DOG=cutout.png node film.js trace        poses and plates into $WORK
//   node film.js room wide|tall           the still room the film sits in, as assets/desk/room-*.webp
//   DOG=cutout.png node film.js film [seconds ...]   frames into $WORK/film (all of them, or stills)
const { open, PPM, WIDE, TALL } = require('./tracer.js'), { pose } = require('./pose.js'), { chromium } = require('@playwright/test'), fs = require('fs'), path = require('path');
const WORK = process.env.WORK, FPS = 24, SPP = Number(process.env.SPP || 96), mode = process.argv[2], TYPE = 48, REACH = 40, PET = 36;
// the film only covers the part of the room where something moves; Z = how much finer than the poses it is drawn
const VID = [678, 168, 896, 928], Z = 1.5, ROOM = { wide: [-3.5, -.866, 3.5, 4], tall: [-1.7, -.866, 2.74, 4] };
const px = (x0, y0, x1, y1, r) => { const a = Math.round((x0 - r[0]) * PPM), b = Math.round((r[3] - y1) * PPM); return [a, b, Math.round((x1 - x0) * PPM), Math.round((y1 - y0) * PPM)]; };
const UP = px(-.50, .60, .56, 1.50, WIDE), ALL = px(-.62, -.42, 1.02, 1.50, WIDE);
const h = (n) => { const s = Math.sin(n * 91.7) * 43758.5; return s - Math.floor(s); };
const typing = (i) => { const t = i / TYPE, w = (k) => Math.sin(2 * Math.PI * k * t), tap = (s) => [0, 1, 2, 3].map((f) => Math.max(0, Math.sin(2 * Math.PI * (Math.round(5 + h(f + s) * 7) * t + h(f * 3 + s)))) ** 4); return pose({ tapL: tap(1), tapR: tap(9), sway: .5 * w(1) + .5 * w(4), nod: w(2), dx: .006 * w(3) }); };
const reach = (i) => pose({ r: i / (REACH - 1) }), petting = (i) => pose({ r: 1, stroke: .5 - .5 * Math.cos(2 * Math.PI * i / PET) , nod: Math.sin(2 * Math.PI * i / PET) });
const save = (n, b) => fs.writeFileSync(path.join(WORK, n), b);
async function trace() {
  const only = process.argv.slice(3), s = await open(0), run = async (n, p, r, spp = SPP) => { if (only.length && !only.some((o) => n.startsWith(o))) return; const [c, m] = await s.trace(p, r, spp); save(n + '.png', c); save(n + '-m.png', m); };
  const t0 = Date.now(); await run('plate-wide', pose({}), null, SPP * 5); 
  for (let i = 0; i < TYPE; i++) await run('type' + i, typing(i), UP); console.log('typing', (Date.now() - t0) / 1000 | 0); for (let i = 0; i < REACH; i++) await run('reach' + i, reach(i), ALL); for (let i = 0; i < PET; i++) await run('pet' + i, petting(i), ALL); await s.close(); console.log('traced', (Date.now() - t0) / 1000 | 0, 's');
}
// what is on screen in the browser: everything below runs in the page
const stage = async ({ Z, size, UP, ALL, off, rect, room, PPM, FPS, TYPE, REACH, PET }) => {
  const img = async (n) => { const i = new Image(); i.src = '/' + n; await i.decode(); return i; }, cache = new Map(), get = async (n) => { if (!cache.has(n)) cache.set(n, await img(n)); return cache.get(n); };
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ss = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); }, bump = (a, b, c, d, t) => ss(a, b, t) * (1 - ss(c, d, t));
  const X = (x) => (x - rect[0]) * PPM, Y = (y) => (rect[3] - y) * PPM, [W, H] = size;
  // --- the dog: her photo, bent a little in a shader so she breathes, blinks, flicks an ear and wags
  const D = await img('dog.png'), dc = cv(1000, 640), g = dc.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }), mk = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); return x; }, pr = g.createProgram();
  g.attachShader(pr, mk(g.VERTEX_SHADER, '#version 300 es\nout vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}'));
  g.attachShader(pr, mk(g.FRAGMENT_SHADER, `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D t; uniform float br,shut,ear,wag,push;
float G(vec2 p,vec2 c,vec2 s){ vec2 d=(p-c)/s; return exp(-dot(d,d)); }
void main(){ vec2 p=mix(vec2(420,370),vec2(2016,1410),v); vec2 q=p;
 q-=normalize(p-vec2(1480,1150)+.01)*br*13.*G(p,vec2(1420,760),vec2(420,330));
 q-=vec2(0,br*5.)*G(p,vec2(700,760),vec2(260,300));
 q-=vec2(3.,9.)*push*G(p,vec2(660,640),vec2(240,260));
 vec2 e=p-vec2(890,690); float er=smoothstep(20.,-190.,e.y)*G(p,vec2(890,560),vec2(130,240)); q-=vec2(-e.y*.42,e.x*.42+18.)*ear*er;
 vec2 e2=p-vec2(520,610); float er2=smoothstep(20.,-160.,e2.y)*G(p,vec2(500,490),vec2(110,190)); q-=vec2(e2.y*.34,-e2.x*.34+14.)*ear*er2;
 q-=vec2(4.,-26.)*wag*G(p,vec2(960,1110),vec2(230,120));
 vec4 c=texture(t,q/vec2(2016,1512),-.6);
 for(int i=0;i<2;i++){ vec2 E=i==0?vec2(712,846):vec2(531,802),s=i==0?vec2(35,25):vec2(25,27); vec2 d=(p-vec2(0,0)-E-vec2(3.,9.)*push*.8)/s; d.y-=d.x*(i==0?.18:.1); float r=length(d); if(r<1.35){ float lid=mix(-1.1,.72-.25*d.x*d.x,shut); vec4 l=texture(t,(p+(i==0?vec2(104.,-34.):vec2(58.,96.)))/vec2(2016,1512),-.3); l.rgb*=1.12+.22*(d.y+.3); l.a=1.; float a=smoothstep(1.35,.75,r)*smoothstep(.16,-.10,d.y-lid)*step(.02,shut); c=mix(c,l,a); c.rgb*=1.-.72*smoothstep(.15,.0,abs(d.y-lid))*smoothstep(1.12,.8,abs(d.x))*step(.02,shut); } }
 // from cool couch light to this warm room
 float y=dot(c.rgb,vec3(.3,.59,.11)); c.rgb=mix(vec3(y),c.rgb,.86)*vec3(1.10,1.0,.86); c.rgb=pow(c.rgb,vec3(1.06))*1.04; float a=smoothstep(.12,.92,c.a); o=vec4(c.rgb*a,a); }`)); g.linkProgram(pr); g.useProgram(pr);
  const tx = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tx); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, D); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  const S = .000658, crown = [.605, -.175], dogX = X(crown[0] - (690 - 420) * S), dogY = Y(crown[1] + (520 - 370) * S), dogW = 1596 * S * PPM, dogH = 1040 * S * PPM; dc.width = Math.round(dogW * Z * 1.5); dc.height = Math.round(dogH * Z * 1.5); g.viewport(0, 0, dc.width, dc.height);
  const drawDog = (u) => { for (const k in u) g.uniform1f(g.getUniformLocation(pr, k), u[k]); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3); };
  // --- the code
  const SC = 3, K = 5.25 / 5.036, sx0 = X(.3 + (-.592 - .3) * K), sx1 = X(.3 + (.592 - .3) * K), sy0 = Y(1.6 + (1.444 - 1.6) * K), sy1 = Y(1.6 + (.936 - 1.6) * K), sw = sx1 - sx0, sh = sy1 - sy0, scr = cv(Math.round(sw * SC), Math.round(sh * SC)), q = scr.getContext('2d');
  const before = ['from desk import Coffee, Dog, Keyboard', 'from palmergill import site', '', 'dog = Dog(breed="husky", spot="by my feet")', ''];
  const body = ['def write_code(minutes=60):', '    coffee = Coffee(hot=True)', '    for minute in range(minutes):', '        Keyboard.type(site.next_idea())', '        if coffee.empty():', '            coffee.refill()', '        if dog.looks_up():', '            pet(dog)', '', 'def pet(dog, seconds=10):', '    """Always worth the break."""', '    with dog.head() as ears:', '        ears.scratch(seconds)', '    return dog.happiness'];
  const text = body.join('\n'), cut = text.indexOf('            pet(dog)') + '            pet(dog)'.length; const typed = (t) => { if (t >= 58.6) return 0; const burst = [[.6, 8.6], [9.6, 15.6], [16.7, 21.8]], b2 = [[37, 43], [43.8, 49.6]]; const part = (bs, n) => { const tot = bs.reduce((s, [a, b]) => s + b - a, 0); let k = 0; for (const [a, b] of bs) k += clamp(t - a, 0, b - a); return Math.round(n * k / tot); }; return part(burst, cut) + part(b2, text.length - cut); };
  const isTyping = (t) => [[.6, 8.6], [9.6, 15.6], [16.7, 21.8], [37, 43], [43.8, 49.6], [50.6, 51.6], [55, 57.2]].some(([a, b]) => t >= a && t < b);
  const col = { k: '#c792ea', s: '#c3e88d', f: '#82aaff', n: '#f78c6c', c: '#6b7a99', t: '#d6deeb', o: '#89ddff' };
  const line = (l, x, y) => { const re = /("""[^"]*"*|"[^"]*"?)|\b(from|import|def|for|in|if|with|as|return|range)\b|\b(\d+|True)\b|([a-z_]+)(?=\()|([=():.,])|([^\s"=():.,]+)|(\s+)/g; let m; while ((m = re.exec(l))) { q.fillStyle = m[1] ? col.s : m[2] ? col.k : m[3] ? col.n : m[4] ? col.f : m[5] ? col.o : col.t; q.fillText(m[0], x, y); x += q.measureText(m[0]).width; } return x; };
  const screen = (t) => { const w = scr.width, h2 = scr.height, u = h2 / 100; q.fillStyle = '#101726'; q.fillRect(0, 0, w, h2); q.fillStyle = '#0b111d'; q.fillRect(0, 0, w * .15, h2); q.fillRect(0, 0, w, u * 6); q.fillStyle = '#101726'; q.fillRect(w * .15, 0, w * .12, u * 6); q.textBaseline = 'middle'; q.font = `600 ${u * 3}px Menlo`; q.fillStyle = '#d6deeb'; q.fillText('desk.py', w * .165, u * 3.2); q.fillStyle = '#6b7a99'; q.fillText('fantasy.py', w * .29, u * 3.2);
    ['PALMERGILL', '▾ backend', '    fantasy.py', '    casino.py', '▾ home', '    desk.py', '    dog.jpg', '▸ castle', '▸ gifts', '  README.md'].forEach((s, i) => { if (i === 5) { q.fillStyle = '#1d2942'; q.fillRect(0, u * (8.4 + i * 5), w * .15, u * 5); } q.fillStyle = i === 5 ? '#d6deeb' : '#7f8db0'; q.fillText(s, w * .008, u * (11 + i * 5)); });
    q.font = `500 ${u * 3.7}px Menlo`; const n = typed(t), all = before.concat(text.slice(0, n).split('\n')), LH = u * 5.15; all.forEach((l, i) => { const y = u * 10 + i * LH; if (i === all.length - 1) { q.fillStyle = '#18213a'; q.fillRect(w * .15, y - LH / 2, w * .85, LH); } q.fillStyle = '#44506e'; q.fillText(String(i + 1).padStart(2), w * .158, y); const x = line(l, w * .19, y); if (i === all.length - 1 && t < 50 && (isTyping(t) || t % 1 < .55)) { q.fillStyle = '#ffcc66'; q.fillRect(x + 1, y - u * 2.2, u * .7, u * 4.4); } });
    // terminal
    const tx0 = w * .66; q.fillStyle = '#080c15'; q.fillRect(tx0, u * 6, w - tx0, h2); q.font = `500 ${u * 3.4}px Menlo`; const T = []; const cmd = (s, a, b) => '$ ' + s.slice(0, Math.floor(s.length * clamp((t - a) / (b - a)))); const live = t < 58.6; T.push(['$ npm run dev', '#d6deeb'], ['ready on localhost:3000', '#7fdb9a'], ['', '#fff']); if (live && t > 50.4) T.push([cmd('pytest -q', 50.6, 51.6), '#d6deeb']); if (live && t > 52) T.push(['.'.repeat(Math.min(24, Math.floor((t - 52) * 14))), '#7fdb9a']); if (live && t > 54) T.push(['24 passed in 1.71s', '#7fdb9a']); if (live && t > 54.6) T.push(['', '#fff'], [cmd('git commit -m "pet dog"', 55, 57.2), '#d6deeb']); if (live && t > 57.6) T.push(['1 file changed', '#8fa0c8']); if (!live || t < 50.4) T.push(['$ ' + (t % 1 < .55 ? '▌' : ''), '#d6deeb']); T.forEach(([s, c], i) => { q.fillStyle = c; q.fillText(s, tx0 + w * .012, u * (11 + i * 5.2)); });
    q.fillStyle = '#5b3fa8'; q.fillRect(0, h2 - u * 4, w, u * 4); q.fillStyle = '#fff'; q.font = `600 ${u * 2.6}px Menlo`; q.fillText('main   Python   Ln ' + all.length, w * .01, h2 - u * 1.8);
    const gl = q.createLinearGradient(0, 0, w * .6, h2); gl.addColorStop(0, 'rgba(255,240,220,.10)'); gl.addColorStop(.5, 'rgba(255,240,220,.02)'); gl.addColorStop(1, 'rgba(255,240,220,0)'); q.fillStyle = gl; q.fillRect(0, 0, w, h2); };
  // --- one frame
  const big = (w, h2) => { const k = cv(Math.round(w * Z), Math.round(h2 * Z)), z = k.getContext('2d'); z.scale(Z, Z); z.imageSmoothingQuality = 'high'; return [k, z]; }, [out, c] = big(W, H), still = await img('room-wide.png'), [plate, pc] = big(W, H), plateM = await img('plate-wide-m.png'); { const k = still.width / (room[2] - room[0]); pc.drawImage(still, (rect[0] - room[0]) * k, (room[3] - rect[3]) * k, W / PPM * k, H / PPM * k, 0, 0, W, H); } q.imageSmoothingQuality = 'high';
  const feather = new Map(); const patch = (im, [x, y, w, h2]) => { const key = w + 'x' + h2; if (!feather.has(key)) { const f = cv(w, h2), z = f.getContext('2d'); z.filter = 'blur(9px)'; z.fillRect(22, 22, w - 44, h2 - 44); feather.set(key, f); } const t = cv(w, h2), z = t.getContext('2d'); z.drawImage(feather.get(key), 0, 0); z.globalCompositeOperation = 'source-in'; z.drawImage(im, 0, 0); c.drawImage(t, x - off[0], y - off[1]); };
  // a mask channel as alpha, over a box
  const alphaOf = (im, ch, sx, sy, bx) => { const t = cv(bx[2], bx[3]), z = t.getContext('2d', { willReadFrequently: true }); z.drawImage(im, sx, sy); const d = z.getImageData(0, 0, bx[2], bx[3]); for (let i = 0; i < d.data.length; i += 4) { d.data[i + 3] = d.data[i + ch]; } z.putImageData(d, 0, 0); return t; };
  window.frame = async (t) => { const f = Math.round(t * FPS), R0 = Math.round(22.4 * FPS), P0 = R0 + REACH, P1 = P0 + PET * 7, R1 = P1 + REACH; let name, box, r = 0; if (f >= R0 && f < P0) { name = 'reach' + (f - R0); box = ALL; r = (f - R0) / REACH; } else if (f >= P0 && f < P1) { name = 'pet' + ((f - P0) % PET); box = ALL; r = 1; } else if (f >= P1 && f < R1) { name = 'reach' + (REACH - 1 - (f - P1)); box = ALL; r = 1 - (f - P1) / REACH; } else { name = 'type' + (isTyping(t) ? f % TYPE : 0); box = UP; }
    const im = await get(name + '.png'), ma = await get(name + '-m.png'); c.globalCompositeOperation = 'source-over'; c.drawImage(plate, 0, 0, W, H); patch(im, box);
    // monitor, wherever nobody is in front of it
    screen(t); const sb = [Math.floor(sx0) - 3, Math.floor(sy0) - 3, Math.ceil(sw) + 6, Math.ceil(sh) + 6], sa = alphaOf(plateM, 1, -sb[0] - off[0], -sb[1] - off[1], sb), [sm, pz] = big(sb[2], sb[3]); pz.drawImage(sa, 0, 0); { const a = alphaOf(ma, 1, 0, 0, [0, 0, box[2], box[3]]), bx = box[0] - off[0] - sb[0], by = box[1] - off[1] - sb[1]; pz.save(); pz.beginPath(); pz.rect(bx + 2, by + 2, box[2] - 4, box[3] - 4); pz.clip(); pz.clearRect(0, 0, sb[2], sb[3]); pz.drawImage(a, bx, by); pz.restore(); } pz.globalCompositeOperation = 'source-in'; pz.drawImage(scr, sx0 - sb[0], sy0 - sb[1], sw, sh); c.globalCompositeOperation = 'lighter'; c.drawImage(sm, sb[0], sb[1], sb[2], sb[3]); c.globalCompositeOperation = 'source-over';
    // the dog, then the hand on her head
    const pt = f >= P0 && f < P1 ? .5 - .5 * Math.cos(2 * Math.PI * ((f - P0) % PET) / PET) : 0, blink = [3.1, 9.2, 14.6, 19.5, 39.2, 45.4, 52.3, 57].reduce((s, b) => s + bump(b, b + .10, b + .16, b + .32, t), 0), on = bump(24, 24.8, 34.2, 35.4, t), flick = [6.2, 12.4, 41.1, 48.7].reduce((s, b) => s + bump(b, b + .08, b + .12, b + .34, t) * .8, 0);
    drawDog({ br: .5 - .5 * Math.cos(2 * Math.PI * t / 3.75), shut: clamp(Math.max(blink, on * (.92 + .08 * pt))), ear: Math.max(flick, on * (.55 + .15 * pt)), wag: bump(24.5, 25.5, 33.8, 35.6, t) * Math.sin(2 * Math.PI * t * 1.6), push: on * (.35 + .65 * pt) });
    c.save(); c.filter = 'blur(13px) brightness(0)'; c.globalAlpha = .55; c.drawImage(dc, dogX + 5, dogY + dogH * .12, dogW, dogH * .91); c.restore();
    c.drawImage(dc, dogX, dogY, dogW, dogH);
    if (box === ALL && r > .3) { const a = alphaOf(ma, 0, 0, 0, [0, 0, box[2], box[3]]), z = a.getContext('2d'); // the hand's shadow in her fur
      const s2 = cv(box[2], box[3]), y2 = s2.getContext('2d'); y2.filter = 'blur(5px)'; y2.drawImage(a, 3, 7); y2.filter = 'none'; y2.globalCompositeOperation = 'source-in'; y2.fillStyle = `rgba(6,4,4,${.62 * ss(.8, 1, r)})`; y2.fillRect(0, 0, box[2], box[3]); const [o2, z2] = big(W, H); z2.drawImage(s2, box[0] - off[0], box[1] - off[1]); z2.globalCompositeOperation = 'destination-in'; z2.drawImage(dc, dogX, dogY, dogW, dogH); c.drawImage(o2, 0, 0, W, H);
      z.globalCompositeOperation = 'source-in'; z.drawImage(im, 0, 0); c.drawImage(a, box[0] - off[0], box[1] - off[1]); }
    return out.toDataURL('image/jpeg', .96); };
};
async function film() {
  const http = require('http').createServer((q, r) => { if (q.url === '/') { r.setHeader('content-type', 'text/html'); return r.end('<p>'); } const f = q.url === '/dog.png' ? process.env.DOG : path.join(WORK, path.basename(q.url)); fs.readFile(f, (e, b) => { if (e) console.log('missing', f); r.statusCode = e ? 404 : 200; r.setHeader('content-type', 'image/png'); r.end(b); }); }).listen(0);
  const off = VID.slice(0, 2), size = VID.slice(2), x0 = WIDE[0] + off[0] / PPM, y1 = WIDE[3] - off[1] / PPM, rect = [x0, y1 - size[1] / PPM, x0 + size[0] / PPM, y1];
  const stills = process.argv.slice(3).map(Number), n = 60 * FPS, jobs = stills.length ? stills.map((s) => Math.round(s * FPS)) : [...Array(n).keys()], dir = path.join(WORK, 'film'); fs.mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), T = Date.now(), lanes = stills.length ? 1 : 3;
  await Promise.all([...Array(lanes).keys()].map(async (k) => { const p = await b.newPage(); p.on('console', (m) => console.log(m.text())); await p.goto(`http://localhost:${http.address().port}/`); await p.evaluate(stage, { Z, size, UP, ALL, off, rect, room: ROOM.wide, PPM, FPS, TYPE, REACH, PET }); for (let i = k; i < jobs.length; i += lanes) { const u = await p.evaluate((t) => window.frame(t), jobs[i] / FPS); fs.writeFileSync(path.join(dir, stills.length ? `still-${stills[i]}.jpg` : String(jobs[i]).padStart(4, '0') + '.jpg'), Buffer.from(u.split(',')[1], 'base64')); } }));
  await b.close(); http.close(); console.log('film', rect.map((v) => v.toFixed(4)).join(' '), jobs.length, 'frames', (Date.now() - T) / 1000 | 0, 's');
}
async function room(k) { // the plate behind the film, and what a browser that won't play it falls back to
  const s = await open(k === 'tall', ROOM[k], 490), T = Date.now(), [c] = await s.trace(pose({}), null, Number(process.env.SPP || 200)); save(`room-${k}.png`, c); await s.close();
  const b = await chromium.launch(), p = await b.newPage(), u = await p.evaluate(async (d) => { const i = new Image(); i.src = d; await i.decode(); const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; k.getContext('2d').drawImage(i, 0, 0); return k.toDataURL('image/webp', .8); }, 'data:image/png;base64,' + c.toString('base64')); await b.close();
  const w = Buffer.from(u.split(',')[1], 'base64'); fs.writeFileSync(path.join(__dirname, `../../../assets/desk/room-${k}.webp`), w); console.log(k, s.size, w.length >> 10, 'KB', (Date.now() - T) / 1000 | 0, 's');
}
(mode === 'trace' ? trace() : mode === 'room' ? room(process.argv[3]) : film()).catch((e) => { console.error(e.stack.slice(0, 1500)); process.exit(1); });
