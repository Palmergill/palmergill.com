// Bitcoin's keys, addresses and signatures (secp256k1, BIP340 and BIP341),
// written for a teaching page: correct, but not hardened against timing
// attacks, so never use it to hold money.
(function () {
    const Sha = typeof module !== "undefined" ? require("../sha256.js") : window.Sha256;
    const P = 2n ** 256n - 2n ** 32n - 977n;
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];

    const mod = (a, m = P) => { const r = a % m; return r < 0n ? r + m : r; };
    function power(base, exp) {
        let out = 1n;
        for (let b = mod(base); exp > 0n; exp >>= 1n, b = (b * b) % P) if (exp & 1n) out = (out * b) % P;
        return out;
    }

    const toBig = (bytes) => BigInt(`0x${Sha.toHex(bytes) || "0"}`);
    const toBytes = (n) => Uint8Array.from(n.toString(16).padStart(64, "0").match(/../g), (h) => parseInt(h, 16));
    const join = (...parts) => Uint8Array.from(parts.flatMap((p) => [...p]));

    // Points are [X, Y, Z] with x = X/Z², y = Y/Z³, which saves a slow division per step.
    function double([x, y, z]) {
        if (!z) return [0n, 1n, 0n];
        const yy = (y * y) % P, s = (4n * x * yy) % P, m = (3n * x * x) % P;
        const x2 = mod(m * m - 2n * s);
        return [x2, mod(m * (s - x2) - 8n * yy * yy), (2n * y * z) % P];
    }
    function add(a, b) {
        if (!a[2]) return b;
        if (!b[2]) return a;
        const za = (a[2] * a[2]) % P, zb = (b[2] * b[2]) % P;
        const u1 = (a[0] * zb) % P, u2 = (b[0] * za) % P;
        const s1 = (a[1] * zb * b[2]) % P, s2 = (b[1] * za * a[2]) % P;
        if (u1 === u2) return s1 === s2 ? double(a) : [0n, 1n, 0n];
        const h = mod(u2 - u1), r = mod(s2 - s1), hh = (h * h) % P, hhh = (h * hh) % P, v = (u1 * hh) % P;
        const x = mod(r * r - hhh - 2n * v);
        return [x, mod(r * (v - x) - s1 * hhh), (h * a[2] * b[2]) % P];
    }
    function times(point, k) {
        let out = [0n, 1n, 0n];
        for (let p = [point[0], point[1], 1n]; k > 0n; k >>= 1n, p = double(p)) if (k & 1n) out = add(out, p);
        return out;
    }
    function flat([x, y, z]) {
        if (!z) return null;
        const i = power(z, P - 2n), ii = (i * i) % P;
        return [(x * ii) % P, (y * ii * i) % P];
    }
    // The point with this x and an even y, or null if there is none.
    function lift(x) {
        if (x >= P) return null;
        const c = mod(x * x * x + 7n), y = power(c, (P + 1n) / 4n);
        return (y * y) % P === c ? [x, y & 1n ? P - y : y] : null;
    }

    function tagged(tag, ...parts) {
        const t = Sha.text(tag);
        return Sha.sha256(join(t, t, ...parts));
    }

    const publicKey = (secret) => toBytes(flat(times(G, toBig(secret)))[0]);

    function sign(message, secret, aux = new Uint8Array(32)) {
        const d0 = toBig(secret), point = flat(times(G, d0)), px = toBytes(point[0]);
        const d = point[1] & 1n ? N - d0 : d0;
        const mask = toBytes(d ^ toBig(tagged("BIP0340/aux", aux)));
        const k0 = mod(toBig(tagged("BIP0340/nonce", mask, px, message)), N);
        const r = flat(times(G, k0)), k = r[1] & 1n ? N - k0 : k0, rx = toBytes(r[0]);
        const e = mod(toBig(tagged("BIP0340/challenge", rx, px, message)), N);
        return join(rx, toBytes(mod(k + e * d, N)));
    }

    function verify(signature, message, px) {
        const point = lift(toBig(px)), r = toBig(signature.slice(0, 32)), s = toBig(signature.slice(32));
        if (!point || r >= P || s >= N) return false;
        const e = mod(toBig(tagged("BIP0340/challenge", signature.slice(0, 32), px, message)), N);
        const got = flat(add(times(G, s), times(point, N - e)));
        return !!got && !(got[1] & 1n) && got[0] === r;
    }

    // Bech32m: the letters an address is written in, with a checksum at the end.
    const LETTERS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    function checksum(values) {
        let c = 1;
        for (const v of values) {
            const top = c >>> 25;
            c = ((c & 0x1ffffff) << 5) ^ v;
            [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >> i) & 1) c ^= g; });
        }
        return c ^ 0x2bc830a3;
    }
    // A Taproot address for a public key. "tb" is Bitcoin's test network.
    function address(px, network = "tb") {
        const tweak = toBig(tagged("TapTweak", px));
        const [x] = flat(add([...lift(toBig(px)), 1n], times(G, tweak)));
        const data = [1];
        let hold = 0, bits = 0;
        for (const byte of toBytes(x)) {
            hold = (hold << 8) | byte;
            for (bits += 8; bits >= 5;) { bits -= 5; data.push((hold >> bits) & 31); }
            hold &= (1 << bits) - 1;
        }
        if (bits) data.push((hold << (5 - bits)) & 31);
        const spread = [...[...network].map((c) => c.charCodeAt(0) >> 5), 0, ...[...network].map((c) => c.charCodeAt(0) & 31)];
        const check = checksum([...spread, ...data, 0, 0, 0, 0, 0, 0]);
        for (let i = 0; i < 6; i += 1) data.push((check >> (5 * (5 - i))) & 31);
        return `${network}1${data.map((v) => LETTERS[v]).join("")}`;
    }

    function randomKey() {
        for (;;) {
            const bytes = crypto.getRandomValues(new Uint8Array(32));
            if (isKey(bytes)) return bytes;
        }
    }
    const isKey = (bytes) => { const n = toBig(bytes); return n > 0n && n < N; };

    const api = { publicKey, sign, verify, address, randomKey, isKey };
    if (typeof module !== "undefined") module.exports = api;
    else window.BitcoinKeys = api;
})();
