// Poker front end. Most tests script the API so a hand can be put in an exact
// spot; the lobby and reload tests use the real one.
const { test, expect } = require('./helpers');

const SUITS = { h: 'HEARTS', d: 'DIAMONDS', c: 'CLUBS', s: 'SPADES' };
const RANKS = { A: 14, K: 13, Q: 12, J: 11, T: 10 };
const cards = (text) => text.split(' ').filter(Boolean).map((c) => ({
    rank: RANKS[c[0]] ?? Number(c[0]), suit: SUITS[c[1]], display: c,
}));

function player(id, name, extra = {}) {
    return {
        id, name, chips: 1000, hand: [], bet: 0, total_bet: 0, folded: false, is_all_in: false,
        is_human: id === 'p0', is_dealer: false, is_small_blind: false, is_big_blind: false, ...extra,
    };
}

// Hero on the button facing the big blind, everyone else still in.
function state(extra = {}) {
    return {
        game_id: 'mockgame', phase: 'preflop', pot: 30, current_bet: 20, min_raise: 20, raise_allowed: true,
        community_cards: [], current_player: 'p0', winners: [], last_action: null, last_ai_action: null,
        hand_number: 1, game_type: 'single', small_blind: 10, big_blind: 20, tournament: null,
        players: [
            player('p0', 'Palmer', { hand: cards('Ah Kd') }),
            player('p1', 'Alex', { chips: 990, bet: 10, total_bet: 10 }),
            player('p2', 'Sam', { chips: 980, bet: 20, total_bet: 20 }),
        ],
        ...extra,
    };
}

function showdown(players, winners, extra = {}) {
    return state({ phase: 'showdown', current_player: null, current_bet: 0, players, winners, ...extra });
}

// Serves `current` to every read and records what the page asks to do.
async function mockTable(page, initial, onAction) {
    const table = { current: initial, actions: [] };
    await page.routeWebSocket('**/api/poker/**', () => {});
    await page.route('**/api/poker/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/games')) {
            return route.fulfill({ json: { game_id: 'mockgame', player_id: 'p0', player_token: 't', state: table.current } });
        }
        if (/\/(action|next-hand|buy-back)$/.test(url.pathname)) {
            const body = route.request().postDataJSON();
            table.actions.push(url.pathname.endsWith('/action') ? { action: body.action, amount: body.amount } : { action: url.pathname.split('/').pop() });
            if (onAction) table.current = onAction(table.current, body) || table.current;
        }
        return route.fulfill({ json: table.current });
    });
    return table;
}

async function sit(page, button = '#start-btn') {
    await page.goto('/poker/');
    if (button !== '#start-btn') await page.locator('.secondary-modes summary').click();
    await page.locator(button).click();
    await expect(page.locator('#your-cards .card')).toHaveCount(2);
}

test('poker: dragging the raise slider never plays the hand', async ({ page }) => {
    const table = await mockTable(page, state());
    await sit(page);
    await page.locator('#btn-raise').click();
    const box = await page.locator('#raise-slider').boundingBox();
    const y = box.y + box.height / 2;
    for (const [from, to] of [[0.2, 0.8], [0.8, 0.2]]) {
        await page.mouse.move(box.x + box.width * from, y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * to, y);
        await page.mouse.up();
    }
    await page.waitForTimeout(200);
    expect(table.actions).toEqual([]);
    await expect(page.locator('#raise-container')).toBeVisible();
});

test('poker: touch gestures work on the table and not on the controls', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const table = await mockTable(page, state());
    await sit(page);
    const cdp = await context.newCDPSession(page);
    const swipe = async (selector, dx) => {
        const box = await page.locator(selector).boundingBox();
        const y = box.y + box.height / 2;
        const x = box.x + box.width / 2 - dx / 2;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await page.locator('#btn-raise').tap();
    await swipe('#raise-slider', -150);
    await page.locator('#btn-min').tap();
    await page.locator('#btn-pot').tap();
    await page.locator('#btn-cancel').tap();
    await swipe('.your-section', -150);
    await swipe('#pot-amount', 150); // Facing a bet: no check to make.
    await page.waitForTimeout(200);
    expect(table.actions).toEqual([]);
    await swipe('#pot-amount', -150);
    await expect.poll(() => table.actions).toEqual([{ action: 'fold', amount: undefined }]);
    await context.close();
});

