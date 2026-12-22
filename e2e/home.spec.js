// The home page: a landscape whose landmarks open the projects, a sun that
// can be dragged through the day, a horde to hold off, and a name that stays readable at any hour.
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
            boxes.push(...[...document.querySelectorAll('.name, #defend')].map((el) => [el.id || el.className, el]));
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

test('the sun drags round to night, and the button returns to now', async ({ page }) => {
    await page.goto('/?sky=day');
    const sun = page.getByRole('slider', { name: 'Time of day' });
    await expect(sun).toHaveAttribute('aria-valuenow', '720');
    const box = await sun.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 520, y + 200, { steps: 6 });
    await page.mouse.move(x + 120, y + 560, { steps: 6 });
    await page.mouse.up();
    const minutes = Number(await sun.getAttribute('aria-valuenow'));
    expect(minutes > 20 * 60 || minutes < 4 * 60, `${minutes} is night`).toBe(true);
    await expect(page.locator('.hero')).toHaveClass(/dark/);
    await page.getByRole('button', { name: /Back to now/ }).click();
    await expect(page.locator('#sky-now')).toBeHidden();
});

test('the arrow keys move the sun', async ({ page }) => {
    await page.goto('/?sky=day');
    const sun = page.getByRole('slider', { name: 'Time of day' });
    await sun.press('ArrowRight');
    await expect(sun).toHaveAttribute('aria-valuenow', '750');
    await expect(sun).toHaveAttribute('aria-valuetext', /12:30/);
});

for (const [name, viewport] of [['desktop', { width: 1366, height: 800 }], ['phone', { width: 390, height: 740 }]]) {
    test(`the name clears 4.5:1 at every hour (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/?sky=night&snow=0');
        await page.evaluate(() => document.fonts.ready);
        const sun = page.getByRole('slider', { name: 'Time of day' });
        await sun.focus();
        const low = [];
        for (let step = 0; step < 48; step++) {
            await page.keyboard.press('ArrowRight');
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
            if (worst < 4.5) low.push(`${await sun.getAttribute('aria-valuetext')}: ${worst.toFixed(2)}`);
        }
        expect(low).toEqual([]);
    });
}

test('the space bar holds the horde off until one gets through', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Defend the castle' }).press('Enter');
    const score = page.locator('#horde-score');
    await expect(score).toBeVisible();
    // centred, under the name
    const name = await page.locator('.name').boundingBox();
    const at = await score.boundingBox();
    expect(at.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(Math.abs(at.x + at.width / 2 - page.viewportSize().width / 2)).toBeLessThan(2);
    await expect(async () => {
        await page.keyboard.press(' ');
        expect(Number(await score.textContent())).toBeGreaterThanOrEqual(3);
    }).toPass({ intervals: [150] });
    const kills = await score.textContent();
    // then nobody defends
    await expect(page.getByRole('status')).toHaveText(`You stopped ${kills}. A new best!`, { timeout: 20_000 });
    expect(await page.evaluate(() => localStorage.getItem('pg-horde-best'))).toBe(kills);
    await expect(page.locator('#horde-end').getByRole('link', { name: 'Castle Defense' })).toHaveAttribute('href', '/castle-defense/');
    await page.waitForTimeout(750);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(score).toHaveText('0');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Defend the castle' })).toBeFocused();
});

for (const [name, viewport] of [['desktop', { width: 1366, height: 800 }], ['phone', { width: 390, height: 740 }]]) {
    test(`tapping a zombie stops it, and taps never leave the page (${name})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto('/');
        await page.getByRole('button', { name: 'Defend the castle' }).click();
        const hero = await page.locator('.hero').boundingBox();
        // sweep the ridge, buildings and all
        for (let y = 0.44; y < 0.68; y += 0.04) {
            for (let x = 0.02; x < 0.95; x += 40 / hero.width) await page.mouse.click(hero.x + hero.width * x, hero.y + hero.height * y);
        }
        expect(Number(await page.locator('#horde-score').textContent())).toBeGreaterThan(0);
        await expect(page).toHaveURL('/');
    });
}

test('the game still plays with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Defend the castle' }).click();
    await expect(async () => {
        await page.keyboard.press(' ');
        expect(Number(await page.locator('#horde-score').textContent())).toBeGreaterThan(1);
    }).toPass({ intervals: [150] });
});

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
