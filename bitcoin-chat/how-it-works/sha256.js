// SHA-256, written out so the page can hash synchronously and quickly enough
// to mine: crypto.subtle is async, which costs far more than the hash itself.
(function () {
    const K = new Int32Array(64);
    const INIT = new Int32Array(8);
    // The constants are the fractional bits of the roots of the first 64 primes.
    for (let n = 2, found = 0; found < 64; n += 1) {
        let prime = true;
        for (let d = 2; d * d <= n; d += 1) if (n % d === 0) { prime = false; break; }
        if (!prime) continue;
        const frac = (root) => ((root - Math.floor(root)) * 0x100000000) | 0;
        if (found < 8) INIT[found] = frac(Math.sqrt(n));
        K[found] = frac(Math.cbrt(n));
        found += 1;
    }

    const W = new Int32Array(64);

    // Reads 16 words already in W and folds them into `state`.
    function compress(state) {
        for (let i = 16; i < 64; i += 1) {
            const x = W[i - 15], y = W[i - 2];
            const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
            const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
            W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
        }
        let a = state[0], b = state[1], c = state[2], d = state[3];
        let e = state[4], f = state[5], g = state[6], h = state[7];
        for (let i = 0; i < 64; i += 1) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            h = g; g = f; f = e; e = (d + t1) | 0;
            d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        state[0] = (state[0] + a) | 0; state[1] = (state[1] + b) | 0;
        state[2] = (state[2] + c) | 0; state[3] = (state[3] + d) | 0;
        state[4] = (state[4] + e) | 0; state[5] = (state[5] + f) | 0;
        state[6] = (state[6] + g) | 0; state[7] = (state[7] + h) | 0;
    }

    function sha256(bytes) {
        const size = Math.ceil((bytes.length + 9) / 64) * 64;
        const padded = new Uint8Array(size);
        padded.set(bytes);
        padded[bytes.length] = 0x80;
        const view = new DataView(padded.buffer);
        view.setUint32(size - 8, Math.floor(bytes.length / 0x20000000));
        view.setUint32(size - 4, bytes.length * 8);
        const state = INIT.slice();
        for (let at = 0; at < size; at += 64) {
            for (let i = 0; i < 16; i += 1) W[i] = view.getInt32(at + i * 4);
            compress(state);
        }
        const out = new Uint8Array(32);
        const outView = new DataView(out.buffer);
        state.forEach((word, i) => outView.setInt32(i * 4, word));
        return out;
    }

    const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const fromHex = (hex) => Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));
    const text = (string) => sha256(new TextEncoder().encode(string));
    const swap = (w) => ((w << 24) | ((w & 0xff00) << 8) | ((w >>> 8) & 0xff00) | (w >>> 24)) >>> 0;

    // Bitcoin's 80-byte block header. Hashes are written on screen with their
    // bytes reversed, so they are flipped on the way in and on the way out.
    function header({ version, previous, merkle, time, bits }) {
        const bytes = new Uint8Array(80);
        const view = new DataView(bytes.buffer);
        view.setUint32(0, version, true);
        bytes.set(fromHex(previous).reverse(), 4);
        bytes.set(fromHex(merkle).reverse(), 36);
        view.setUint32(68, time, true);
        view.setUint32(72, bits, true);

        // Only the nonce changes between guesses, so the first 64 bytes are
        // hashed once and reused, as real miners do.
        const mid = INIT.slice();
        for (let i = 0; i < 16; i += 1) W[i] = view.getInt32(i * 4);
        compress(mid);
        const tail = [view.getInt32(64), view.getInt32(68), view.getInt32(72)];
        const state = new Int32Array(8);

        // Hashes the header twice with this nonce. Leaves the result in state.
        function guess(nonce) {
            state.set(mid);
            W[0] = tail[0]; W[1] = tail[1]; W[2] = tail[2];
            W[3] = swap(nonce);
            W[4] = 0x80000000 | 0;
            for (let i = 5; i < 15; i += 1) W[i] = 0;
            W[15] = 640;
            compress(state);
            for (let i = 0; i < 8; i += 1) W[i] = state[i];
            W[8] = 0x80000000 | 0;
            for (let i = 9; i < 15; i += 1) W[i] = 0;
            W[15] = 256;
            state.set(INIT);
            compress(state);
            // The hash as a fraction of the largest possible one, 0 to 1.
            return swap(state[7]) / 2 ** 32 + swap(state[6]) / 2 ** 64 + swap(state[5]) / 2 ** 96;
        }

        function hex() {
            let out = "";
            for (let i = 7; i >= 0; i -= 1) out += swap(state[i]).toString(16).padStart(8, "0");
            return out;
        }

        return { guess, hex };
    }

    const api = { sha256, text, toHex, header };
    if (typeof module !== "undefined") module.exports = api;
    else window.Sha256 = api;
})();