test('poker: browser shortcuts are not betting shortcuts', async ({ page }) => {
    const table = await mockTable(page, state());
    await sit(page);
    for (const key of ['Meta+f', 'Control+f', 'Meta+c', 'Control+c']) await page.keyboard.press(key);
    await page.locator('.hud-rules').click();
    await page.keyboard.press('f');
    await page.waitForTimeout(200);
    expect(table.actions).toEqual([]);
    await page.locator('[data-rules-close]').click();
    await page.keyboard.press('f');
    await expect.poll(() => table.actions).toEqual([{ action: 'fold', amount: undefined }]);
});

test('poker: the pot button makes a legal pot-sized raise', async ({ page }) => {
    const table = await mockTable(page, state());
    await sit(page);
    await page.locator('#btn-raise').click();
    await page.locator('#btn-pot').click();
    // Call 20 into 30 makes the pot 50, so the raise is 50 on top: 70 in all.
    await expect(page.locator('#btn-confirm-raise')).toHaveText('Raise to 70');
    await page.locator('#btn-confirm-raise').click();
    await expect.poll(() => table.actions).toEqual([{ action: 'raise', amount: 50 }]);
});

test('poker: a stack too short for a full raise can still move all in', async ({ page }) => {
    const s = state();
    s.players[0].chips = 30;
    const table = await mockTable(page, s);
    await sit(page);
    await page.locator('#btn-raise').click();
    await expect(page.locator('#btn-confirm-raise')).toHaveText('All in 30');
    await page.locator('#btn-confirm-raise').click();
    await expect.poll(() => table.actions).toEqual([{ action: 'raise', amount: 10 }]);
});

test('poker: hands are named from the best five cards', async ({ page }) => {
    await page.goto('/poker/');
    const name = (hole, board) => page.evaluate(([h, b]) => evaluateHandStrength(h, b), [cards(hole), cards(board)]);
    expect(await name('Kh Kd', 'Ks 7h 7d 7c 2s')).toBe('Full House - Kings full of 7s');
    // A flush and a straight in the same seven cards are not a straight flush.
    expect(await name('Ah 2h', '9h 8h 7h 6c 5d')).toBe('Flush');
    expect(await name('Ah 2h', '3h 4h 5h Kc Kd')).toBe('Straight Flush - 5 high');
    expect(await name('Ac 2h', '3h 4d 5h Kc Kd')).toBe('Straight - 5 high');
    expect(await name('Kh Qd', 'Kd Qs 7h 7d 2c')).toBe('Two Pair - Kings and Queens');
});

test('poker: getting an uncalled bet back is not a win', async ({ page }) => {
    const s = showdown([
        player('p0', 'Palmer', { chips: 500, hand: cards('2c 3d'), total_bet: 1000 }),
        player('p1', 'Alex', { chips: 1000, hand: cards('Ah Ad'), total_bet: 500, is_all_in: true }),
    ], [
        { id: 'p0', name: 'Palmer', amount: 500, hand: cards('2c Ks 9s 8d 6h') },
        { id: 'p1', name: 'Alex', amount: 1000, hand: cards('Ah Ad Ks 9s 8d') },
    ], { community_cards: cards('Ks 9s 8d 6h 4c'), pot: 1500 });
    await mockTable(page, state(), () => s);
    await sit(page);
    await page.locator('#btn-call').click();
    await expect(page.locator('#showdown-title')).toHaveText('Alex wins');
    await expect(page.locator('#showdown-details')).toHaveText('Pair of Aces · +1,000');
});

test('poker: statistics count a finished hand once, with its cards and net result', async ({ page }) => {
    const s = showdown([
        player('p0', 'Palmer', { chips: 1100, hand: cards('Ah Ad'), total_bet: 100 }),
        player('p1', 'Alex', { chips: 900, hand: cards('Kh Kd'), total_bet: 100 }),
    ], [{ id: 'p0', name: 'Palmer', amount: 200, hand: cards('Ah Ad Qs 9s 8d') }],
    { community_cards: cards('Qs 9s 8d 6h 4c'), pot: 200 });
    await mockTable(page, state(), () => s);
    await sit(page);
    await page.locator('#btn-call').click();
    await expect(page.locator('#showdown-title')).toHaveText('You win');
    await page.waitForTimeout(2200);
    await page.locator('#leave-table-btn').click();
    await page.locator('#stats-btn').click();
    const stat = (label) => page.locator('.stat-row', { hasText: label }).locator('.stat-value');
    await expect(stat('Hands')).toHaveText('1');
    await expect(stat('Win rate')).toHaveText('100.0%');
    await expect(stat('Net')).toHaveText('+100');
    await expect(page.locator('.hand-history-row')).toHaveCount(1);
    await expect(page.locator('.hh-cards')).toContainText('A♥ A♦');
    await expect(page.locator('.hh-amt')).toHaveText('+100');
    await page.keyboard.press('Escape');
    await expect(page.locator('#stats-modal')).toBeHidden();
});

