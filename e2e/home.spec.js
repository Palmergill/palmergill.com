// The home page: a desk whose objects open the projects, and can be thrown about.
const { test, expect } = require('./helpers');

// The box around an element's words, not the full-width block they sit in.
test.beforeEach(({ page }) => page.addInitScript(() => {
    window.wordsOf = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
}));

const LANDMARKS = {
    Portfolio: '/portfolio/', Casino: '/casino/', Fantasy: '/fantasy/market/',
    Bitcoin: '/bitcoin-chat/', 'Castle Defense': '/castle-defense/', Gifts: '/gifts/',
};

test('every object links to its project, clear of the others and the words', async ({ page }) => {
    for (const viewport of [{ width: 1366, height: 800 }, { width: 1024, height: 700 }, { width: 820, height: 1100 }, { width: 390, height: 740 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/');
        const map = page.getByRole('navigation', { name: 'Projects on the desk' });
        for (const [name, href] of Object.entries(LANDMARKS)) {
            await expect(map.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
        }
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1300);
        const clashes = await page.evaluate(() => {
            const boxes = [...document.querySelectorAll('.thing')].flatMap((el) => [[el.textContent, el], [`${el.textContent} label`, el.querySelector('span')]]);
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

test('dragging an object moves it; clicking opens the project', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const ball = page.locator('.thing', { hasText: 'Fantasy' });
    const from = await ball.boundingBox();
    const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 150, y + 120, { steps: 8 });
    await page.mouse.up();
    await expect(page).toHaveURL('/');
    expect((await ball.boundingBox()).x).toBeLessThan(from.x - 60);
    await page.locator('.thing', { hasText: 'Castle Defense' }).click();
    await expect(page).toHaveURL(/\/castle-defense\/$/);
});

test('the husky likes a pat', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pet the husky' }).click();
    await expect(page.locator('#dog')).toHaveClass(/happy/);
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
