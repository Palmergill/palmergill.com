// Renders the homepage's desk objects: node scripts/desk-art/render.js [name ...]
const { chromium } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const objects = require('./objects.js'), scene = fs.readFileSync(path.join(__dirname, 'scene.glsl'), 'utf8');
const out = process.env.OUT || path.join(__dirname, '../../assets/desk'), SPP = Number(process.env.SPP || 700), SS = Number(process.env.SS || 2);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(objects);
  for (const name of names) {
    const { paint, glsl, ...spec } = objects[name], page = await b.newPage();
    page.on('console', (m) => console.log(name, m.text()));
    await page.setContent('<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@800&display=swap" rel="stylesheet"><b style="font:800 20px Plus Jakarta Sans">Palmer</b>');
    await page.evaluate(() => document.fonts.ready);
    const t = Date.now();
    const url = await page.evaluate(async ({ spec, src, paintSrc, SPP, SS }) => {
      const [w, h] = spec.size.map((v) => v * SS), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('webgl2'); g.getExtension('EXT_color_buffer_float'); g.getExtension('OES_texture_float_linear');
      const mk = (type, s) => { const x = g.createShader(type); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); return x; };
      const pr = g.createProgram(); g.attachShader(pr, mk(g.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}')); g.attachShader(pr, mk(g.FRAGMENT_SHADER, src)); g.linkProgram(pr); if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(pr)); g.useProgram(pr);
      const tex = (unit, W, H, f32, data, src2) => { const t = g.createTexture(); g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, t); if (f32) g.texImage2D(g.TEXTURE_2D, 0, f32, W, H, 0, f32 === g.R32F ? g.RED : g.RGBA, g.FLOAT, data); else { g.texImage2D(g.TEXTURE_2D, 0, g.SRGB8_ALPHA8, g.RGBA, g.UNSIGNED_BYTE, src2); g.generateMipmap(g.TEXTURE_2D); } g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); return t; };
      const canvas = (s) => { const c = document.createElement('canvas');[c.width, c.height] = s; return c; };
      const art = canvas(spec.tex || [4, 4]), rs = spec.relief || spec.sdf || [4, 4], rel = canvas(rs.slice(0, 2));
      if (paintSrc) new Function('return ({' + paintSrc + '}).paint')()(art, rs[0], rel);
      const [RW, RH] = rs, px = rel.getContext('2d').getImageData(0, 0, RW, RH).data; let H = new Float32Array(RW * RH); for (let i = 0; i < H.length; i++) H[i] = px[i * 4] / 255;
      const blur = (r) => { for (let pass = 0; pass < 3; pass++) for (const [n, m, si, sj] of [[RH, RW, RW, 1], [RW, RH, 1, RW]]) { const O = new Float32Array(H.length); for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += H[i * si + Math.min(m - 1, Math.max(0, j)) * sj]; for (let j = 0; j < m; j++) { O[i * si + j * sj] = s / (2 * r + 1); s += H[i * si + Math.min(m - 1, j + r + 1) * sj] - H[i * si + Math.max(0, j - r) * sj]; } } H = O; } };
      if (spec.relief) blur(spec.relief[2]);
      if (spec.sdf) { // exact distance to the letters' edge, in scene units
        const INF = 1e12, edt = (inside) => { const f = new Float64Array(H.length); for (let i = 0; i < f.length; i++) { const v = H[i], a = inside ? 1 - v : v; f[i] = a <= 0 ? INF : a >= 1 ? 0 : (0.5 - a) ** 2 * (a < .5 ? 1 : 0); }
          const D = (n, get, set) => { const v = new Int32Array(n), z = new Float64Array(n + 1); let k = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < n; q++) { let s; do { const r = v[k]; s = ((get(q) + q * q) - (get(r) + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; const o = new Float64Array(n); for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; o[q] = (q - v[k]) ** 2 + get(v[k]); } o.forEach((x, i) => set(i, x)); };
          for (let x = 0; x < RW; x++) D(RH, (i) => f[i * RW + x], (i, v) => { f[i * RW + x] = v; }); for (let y = 0; y < RH; y++) D(RW, (i) => f[y * RW + i], (i, v) => { f[y * RW + i] = v; }); return f; };
        const a = edt(false), c = edt(true), u = 2 * spec.half[0] / RW; for (let i = 0; i < H.length; i++) H[i] = (Math.sqrt(a[i]) - Math.sqrt(c[i])) * u; blur(1); }
      tex(1, 0, 0, 0, null, art); tex(2, RW, RH, g.R32F, H); g.activeTexture(g.TEXTURE1); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
      const acc = [0, 1].map(() => { const t = tex(0, w, h, g.RGBA32F, null); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST); const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); return { t, f }; });
      const U = (n) => g.getUniformLocation(pr, n); g.uniform1i(U('uAcc'), 0); g.uniform1i(U('uTex'), 1); g.uniform1i(U('uH'), 2); g.uniform2f(U('uRes'), w, h); g.uniform2f(U('uHalf'), ...spec.half); g.viewport(0, 0, w, h); g.activeTexture(g.TEXTURE0);
      const dot = new Float32Array(4); for (let i = 0; i < SPP; i++) { g.bindTexture(g.TEXTURE_2D, acc[i & 1].t); g.bindFramebuffer(g.FRAMEBUFFER, acc[1 - (i & 1)].f); g.uniform1i(U('uFrame'), i); g.drawArrays(g.TRIANGLES, 0, 3); if (i % 8 === 7) { g.readPixels(0, 0, 1, 1, g.RGBA, g.FLOAT, dot); await new Promise((r) => setTimeout(r)); } }
      const F = new Float32Array(w * h * 4); g.bindFramebuffer(g.FRAMEBUFFER, acc[SPP & 1].f); g.readPixels(0, 0, w, h, g.RGBA, g.FLOAT, F);
      // alpha channel: whole numbers count hits on the object, the fraction (x/4096) counts lost light
      const [W2, H2] = spec.size, fin = canvas(spec.size), q = fin.getContext('2d'), im = q.createImageData(W2, H2), tone = (x) => { x *= spec.exposure || 1; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); return Math.pow(Math.min(1, Math.max(0, x)), 1 / 2.2); };
      const wsum = spec.sdf ? 1.15 : 1;
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { let r = 0, gg = 0, bb = 0, hit = 0, sh = 0; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const k = ((h - 1 - (y * SS + j)) * w + x * SS + i) * 4; r += F[k]; gg += F[k + 1]; bb += F[k + 2]; const n = Math.floor(F[k + 3] + 1e-4); hit += n; sh += (F[k + 3] - n) * 4096; }
        const N = SPP * SS * SS, a = hit / N, ex = Math.min(x, W2 - 1 - x, y, H2 - 1 - y) / (W2 * .09), fade = Math.min(1, Math.max(0, ex)), s = Math.min(.9, .95 * Math.pow(sh / Math.max(1, N - hit) / wsum, 1.5)) * fade * fade * (3 - 2 * fade), A = a + (1 - a) * s, k = (y * W2 + x) * 4; if (A > 0) { const cov = a / A; im.data[k] = (hit ? tone(r / hit) : 0) * cov * 255; im.data[k + 1] = (hit ? tone(gg / hit) : 0) * cov * 255; im.data[k + 2] = (hit ? tone(bb / hit) : 0) * cov * 255; im.data[k + 3] = A * 255; } }
      q.putImageData(im, 0, 0); return fin.toDataURL('image/webp', spec.quality || .82);
    }, { spec, src: scene.replace('//OBJECT//', glsl), paintSrc: paint ? paint.toString() : '', SPP: Math.min(SPP, spec.spp || SPP), SS });
    const buf = Buffer.from(url.split(',')[1], 'base64'); fs.writeFileSync(path.join(out, name + '.webp'), buf);
    console.log(name, (buf.length / 1024).toFixed(0) + 'KB', ((Date.now() - t) / 1000).toFixed(1) + 's'); await page.close();
  }
  await b.close();
})().catch((e) => { console.error(e.message.slice(0, 1500)); process.exit(1); });
