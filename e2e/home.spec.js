// The home page: a lake drawn on one canvas under the visitor's own hour, and the projects in the foreground.
const { test, expect } = require('./helpers');

const PROJECTS = {
    'Castle Defense': '/castle-defense/', 'Chess Lab': '/chess-lab/', 'Fantasy Football': '/fantasy/', Casino: '/casino/',
    Portfolio: '/portfolio/', Bitcoin: '/bitcoin-chat/', Gifts: '/gifts/',
};

test('the name and every project fit the screen, clear of each other', async ({ page }) => {
    for (const viewport of [{ width: 1920, height: 1000 }, { width: 1366, height: 800 }, { width: 1024, height: 700 }, { width: 820, height: 1100 }, { width: 844, height: 390 }, { width: 390, height: 740 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Palmer Gill' })).toBeVisible();
        const list = page.getByRole('list', { name: 'Projects' });
        for (const [name, href] of Object.entries(PROJECTS)) await expect(list.getByRole('link', { name })).toHaveAttribute('href', href);
        await page.evaluate(() => document.fonts.ready);
        const wrong = await page.evaluate(() => {
            const boxes = [...document.querySelectorAll('.site-nav, h1, .projects a, .pause')].map((el) => { const range = document.createRange(); range.selectNodeContents(el); return [el.textContent.trim().slice(0, 20) || el.className, (el.matches('h1') ? range : el).getBoundingClientRect()]; });
            const out = boxes.filter(([, r]) => r.left < 0 || r.right > innerWidth || !r.width).map(([n]) => `${n} off screen`);
            boxes.forEach(([a, p], i) => boxes.slice(i + 1).forEach(([b, q]) => { if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(`${a} / ${b}`); }));
            if (document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways');
            return out;
        });
        expect(wrong, `${viewport.width}px`).toEqual([]);
    }
});

test('the projects are icons, named on hover and focus without running off the screen', async ({ page }) => {
    for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto('/');
        await page.evaluate(() => document.fonts.ready);
        for (const name of Object.keys(PROJECTS)) {
            const link = page.getByRole('list', { name: 'Projects' }).getByRole('link', { name, exact: true }), label = link.locator('span');
            await expect(link.locator('svg')).toBeVisible();
            await expect(label).toHaveCSS('opacity', '0');
            await link.hover();
            await expect(label).toHaveCSS('opacity', '1');
            const box = await label.boundingBox(), size = await link.boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(box.y + box.height).toBeLessThanOrEqual(740);
            expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
            await page.mouse.move(5, 300);
        }
        await page.getByRole('link', { name: 'Gifts', exact: true }).last().focus();
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('.projects a:focus-visible span')).toHaveCSS('opacity', '1');
    }
});

test('a project opens from the foreground', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('list', { name: 'Projects' }).getByRole('link', { name: 'Castle Defense' }).click();
    await expect(page).toHaveURL(/\/castle-defense\/$/);
});

// A small copy of the picture, to tell whether it is moving.
const picture = (page) => page.locator('.view').evaluate((v) => v.toDataURL('image/webp', 0.3));
const holds = async (page) => { const held = await picture(page); await page.waitForTimeout(400); expect(await picture(page) === held).toBe(true); };

test('the lake moves, and pauses', async ({ page }) => {
    await page.goto('/');
    const first = await picture(page);
    await expect.poll(async () => (await picture(page)) === first).toBe(false);
    await page.getByRole('button', { name: 'Pause the animation' }).click();
    await expect(page.getByRole('button', { name: 'Play the animation' })).toBeVisible();
    await holds(page);
});

test('with reduced motion the picture is drawn and holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator('.pause')).toBeHidden();
    expect(await page.locator('.view').evaluate((v) => [...v.getContext('2d').getImageData(v.width / 2, 10, 1, 1).data])).not.toEqual([0, 0, 0, 0]);
    await holds(page);
});

test('a sharper screen shows the same picture', async ({ browser, baseURL }) => {
    const looks = [];
    for (const deviceScaleFactor of [1, 1.5, 2, 3]) {
        const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 }, deviceScaleFactor, reducedMotion: 'reduce' });
        await page.goto('/');
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(200);
        looks.push(await page.locator('.view').evaluate((v) => { const s = document.createElement('canvas'); s.width = 32; s.height = 20; const c = s.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(v, 0, 0, 32, 20); return [...c.getImageData(0, 0, 32, 20).data]; }));
        await page.close();
    }
    for (const look of looks.slice(1)) expect(look.reduce((sum, v, i) => sum + Math.abs(v - looks[0][i]), 0) / look.length).toBeLessThan(5);
});

