// One real round of each casino game, played through the page.
const { test, expect } = require('./helpers');

test('blackjack deals and settles a hand', async ({ page }) => {
    await page.goto('/blackjack/');
    await page.getByRole('button', { name: '$25', exact: true }).click();
    await page.locator('#dealButton').click();
    await expect(page.locator('#dealerCards > *').first()).toBeVisible();

    // Stand on whatever we get; decline insurance if it is offered.
    await expect(async () => {
        if (await page.locator('#declineInsuranceButton').isVisible()) {
            await page.locator('#declineInsuranceButton').click();
        }
        if (await page.locator('#standButton').isEnabled()) {
            await page.locator('#standButton').click();
        }
        await expect(page.locator('#dealButton')).toBeEnabled({ timeout: 500 });
    }).toPass({ timeout: 15_000 });
});

test('craps takes a pass line bet and rolls', async ({ page }) => {
    await page.goto('/craps/');
    await expect(page.locator('#balance')).toHaveText('$1,000');
    // On desktop the line wraps the layout's corner, so its center is under other bets.
    await page.locator('#passLineBtn .label').click();
    await expect(page.locator('#balance')).toHaveText('$995');
    await page.locator('#rollButton').click();
    await expect(page.locator('#rollTotal')).toHaveText(/^([2-9]|1[0-2])$/);
    await expect(page.locator('#rollHistory li')).toHaveCount(1);
    await expect(page.locator('#gameStatus')).toBeVisible();
    await expect(page.locator('#gameStatus')).not.toHaveText('Rolling...');
});

test('craps shows prop bets on the felt on desktop and in a sheet on phones', async ({ page }) => {
    await page.goto('/craps/');
    await page.locator('#hard8TileBtn').click();
    await expect(page.locator('#hard8TileBtn .board-chip')).toHaveText('$5');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#hard8TileBtn')).toBeHidden();
    await page.locator('#centerBoardBtn').click();
    await expect(page.locator('#hard8TileBtn')).toBeInViewport({ ratio: 0.99 });
    // The chip tray stays in reach under the sheet.
    await page.locator('.tray-chip[data-chip="25"]').click();
    await page.locator('#yo11TileBtn').click();
    await expect(page.locator('#yo11TileBtn .board-chip')).toHaveText('$25');
});

test('high card flush deals seven cards', async ({ page }) => {
    await page.goto('/high-card-flush/');
    await page.locator('#dealButton').click();
    await expect(page.locator('#playerCards > *, [aria-label="Player cards"] > *')).toHaveCount(7);
});

test('poker seats the player at a table with bots', async ({ page }) => {
    await page.goto('/poker/');
    await page.locator('#start-btn').click();
    await expect(page.locator('#pot-amount')).not.toHaveText('0', { timeout: 15_000 });
    await expect(page.locator('#your-chips')).toBeVisible();
});

test('craps strategy runs a simulation', async ({ page }) => {
    await page.goto('/craps-strategy/');
    await page.locator('#preset').selectOption({ index: 1 });
    await page.locator('#runBtn').click();
    await expect(page.locator('#resultsPanel')).toBeVisible({ timeout: 30_000 });
});

// Pure engine checks, run in Node: no page needed.
test('craps strategy: a strategy with no line bet still plays off the point', () => {
    const Strategy = require('../craps-strategy/strategy.js');
    const Engine = require('../craps-strategy/engine.js');
    // The puck used to move only when the player bet the pass or don't pass,
    // so place-only and come-only strategies never put a chip down.
    for (const bets of [
        [{ type: 'place6', units: 1 }, { type: 'place8', units: 1 }],
        [{ type: 'come', units: 1 }],
    ]) {
        const spec = Strategy.normalize({ name: 'no line bet', bets }, { buyIn: 500, baseUnit: 5, seed: 7 });
        const { stats } = Engine.runSimulation(spec, { trials: 20, maxRolls: 200 });
        expect(stats.totalWagered).toBeGreaterThan(0);
    }
});

// Safari's viewports on iPhone Duo, from WebKit's Safari 27.1 notes: the small
// viewport height, with the browser controls showing.
const DUO = {
    'outer portrait': [382, 580],
    'outer landscape': [594, 368],
    'inner portrait': [669, 867],
    'inner landscape': [951, 585],
    'split view': [385, 571],
};

const DUO_GAMES = {
    blackjack: {
        play: async (page) => {
            await page.locator('#dealButton').click();
            await expect(page.locator('#playerHands .card').first()).toBeVisible();
        },
        // A dealt hand can go straight to insurance or a finished round, so
        // check the panel rather than any one set of buttons.
        onScreen: ['#dealerCards', '#statusText', '#balance', '#playerHands', '.control-panel'],
    },
    'high-card-flush': {
        play: async (page) => {
            await page.locator('#dealButton').click();
            await expect(page.locator('#decisionPanel')).toBeVisible();
        },
        onScreen: ['#dealerCards', '#statusText', '#playerCards', '#foldButton', '[data-raise="3"]'],
    },
    craps: {
        play: async (page) => {
            await page.locator('#passLineBtn .label').click();
            await expect(page.locator('#balance')).toHaveText('$995');
        },
        onScreen: ['#balance', '#boardPlace4Btn', '#fieldBoardBtn', '#passLineBtn', '#centerBoardBtn', '[data-chip="500"]', '#rollButton'],
    },
    poker: {
        play: async (page) => {
            await page.locator('#start-btn').click();
            await expect(page.locator('#your-cards .card')).toHaveCount(2, { timeout: 15_000 });
        },
        onScreen: ['#pot-amount', '#community-cards', '#your-cards', '#your-chips', '#btn-fold', '#btn-call', '#btn-raise'],
    },
};

for (const [game, { play, onScreen }] of Object.entries(DUO_GAMES)) {
    test(`${game} keeps the table and controls on one iPhone Duo screen`, async ({ page }) => {
        for (const [pose, [width, height]] of Object.entries(DUO)) {
            await test.step(pose, async () => {
                await page.setViewportSize({ width, height });
                await page.goto(`/${game}/`);
                await page.evaluate(() => localStorage.clear());
                await page.reload();
                await play(page);
                expect(await page.evaluate(() => document.documentElement.scrollWidth), `${pose} width`).toBeLessThanOrEqual(width);
                expect(await page.evaluate(() => window.scrollY), `${pose} scroll`).toBe(0);
                for (const selector of onScreen) {
                    await expect(page.locator(selector).first(), `${pose}: ${selector}`).toBeInViewport({ ratio: 0.99 });
                }
            });
        }
    });
}
