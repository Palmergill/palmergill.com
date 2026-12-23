// The home page: a one-minute film of coding with the dog, shelves whose objects open the projects, and a scroll
// that zooms through the monitor into one scene per project and back out at the desk.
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
        const map = page.getByRole('navigation', { name: 'Projects on the shelves' });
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

test('clicking an object opens the project', async ({ page }) => {
    await page.goto('/');
    await page.locator('.thing', { hasText: 'Castle Defense' }).click();
    await expect(page).toHaveURL(/\/castle-defense\/$/);
});

test('the film plays, pauses, and skips to petting the dog', async ({ page }) => {
    await page.goto('/');
    const at = () => page.locator('.film').evaluate((v) => v.currentTime);
    await expect.poll(at).toBeGreaterThan(0.2);
    await page.getByRole('button', { name: 'Pet the dog' }).click();
    await expect.poll(at).toBeGreaterThan(22);
    await page.getByRole('button', { name: 'Pause the animation' }).click();
    await expect(page.getByRole('button', { name: 'Play the animation' })).toBeVisible();
    expect(await page.locator('.film').evaluate((v) => v.paused && Math.round(v.duration))).toBe(60);
});

const PLACES = [
    ['#castle', 'Castle Defense', '/castle-defense/'], ['#stadium', 'Fantasy Football', '/fantasy/market/'], ['#casino', 'Casino', '/casino/'],
    ['#skyline', 'Portfolio', '/portfolio/'], ['#bitcoin', 'Bitcoin Dashboard', '/bitcoin-chat/'], ['#gifts', 'Gift Board', '/gifts/'], ['#end', 'Back at the desk', '/about/'],
];
const scrollToPlace = (page, id) => page.evaluate((s) => scrollTo({ top: document.querySelector(s).getBoundingClientRect().top + scrollY, behavior: 'instant' }), id);

for (const viewport of [{ width: 1366, height: 800 }, { width: 390, height: 740 }]) {
    test(`scrolling goes from the desk through every project, ${viewport.width}px`, async ({ page }) => {
        const wrong = [];
        page.on('pageerror', (e) => wrong.push(e.message));
        page.on('response', (r) => { if (r.url().includes('/assets/tour/') && r.status() >= 400) wrong.push(r.url()); });
        await page.setViewportSize(viewport);
        await page.goto('/');
        await expect(page.locator('.place.on')).toHaveCount(0);
        for (const [id, title, href] of PLACES) {
            await scrollToPlace(page, id);
            const place = page.locator('.place.on');
            await expect(place.getByRole('heading')).toHaveText(title);
            await expect(place).toHaveCSS('opacity', '1');
            await expect(place.getByRole('link').first()).toHaveAttribute('href', href);
            await place.getByRole('link').first().click({ trial: true });
            expect(await page.locator('.view').evaluate((v) => v.style.transform)).toBe(''); // no scene comes to rest half turned over
        }
        expect(await page.locator('.film').evaluate((v) => v.paused)).toBe(true); // out of sight, at rest
        await page.getByRole('link', { name: 'Start again' }).click();
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
        await expect(page.locator('.place.on')).toHaveCount(0);
        await expect.poll(() => page.locator('.film').evaluate((v) => v.paused)).toBe(false);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        expect(wrong).toEqual([]);
    });
}

test('the dots jump to a scene, and tabbing brings its scene into view', async ({ page }) => {
    await page.goto('/');
    const dots = page.getByRole('navigation', { name: 'Scenes' });
    await dots.getByRole('link', { name: 'Bitcoin' }).click();
    await expect(page.locator('.place.on')).toContainText('Bitcoin Dashboard');
    await expect(dots.getByRole('link', { name: 'Bitcoin' })).toHaveAttribute('aria-current', 'true');
    await page.getByRole('link', { name: 'Open the dashboard' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.place.on')).toContainText('Gift Board');
    await page.locator('.place.on').getByRole('link', { name: 'Open the board' }).click({ trial: true }); // in reach; the board itself wants a sign-in
});

test('with reduced motion the scenes still change, without the zoom or the film', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await scrollToPlace(page, '#casino');
    await expect(page.locator('.place.on')).toContainText('Casino');
    await scrollToPlace(page, '#desk');
    await expect(page.locator('.place.on')).toHaveCount(0);
    expect(await page.locator('.film').evaluate((v) => v.paused)).toBe(true);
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