test.describe('the light', () => {
    test.use({ timezoneId: 'America/Chicago', reducedMotion: 'reduce' });
    const view = (page, when) => expect(page.locator('.view')).toHaveAttribute('aria-label', new RegExp(when));

    test('follows the visitor\'s clock and the season', async ({ page }) => {
        for (const [time, when] of [['2026-12-23T02:00:00', 'at night'], ['2026-12-23T08:00:00', 'at sunrise'], ['2026-12-23T12:30:00', 'by day'], ['2026-12-23T16:45:00', 'at sunset'], ['2026-12-23T19:00:00', 'at night'], ['2026-06-21T19:00:00', 'at sunset'], ['2026-06-21T23:30:00', 'at night']]) {
            await page.clock.setFixedTime(new Date(`${time}${time.includes('-06-') ? '-05:00' : '-06:00'}`));
            await page.goto('/');
            await view(page, when);
        }
        await page.goto('/?hour=12.5');
        await view(page, 'by day');
    });

    test('moves on while the page is open', async ({ page }) => {
        await page.clock.install({ time: new Date('2026-12-23T11:00:00-06:00') });
        await page.goto('/');
        await view(page, 'by day');
        const noon = await picture(page);
        await page.clock.fastForward('10:00:00');
        await view(page, 'at night');
        expect(await picture(page) === noon).toBe(false);
    });

    test('leaves the menu and the name readable at every hour', async ({ page }) => {
        await page.setViewportSize({ width: 1366, height: 800 });
        const low = [];
        for (let hour = 0; hour < 24; hour += 0.5) {
            await page.goto(`/?hour=${hour}`);
            // the brightest of what lies behind the words, against their cream
            const worst = await page.locator('.view').evaluate((v) => {
                const c = v.getContext('2d'), k = v.width / v.clientWidth, light = (r, g, b) => [r, g, b].map((n) => { const s = n / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
                let most = 0; for (const el of document.querySelectorAll('.site-nav__link, h1')) { const b = el.getBoundingClientRect(); if (!b.width) continue; const { data } = c.getImageData(b.left * k, b.top * k, b.width * k, b.height * k); for (let i = 0; i < data.length; i += 44) most = Math.max(most, light(data[i], data[i + 1], data[i + 2])); }
                return (light(253, 240, 213) + 0.05) / (most + 0.05);
            });
            if (worst < 4.5) low.push(`${hour}: ${worst.toFixed(2)}`);
        }
        expect(low).toEqual([]);
    });
});

test('About holds the projects, the contact email and the live counts', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.locator('.projects h3 a')).toHaveText(['Castle Defense', 'Chess Lab', 'Casino', 'Fantasy Football', 'Bitcoin Dashboard', 'Portfolio', 'Gift Board']);
    await expect(page.getByRole('link', { name: 'Siege' })).toHaveAttribute('href', '/castle-defense/siege/');
    await expect(page.getByRole('link', { name: 'jamespalmergill@gmail.com' })).toHaveAttribute('href', 'mailto:jamespalmergill@gmail.com');
    await expect(page.locator('#live-stats')).toBeVisible();
});

test('About lines the drawn lake up with the photo at every width', async ({ page }) => {
    for (const width of [390, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/about/');
        const { photo, shore, overflow } = await page.evaluate(() => {
            const box = (s) => { const { left, top, height } = document.querySelector(s).getBoundingClientRect(); return { left, top, height }; };
            return { photo: box('.scene img'), shore: box('.shore'), overflow: document.documentElement.scrollWidth - innerWidth };
        });
        expect(shore.top).toBeCloseTo(photo.top, 0);
        expect(shore.height).toBeCloseTo(photo.height, 0);
        expect(shore.left).toBeCloseTo(photo.height * 640 / 1024, 0); // shore.svg starts at the photo's 640th pixel
        expect(overflow).toBe(0);
    }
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

test('the menu scrolls to its last link on a short screen, and leaves the page still', async ({ page }) => {
    for (const [width, height] of [[390, 500], [844, 390]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/about/');
        await page.locator('.site-nav__toggle').click();
        const last = page.locator('.site-nav__panel').getByRole('link', { name: 'Login' });
        await expect(page.locator('.site-nav__panel').getByRole('link', { name: 'Home' })).toBeInViewport({ ratio: 1 }); // it has slid in
        await expect(last).not.toBeInViewport();
        await page.mouse.move(100, height - 80);
        await page.mouse.wheel(0, 900);
        await expect(last).toBeInViewport({ ratio: 1 });
        await page.mouse.wheel(0, 900); // past the end
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => scrollY)).toBe(0);
    }
});