test('poker: busting out of a sit & go shows the finish, not a buy-back', async ({ page }) => {
    const players = [
        player('p0', 'Palmer', { chips: 0, hand: cards('2c 3d'), total_bet: 1500 }),
        player('p1', 'Alex', { chips: 3000, hand: cards('Ah Ad'), total_bet: 1500 }),
        player('p2', 'Sam', { chips: 4500, folded: true }),
    ];
    const standings = [['p2', 'Sam', 4500], ['p1', 'Alex', 3000], ['p0', 'Palmer', 0]]
        .map(([player_id, name, chips], i) => ({ rank: i + 1, player_id, name, chips }));
    const s = showdown(players, [{ id: 'p1', name: 'Alex', amount: 3000, hand: cards('Ah Ad Ks 9s 8d') }], {
        community_cards: cards('Ks 9s 8d 6h 4c'), pot: 3000, game_type: 'tournament',
        tournament: { level: 2, next_level_in: 3, eliminated: ['p0'], standings, over: false },
    });
    await mockTable(page, state(), () => s);
    await sit(page, '#start-tournament-btn');
    await page.locator('#btn-call').click();
    await expect(page.locator('#showdown-title')).toHaveText('Finished 3rd of 3');
    await page.getByRole('button', { name: 'New game' }).click();
    await expect(page.locator('#start-btn')).toBeEnabled();
});

test('poker: running out of time checks when checking is free', async ({ page }) => {
    await page.clock.install();
    const s = state({ phase: 'flop', current_bet: 0, community_cards: cards('Ks 9s 8d') });
    s.players.forEach((p) => { p.bet = 0; });
    const table = await mockTable(page, s, (cur) => ({ ...cur, current_player: 'p1' }));
    await sit(page);
    await page.clock.runFor(31_500);
    await expect.poll(() => table.actions).toEqual([{ action: 'check', amount: undefined }]);
});

test('poker: leaving a lobby leaves Play working', async ({ page }) => {
    await page.goto('/poker/');
    await page.locator('.secondary-modes summary').click();
    await page.locator('#create-multiplayer-btn').click();
    await expect(page.locator('#lobby-screen')).toBeVisible();
    await page.locator('#leave-lobby-btn').click();
    await expect(page.locator('#start-btn')).toBeEnabled();
});

test('poker: guests wait in the lobby and follow the table into the next hand', async ({ page, browser, baseURL }) => {
    await page.goto('/poker/');
    await page.locator('.secondary-modes summary').click();
    await page.locator('#create-multiplayer-btn').click();
    await expect(page.locator('#lobby-game-id')).toHaveText(/[0-9a-f]{8}/);
    const code = (await page.locator('#lobby-game-id').textContent()).match(/[0-9a-f]{8}/)[0];

    const context = await browser.newContext({ baseURL });
    const guest = await context.newPage();
    await guest.goto('/poker/');
    await guest.locator('#player-name').fill('Guest');
    await guest.locator('.secondary-modes summary').click();
    await guest.locator('#join-multiplayer-btn').click();
    // Phone keyboards capitalise the first letter.
    await guest.locator('#join-game-id').fill(code.toUpperCase());
    await guest.locator('#join-game-id').press('Enter');
    await expect(guest.locator('#lobby-screen')).toBeVisible();
    await expect(guest.locator('#start-multiplayer-btn')).toBeHidden();

    await page.locator('#start-multiplayer-btn').click({ timeout: 10_000 });
    await expect(guest.locator('#your-cards .card')).toHaveCount(2, { timeout: 10_000 });
    // Heads-up, the host has the button and acts first.
    await page.locator('#btn-fold').click();
    await expect(page.locator('#showdown-panel')).toBeVisible();
    await expect(guest.locator('#showdown-title')).toHaveText('You win', { timeout: 10_000 });
    await page.locator('#btn-next-hand').click();
    await expect(guest.locator('#hand-number')).toHaveText('2', { timeout: 10_000 });
    await expect(guest.locator('#showdown-panel')).toBeHidden();
    await context.close();
});

test('poker: a reload keeps your seat, and leaving gives it up', async ({ page }) => {
    await sit(page);
    const hand = () => page.locator('#your-cards .card').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    const before = await hand();
    await page.reload();
    await expect(page.locator('#your-cards .card')).toHaveCount(2);
    expect(await hand()).toEqual(before);
    page.on('dialog', (dialog) => dialog.accept());
    await page.locator('#leave-table-btn').click();
    await expect(page.locator('#start-screen')).toBeVisible();
    await page.reload();
    await expect(page.locator('#start-screen')).toBeVisible();
});
