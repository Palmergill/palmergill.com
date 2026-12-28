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

// Puts the craps table in a given state, as if the bets had been made there.
const setCraps = (page, state) => page.evaluate((next) => {
    __setGameState(next);
    updateBalance();
    updateAllDisplays();
}, state);
const crapsState = (page) => page.evaluate(() => __getGameState());

test('craps counts a place bet win in the session and the casino stats', async ({ page }) => {
    await page.goto('/craps/');
    await setCraps(page, { point: 6, isComeOutRoll: false, bets: { place5: 25 } });
    await page.evaluate(() => resolveRoll(2, 3));
    await expect(page.locator('#rollNet')).toHaveText('+$35');
    await expect(page.locator('[data-role="pnl-value"]')).toHaveText('+$35');
    const stats = await page.evaluate(() => CasinoProfile.getGameStats('craps'));
    expect(stats).toMatchObject({ handsPlayed: 1, netProfit: 35, biggestWin: 35 });
});

test("craps closes Don't Pass once a point is set, except to lay odds", async ({ page }) => {
    await page.goto('/craps/');
    await setCraps(page, { point: 4, isComeOutRoll: false });
    await expect(page.locator('#dontPassBtn')).toBeDisabled();
    await page.evaluate(() => {
        lastBets = { bets: { ...bets, dontPass: 100, field: 5 }, comeBets: [], dontComeBets: [] };
        repeatLastBets();
    });
    expect((await crapsState(page)).bets).toMatchObject({ dontPass: 0, field: 5 });

    await setCraps(page, { bets: { dontPass: 25 } });
    await page.locator('#dontPassBtn .label').click();
    await expect(page.locator('#modalTitle')).toHaveText("Don't Pass Odds");
});

test('craps locks the bets while the dice are out', async ({ page }) => {
    await page.goto('/craps/');
    await page.locator('#passLineBtn .label').click();
    const during = await page.evaluate(() => {
        rollDice();
        clearAllBets();
        placeSelectedChip('field');
        resetBankrollFromGame();
        return __getGameState();
    });
    expect(during).toMatchObject({ balance: 995, bets: { passLine: 5, field: 0 } });
});

test('craps keeps the bets on the table through a reload, in one tab only', async ({ page, context }) => {
    await page.goto('/craps/');
    const table = {
        point: 6, isComeOutRoll: false, balance: 700, bets: { passLine: 100 }, oddsBets: { passLine: 150 },
        comeBets: [{ id: 1, point: 9, amount: 25, odds: 0 }], dontComeBets: [{ id: 2, point: null, amount: 25, odds: 0 }],
    };
    await setCraps(page, table);
    await page.reload();
    const back = await crapsState(page);
    expect(back).toMatchObject({ point: 6, balance: 700, bets: { passLine: 100 }, oddsBets: { passLine: 150 } });
    expect(back.comeBets).toMatchObject([{ point: 9, amount: 25 }]);
    expect(back.dontComeBets).toMatchObject([{ point: null, amount: 25 }]);
    await expect(page.locator('#phaseText')).toHaveText('Point 6');

    const second = await context.newPage();
    await second.goto('/craps/');
    expect((await crapsState(second)).bets.passLine).toBe(0);
});

test('craps settles a roll in progress when the player leaves', async ({ page }) => {
    await page.goto('/craps/');
    await page.evaluate(() => {
        __setGameState({ balance: 975, point: 6, isComeOutRoll: false, bets: { passLine: 25 } });
        updateBalance();
        // 3 and 4: a seven-out
        const real = Math.random;
        const dice = [0.4, 0.6];
        Math.random = () => (dice.length ? dice.shift() : real());
        rollDice();
        Math.random = real;
    });
    await page.reload();
    expect(await crapsState(page)).toMatchObject({ balance: 975, point: null, bets: { passLine: 0 } });
});

test('craps reset takes the bets down with the old bankroll', async ({ page }) => {
    await page.goto('/craps/');
    await page.locator('.tray-chip[data-chip="500"]').click();
    await page.locator('#passLineBtn .label').click();
    await page.locator('#resetBankrollBtn').click();
    await page.locator('#clearAllBtn').click();
    await expect(page.locator('#balance')).toHaveText('$1,000');
});

test('craps takes $1 chips on center bets only', async ({ page }) => {
    await page.goto('/craps/');
    await page.locator('.tray-chip[data-chip="1"]').click();
    await page.locator('#hard8TileBtn').click();
    await expect(page.locator('#balance')).toHaveText('$999');
    await page.locator('#fieldBoardBtn').click();
    await expect(page.locator('#modalCurrentBet')).toHaveText('Minimum bet is $5');
    await expect(page.locator('#balance')).toHaveText('$999');
});

test('craps odds stay legal and are only offered when some can be added', async ({ page }) => {
    await page.goto('/craps/');
    await setCraps(page, { balance: 850, point: 6, isComeOutRoll: false, bets: { passLine: 25 }, oddsBets: { passLine: 125 } });
    await expect(page.locator('#maxOddsBtn')).toBeDisabled();
    await expect(page.locator('#customOddsBtn')).toBeDisabled();

    // 6:5 odds only pay whole dollars in $5 steps, so taking $3 down takes $5.
    await page.evaluate(() => { openBetModal('place8'); closeBetModal(); });
    await page.locator('#passLineBtn .label').click();
    await expect(page.locator('#modalBetExplain')).toBeEmpty();
    await page.locator('#betInput').fill('3');
    await page.getByRole('button', { name: 'Remove Odds' }).click();
    expect((await crapsState(page)).oddsBets.passLine).toBe(120);
    await expect(page.locator('#balance')).toHaveText('$855');

    // $5 can't lay 1x against a 6 (it takes $6), so the picker starts at 2x.
    await setCraps(page, { bets: { passLine: 0, dontPass: 5 }, oddsBets: { passLine: 0 } });
    await page.locator('#customOddsBtn').click();
    await expect(page.locator('#popupOddsButtons button')).toHaveText(['2x', '3x', '4x', '5x']);
});

test("craps repeat leaves a Don't Come bet that is already on a number", async ({ page }) => {
    await page.goto('/craps/');
    await setCraps(page, { balance: 970, bets: { field: 5 }, dontComeBets: [{ id: 9, point: 4, amount: 25, odds: 0 }] });
    await page.evaluate(() => {
        lastBets = { bets: { ...bets }, comeBets: [], dontComeBets: dontComeBets.map((bet) => ({ ...bet })) };
        repeatLastBets();
    });
    expect(await crapsState(page)).toMatchObject({ balance: 970, bets: { field: 5 }, dontComeBets: [{ point: 4, amount: 25 }] });
});

test('craps follows a bankroll changed in another tab', async ({ page, context }) => {
    await page.goto('/craps/');
    const other = await context.newPage();
    await other.goto('/casino/');
    await other.evaluate(() => CasinoProfile.setBankroll(412.5));
    await expect(page.locator('#balance')).toHaveText('$412.50');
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
                await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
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
