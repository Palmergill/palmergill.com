// Part two of the Bitcoin guide: real keys and signatures, and honest toys.
const { test, expect } = require('./helpers');
const Keys = require('../bitcoin-chat/how-it-works/payments/keys.js');

const URL = '/bitcoin-chat/how-it-works/payments/';
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = (b) => Buffer.from(b).toString('hex');
const number = async (locator) => Number((await locator.textContent()).replace(/[^\d.]/g, ''));

test('keys, signatures and addresses match the published test vectors', () => {
    // BIP340 vector 0
    const secret = bytes('03'.padStart(64, '0')), message = new Uint8Array(32);
    const pub = Keys.publicKey(secret), signature = Keys.sign(message, secret);
    expect(hex(pub)).toBe('f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9');
    expect(hex(signature)).toBe('e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5ebeee8fdb2172f477df4900d310536c0');
    expect(Keys.verify(signature, message, pub)).toBe(true);
    message[0] = 1;
    expect(Keys.verify(signature, message, pub)).toBe(false);
    // BIP86, first receiving address
    expect(Keys.address(bytes('cc8a4bc64d897bddc5fbc2f670f7a8ba0b386779106cf1223c6fc5d7cd6fc115'), 'bc')).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
});

test('the two parts link to each other', async ({ page }) => {
    await page.goto('/bitcoin-chat/how-it-works/');
    await page.getByRole('navigation', { name: 'Parts' }).getByRole('link', { name: /Part two/ }).click();
    await expect(page.getByRole('heading', { name: 'How a payment travels' })).toBeVisible();
    await page.getByRole('navigation', { name: 'Parts' }).getByRole('link', { name: /Part one/ }).click();
    await expect(page.getByRole('heading', { name: 'How Bitcoin works' })).toBeVisible();
});

test('nothing runs off the side at any width', async ({ page }) => {
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 850 });
        await page.goto(URL);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}`).toBeLessThanOrEqual(0);
    }
});

test('the address belongs to the key, on the test network only', async ({ page }) => {
    await page.goto(URL);
    const matches = async () => {
        const address = await page.locator('#address').textContent();
        expect(address).toMatch(/^tb1p[a-z0-9]{58}$/);
        expect(address).toBe(Keys.address(Keys.publicKey(bytes(await page.locator('#keyHex').textContent()))));
        return address;
    };
    const first = await matches();
    await page.getByRole('button', { name: 'Recut one tooth' }).click();
    const second = await matches();
    expect(second).not.toBe(first);
    await page.getByRole('button', { name: 'Make a new key' }).click();
    expect(await matches()).not.toBe(second);
});

test('coins in always equal coins out', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL);
    for (const pay of ['2000', '30000', '50000', '70000', '86000']) {
        await page.locator('#amount').fill(pay);
        await page.getByRole('button', { name: 'Let the wallet choose' }).click();
        const [melted, change, fee] = await Promise.all(['#melted', '#change', '#fee'].map((id) => number(page.locator(id))));
        expect(melted, `paying ${pay}`).toBe(Number(pay) + change + fee);
        expect(fee).toBeGreaterThan(0);
    }
    for (const coin of await page.locator('#purse [aria-pressed=true]').all().then((all) => Promise.all(all.map((c) => c.getAttribute('aria-label'))))) await page.locator(`#purse [aria-label="${coin}"]`).click();
    await expect(page.locator('#coinStatus')).toContainText('short');
});

test('a changed payment or a stranger’s key breaks the seal', async ({ page }) => {
    await page.goto(URL);
    const verdict = page.locator('#verdict');
    await expect(verdict).toContainText('Valid: Ana');
    await page.getByRole('button', { name: 'Change the amount' }).click();
    await expect(verdict).toHaveText('Not valid');
    await page.getByRole('textbox', { name: 'The payment' }).fill('Ana pays Ben 30,000 sats');
    await expect(verdict).toContainText('Valid: Ana');
    await page.getByRole('button', { name: /stranger/ }).click();
    await expect(verdict).toHaveText('Not valid');
    await page.getByRole('button', { name: 'Sign as Ana' }).click();
    await expect(verdict).toContainText('Valid: Ana');
});

for (const reducedMotion of ['no-preference', 'reduce']) {
    test(`payments spread and forgeries stop (${reducedMotion})`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.goto(URL);
        await page.locator('#netCanvas').scrollIntoViewIfNeeded();
        await page.getByRole('button', { name: 'Send the payment' }).click();
        await expect(page.locator('#netStatus')).toContainText('Everyone has it', { timeout: 20_000 });
        await expect(page.locator('#have')).toHaveText('54');
        await page.getByRole('button', { name: 'Send a forged one' }).click();
        await expect(page.locator('#netStatus')).toContainText('threw it away', { timeout: 20_000 });
        await expect(page.locator('#have')).toHaveText('0');
        await page.getByRole('button', { name: 'Switch off a third' }).click();
        await expect(page.locator('#online')).toHaveText('36');
        await expect(page.locator('#netStatus')).not.toBeEmpty({ timeout: 20_000 });
        await page.getByRole('button', { name: 'Switch all back on' }).click();
        await expect(page.locator('#netStatus')).toContainText('Everyone has it', { timeout: 20_000 });
    });
}

test('a higher bid catches an earlier block', async ({ page }) => {
    await page.goto(URL);
    await page.locator('#bid').fill('1');
    const low = await number(page.locator('#ahead'));
    await page.locator('#bid').fill('30');
    expect(await number(page.locator('#ahead'))).toBeLessThan(low);
    await page.locator('#bid').fill('1');
    await page.getByRole('button', { name: 'Next block leaves' }).click();
    await expect(page.locator('#queueStatus')).toContainText('Left behind');
    await page.locator('#bid').fill('30');
    await page.getByRole('button', { name: 'Next block leaves' }).click();
    await expect(page.locator('#queueStatus')).toContainText('On board after 2 blocks, for 6,360 sats');
});

test('confirmations cut the cheat’s odds, and only Ben’s key opens his coin', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL);
    // Rosenfeld's published table for a 10% attacker: 20%, 5.6%, 1.71%
    for (const odds of ['20%', '5.6%', '1.7%']) {
        await expect(page.locator('#odds')).toHaveText(odds);
        await page.getByRole('button', { name: 'Add a block' }).click();
    }
    await page.getByRole('button', { name: 'Let the cheat try' }).click();
    await expect(page.locator('#towerStatus')).toContainText('of 1 tries worked');

    for (const who of ['Ana’s', 'the miner’s']) {
        await page.getByRole('button', { name: `Try ${who} key` }).click();
        await expect(page.locator('#lockStatus')).toContainText('doesn’t fit');
        await expect(page.locator('#home')).not.toHaveClass(/open/);
    }
    await page.getByRole('button', { name: 'Try Ben’s key' }).click();
    await expect(page.locator('#home')).toHaveClass(/open/);
});
