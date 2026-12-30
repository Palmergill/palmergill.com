// The mining explainer: its hashes must be real, and its toys must tell the truth.
const crypto = require('crypto');
const { test, expect } = require('./helpers');

const URL = '/bitcoin-chat/how-it-works/';
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

test('the dashboard links to it', async ({ page }) => {
    await page.goto('/bitcoin-chat/');
    await page.getByRole('link', { name: 'How it works' }).click();
    await expect(page.getByRole('heading', { name: 'How Bitcoin works' })).toBeVisible();
});

test('nothing runs off the side at any width', async ({ page }) => {
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 850 });
        await page.goto(URL);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}`).toBeLessThanOrEqual(0);
    }
});

test('a block never overfills, and the best payers load', async ({ page }) => {
    await page.goto(URL);
    await page.getByRole('button', { name: 'Empty the block' }).click();
    await expect(page.locator('#room')).toHaveText('0%');
    // 102% of a block between them, so the last one can't fit.
    for (const fee of ['6,100', '3,000', '1,100', '2,900', '700', '1,700']) await page.getByRole('button', { name: `fee ${fee} sats` }).click();
    expect(parseInt(await page.locator('#room').textContent(), 10)).toBeLessThanOrEqual(100);
    await expect(page.locator('#loadStatus')).toContainText('No room');
    await page.getByRole('button', { name: 'Load the best payers' }).click();
    const number = async (id) => Number((await page.locator(id).textContent()).replace(/\D/g, ''));
    expect(await number('#fees')).toBeLessThanOrEqual(await number('#feesBest'));
});

test('fingerprints are real SHA-256', async ({ page }) => {
    await page.goto(URL);
    const input = page.getByLabel('Data');
    for (const text of ['', 'Ana pays Ben 1 coin', 'naïve ₿ 🪙', 'x'.repeat(120)]) {
        await input.fill(text);
        await expect(page.locator('#hashOut')).toHaveText(sha(text));
    }
    await page.getByRole('button', { name: 'Change one character' }).click();
    await expect(page.locator('#hashOut')).toHaveText(sha(await input.inputValue()));
    const flipped = Number(await page.locator('#flipped').textContent());
    expect(flipped).toBeGreaterThan(70);
    expect(flipped).toBeLessThan(186);
});

test('digging finds a winner, and digs up the genesis block', async ({ page }) => {
    await page.goto(URL);
    await page.locator('#digCanvas').scrollIntoViewIfNeeded();
    await page.locator('#zeros').fill('2');
    await page.getByRole('button', { name: 'Start digging' }).click();
    await expect(page.locator('#digStatus')).toContainText('Found it', { timeout: 20_000 });
    await expect(page.locator('#digHash')).toHaveText(/^00[0-9a-f]{62}$/);

    await page.getByRole('button', { name: /first block/ }).click();
    await expect(page.locator('#digStatus')).toContainText('real first block', { timeout: 20_000 });
    await expect(page.locator('#digHash')).toHaveText('000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f');
    await expect(page.locator('#slabNonce')).toHaveText('2,083,236,893');
});

test('a rewritten chain can be dug again but stays behind', async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator('#chainStatus')).toHaveText('All five blocks match.');
    await page.getByRole('button', { name: 'Rewrite block 2' }).click();
    await expect(page.locator('.wagon.bad')).toHaveCount(4);
    for (let left = 4; left > 0; left -= 1) {
        await page.locator('.wagon .btn:enabled').click();
        await expect(page.locator('.wagon.bad')).toHaveCount(left - 1);
    }
    await expect(page.locator('#chainStatus')).toContainText('4 blocks shorter');
    await page.getByRole('button', { name: 'Put it back' }).click();
    await expect(page.locator('#chainStatus')).toHaveText('All five blocks match.');
});

test('the race, the difficulty and the reward add up', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL);
    await page.getByRole('button', { name: 'Mine 100 blocks' }).click();
    await expect(page.locator('#raceTotal')).toHaveText('100');
    const wins = await page.locator('.wins').allTextContents();
    expect(wins.reduce((sum, n) => sum + Number(n), 0)).toBe(100);

    // Twice the computers: one fast fortnight, then the difficulty catches up.
    await page.getByRole('button', { name: 'Double the computers' }).click();
    expect(Number(await page.locator('#took').textContent())).toBeLessThan(8);
    await page.getByRole('button', { name: 'Next two weeks' }).click();
    expect(Number(await page.locator('#took').textContent())).toBeGreaterThan(12.5);

    for (const [year, reward] of [['2010', '50'], ['2013', '25'], ['2025', '3.125'], ['2141', '0']]) {
        await page.locator('#year').fill(year);
        await expect(page.locator('#rewardOut')).toHaveText(reward);
    }
    await expect(page.locator('#made')).toHaveText('21.0');
});
