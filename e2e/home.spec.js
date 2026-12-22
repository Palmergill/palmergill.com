// The home page: a landscape whose landmarks open the projects, under a name
// that stays readable at any hour.
const { test, expect } = require('./helpers');

// The box around an element's words, not the full-width block they sit in.
test.beforeEach(({ page }) => page.addInitScript(() => {
    window.wordsOf = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
}));

const LANDMARKS = {
    Portfolio: '/portfolio/', Casino: '/casino/', Fantasy: '/fantasy/market/',
    Bitcoin: '/bitcoin-chat/', 'Castle Defense': '/castle-defense/', Gifts: '/gifts/',
};

test('every landmark links to its project, clear of the others and the words', async ({ page }) => {
    for (const viewport of [{ width: 1366, height: 800 }, { width: 1024, height: 700 }, { width: 820, height: 1100 }, { width: 390, height: 740 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/?sky=day');
        const map = page.getByRole('navigation', { name: 'Projects on the map' });
        for (const [name, href] of Object.entries(LANDMARKS)) {
            await expect(map.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
        }
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);
        const clashes = await page.evaluate(() => {
            const boxes = [...document.querySelectorAll('.landmark')].flatMap((el) => [[el.textContent, el], [`${el.textContent} label`, el.firstElementChild]]);
            boxes.push(...[...document.querySelectorAll('.name')].map((el) => [el.id || el.className, el]));
            const out = [];
            boxes.forEach(([a, x], i) => boxes.slice(i + 1).forEach(([b, y]) => {
                if (x.contains(y) || y.contains(x)) return;
                const at = (el) => (el.matches('.name') ? wordsOf(el) : el.getBoundingClientRect()), p = at(x), q = at(y);
                if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(`${a} / ${b}`);
            }));
            for (const [name, el] of boxes) {
                const r = el.matches('.name') ? wordsOf(el) : el.getBoundingClientRect();
                if (r.left < 0 || r.right > innerWidth) out.push(`${name} off screen`);
            }
            return out;
        });
        expect(clashes, `${viewport.width}px`).toEqual([]);
    }
});

test('a landmark opens its project', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Castle Defense' }).and(page.locator('.landmark')).click();
    await expect(page).toHaveURL(/\/castle-defense\/$/);
});

for (const [name, viewport] of [['desktop', { width: 1366, height: 800 }], ['phone', { width: 390, height: 740 }]]) {
    test(`the name clears 4.5:1 at every hour (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.clock.setFixedTime(new Date(2026, 5, 1));
        await page.goto('/?snow=0');
        await page.evaluate(() => document.fonts.ready);
        const low = [];
        for (let step = 0; step < 48; step++) {
            const hour = new Date(2026, 5, 1, 0, step * 30);
            await page.clock.setFixedTime(hour);
            // read the sky behind the words off the canvas itself, stars aside
            const worst = await page.evaluate(async () => {
                // the ink has just changed: let the page paint it before reading it
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                await Promise.all(document.querySelector('.hero').getAnimations().map((x) => x.finished.catch(() => {})));
                const lum = (v) => { const [r, g, b] = v.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
                const canvas = document.getElementById('sky'), ctx = canvas.getContext('2d'), at = canvas.getBoundingClientRect(), k = canvas.width / at.width;
                const ink = lum(getComputedStyle(document.querySelector('.hero')).color.match(/\d+/g).slice(0, 3).map(Number));
                const ratios = [];
                for (const el of document.querySelectorAll('.name')) {
                    const r = wordsOf(el);
                    const { data } = ctx.getImageData((r.left - at.left) * k, (r.top - at.top) * k, r.width * k, r.height * k);
                    for (let i = 0; i < data.length; i += 4 * 97) { const l = lum([data[i], data[i + 1], data[i + 2]]); ratios.push((Math.max(l, ink) + 0.05) / (Math.min(l, ink) + 0.05)); }
                }
                ratios.sort((a, b) => a - b);
                return ratios[Math.floor(ratios.length * 0.01)];
            });
            if (worst < 4.5) low.push(`${hour.toTimeString().slice(0, 5)}: ${worst.toFixed(2)}`);
        }
        expect(low).toEqual([]);
    });
}

test('About holds the projects, the contact email and the live counts', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.locator('.projects h3 a')).toHaveText(['Castle Defense', 'Casino', 'Fantasy Football', 'Bitcoin Dashboard', 'Portfolio', 'Gift Board']);
    await expect(page.getByRole('link', { name: 'Siege' })).toHaveAttribute('href', '/castle-defense/siege/');
    await expect(page.getByRole('link', { name: 'jamespalmergill@gmail.com' })).toHaveAttribute('href', 'mailto:jamespalmergill@gmail.com');
    await expect(page.locator('#live-stats')).toBeVisible();
});

test('a browser that can\'t offer passkeys unprompted says nothing', async ({ page }) => {
    await page.addInitScript(() => {
        PublicKeyCredential.isConditionalMediationAvailable = async () => true;
        navigator.credentials.get = async () => { window.asked = true; throw new DOMException('Resident credentials are not supported', 'NotSupportedError'); };
    });
    await page.goto('/login/');
    await page.waitForFunction(() => window.asked);
    await expect(page.getByLabel('Username')).toBeFocused();
    await expect(page.locator('#loginStatus')).toHaveText('');
    await page.getByRole('button', { name: /passkey/ }).click();
    await expect(page.locator('#loginStatus')).toHaveText('Unable to sign in with a passkey.');
});
