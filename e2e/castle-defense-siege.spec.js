// Castle Defense: Siege, the full game. Buy, upgrade and sell defenses,
// send waves, and pick a saved game back up.
const { test, expect } = require('./helpers');

const STORE = 'castle-defense:siege:v1';
const GAME = { v: 1, id: 'e2e', difficulty: 'normal', gold: 220, hp: 20, wave: 0, kills: 0, leaked: 0, earned: 0, paidWave: 0, endless: false, won: false, defenses: [] };

// Start on a fixed map, so the tiles below never move.
async function seededGame(page) {
    await page.addInitScript(([key, game]) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ game }));
    }, [STORE, GAME]);
    await page.goto('/castle-defense/siege/');
    // The best grass tile for a tower on this map, and a road tile.
    return page.evaluate(() => {
        const G = window.CastleDefenseGame;
        const map = G.siegeMap('e2e');
        let grass = null;
        let road = null;
        for (let x = 0; x < G.SIZE; x++) {
            for (let y = 0; y < G.SIZE; y++) {
                if (G.isRoad(map, x, y)) road = road || { x, y };
                if (!G.isGrass(map, x, y)) continue;
                let near = 0;
                for (let d = 0; d < map.length; d += 0.2) {
                    const p = G.pointAt(map, d);
                    if (Math.hypot(p.x - x - 0.5, p.y - y - 0.5) < 2) near += 1;
                }
                if (!grass || near > grass.near) grass = { x, y, near };
            }
        }
        return { grass, road };
    });
}

async function clickTile(page, { x, y }) {
    await page.locator('#board').scrollIntoViewIfNeeded();
    const box = await page.locator('#board').boundingBox();
    await page.mouse.click(box.x + ((x + 0.5) / 8) * box.width, box.y + ((y + 0.5) / 8) * box.height);
}

test('a first visit asks for a difficulty, then starts with its gold', async ({ page }) => {
    await page.goto('/castle-defense/siege/');
    const card = page.getByRole('dialog');
    await expect(card.getByRole('heading', { name: 'New game' })).toBeVisible();
    await card.getByRole('button', { name: /Easy/ }).click();
    await expect(card).toBeHidden();
    await expect(page.locator('#goldValue')).toHaveText('260');
    await expect(page.locator('#hpMax')).toHaveText('30');
    await expect(page.locator('#modeLabel')).toHaveText('Full game · Easy');
    // Nothing built yet, so there's nothing to send a wave against.
    await expect(page.locator('#waveButton')).toBeDisabled();
});

test('buy, upgrade and sell a tower, then send a wave and resume after it', async ({ page }) => {
    const { grass, road } = await seededGame(page);
    const gold = page.locator('#goldValue');
    await expect(gold).toHaveText('220');

    // Towers go on the grass, not the road.
    await page.getByRole('button', { name: /Archer/ }).click();
    await clickTile(page, road);
    await expect(page.locator('#toast')).toHaveText(/Towers go on the grass/);
    await clickTile(page, grass);
    await expect(gold).toHaveText('140');

    // Click it to upgrade it.
    await page.keyboard.press('Escape');
    await clickTile(page, grass);
    const picked = page.locator('#picked');
    await expect(picked).toContainText('Level 1 of 5');
    await picked.getByRole('button', { name: 'Upgrade · 56 gold' }).click();
    await expect(picked).toContainText('Level 2 of 5');
    await expect(gold).toHaveText('84');

    // Selling before it has seen a wave pays everything back.
    await picked.getByRole('button', { name: 'Sell · +136' }).click();
    await expect(gold).toHaveText('220');
    await expect(picked).toBeHidden();

    // Build a Sniper there instead. Clicking it again while building picks
    // it rather than building on top of it.
    await page.getByRole('button', { name: /Sniper/ }).click();
    await clickTile(page, grass);
    await expect(gold).toHaveText('100');
    await clickTile(page, grass);
    await expect(picked).toContainText('Sniper');
    await expect(gold).toHaveText('100');

    // Send wave 1 and let it play out fast.
    await expect(page.locator('#nextWave')).toContainText('7 Walkers');
    await page.getByRole('button', { name: 'Send wave 1' }).click();
    await expect(page.locator('#waveValue')).toHaveText('1');
    await page.getByRole('button', { name: '4×' }).click();
    // Clearing it pays the kills and the wave bonus.
    await expect(page.locator('#waveLabel')).toHaveText('Send wave 2', { timeout: 30_000 });
    const after = Number(await gold.textContent());
    expect(after).toBeGreaterThan(100 + 20);

    // After a sale it's worth 70% of the price.
    await page.keyboard.press('Escape');
    await clickTile(page, grass);
    await expect(picked.getByRole('button', { name: 'Sell · +84' })).toBeVisible();

    // The game saved between waves.
    await page.reload();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('#waveValue')).toHaveText('1');
    await expect(gold).toHaveText(String(after));
});

test('the rules list every defense with its prices', async ({ page }) => {
    await seededGame(page);
    await page.getByRole('button', { name: /Rules/ }).click();
    const card = page.getByRole('dialog');
    await card.getByRole('button', { name: 'Defenses' }).click();
    await expect(card.locator('.cd-rules__defense')).toHaveCount(9);
    await expect(card).toContainText('Price');
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card).toBeHidden();
});
