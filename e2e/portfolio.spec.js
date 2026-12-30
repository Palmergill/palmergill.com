const { test, expect, signUp } = require('./helpers');

test.describe('signed out', () => {
    // /api/stocks/portfolio answers anonymous callers with a JSON 403, which
    // the page turns into its sign-in panel.
    test.use({ allowErrors: [/status of 403/] });

    test('anonymous visitors see a sign-in panel and no portfolio', async ({ page }) => {
        await page.goto('/portfolio/');
        await expect(page.getByRole('heading', { name: 'Sign in to see your portfolio' })).toBeVisible();
        await expect(page.locator('#dashboard')).toBeHidden();
    });
});

test('a member uploads holdings, sees the breakdown, and nobody else does', async ({ page, browser }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    await page.getByPlaceholder(/Symbol,Quantity/).fill('Symbol,Quantity,Cost Basis\nAAPL,10,1500\nMSFT,4,1320\nSPAXX**,500,500');
    await page.getByRole('button', { name: 'Upload', exact: true }).click();

    await expect(page.getByText('Imported 2 holdings. Skipped 1 row: cash or money market.')).toBeVisible();
    await expect(page.locator('#topHoldingsTable tbody td:first-child')).toHaveText(['Apple', 'Microsoft']);
    await page.getByRole('link', { name: 'Holdings', exact: true }).click();
    await expect(page.locator('#holdingsTable').getByRole('link', { name: 'AAPL' })).toBeVisible();
    // The suite has no market data provider, so assert on what was uploaded.
    await expect(page.locator('#holdingsTable')).toContainText('$1,500');
    await expect(page.locator('#holdingsTable')).toContainText('$330.00/sh');

    // Tapping a row opens that holding, and its back link returns to the list.
    await page.locator('#holdingsTable tr[data-ticker="MSFT"] td').nth(2).click();
    await expect(page).toHaveURL(/#holding\/MSFT$/);
    await expect(page.locator('#holdingName')).toContainText('MSFT');
    await expect(page.locator('#holdingTiles')).toContainText('$330.00');
    await page.getByRole('link', { name: '← Holdings' }).click();
    await expect(page.locator('#holdingsTable')).toBeVisible();

    // A second account sees its own empty portfolio, not this one.
    const other = await browser.newPage();
    await signUp(other);
    await other.goto('/portfolio/');
    await expect(other.getByRole('heading', { name: 'Add your portfolio' })).toBeVisible();
    await expect(other.locator('#dashboard')).toBeHidden();
    await other.close();
});

test('a multi-broker trade history uploads through the file picker and fills every tab', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    const csv = [
        'date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes',
        '2017-02-06,Uploaded CSV,Robinhood,buy,NVDA,10,25.00,250.00,0,,10 shares of NVDA purchased',
        '2018-05-01,Uploaded CSV,Robinhood,sell,NVDA,4,60.00,240.00,0,135.00,4 shares of NVDA sold',
        '2020-01-02,M1 Finance,M1 Finance My Portfolio,buy,VOO,0.12345,300.00,37.04,0,,0.12345 shares of VOO purchased',
        '2021-03-01,BTC transactions CSV,Crypto Account,buy,BTC,0.01,50000.00,500.00,1.50,,Bought BTC',
        '2025-12-10,Robinhood,Robinhood Roth IRA,buy,Twenty One Capital,40,11.50,460.00,0,,Twenty One Capital Class A purchased',
    ].join('\n');
    await page.setInputFiles('#fileInput', { name: 'trades.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 5 trades.')).toBeVisible();

    await page.getByRole('link', { name: 'Holdings', exact: true }).click();
    await expect(page.locator('#holdingsTable')).toContainText('Twenty One Capital');
    await expect(page.locator('#holdingsTable')).toContainText('Bitcoin');

    await page.getByRole('link', { name: 'Activity', exact: true }).click();
    await expect(page.locator('#transactionsTable tbody tr')).toHaveCount(5);
    await page.locator('#filterSide').selectOption('sell');
    await expect(page.locator('#transactionsTable tbody tr')).toHaveCount(1);

    await page.getByRole('link', { name: 'Accounts', exact: true }).click();
    await expect(page.locator('#accountsTable')).toContainText('Crypto Account');

    await page.getByRole('link', { name: 'Analysis', exact: true }).click();
    await expect(page.locator('#realizedSub')).toContainText('File: +$135');

    // The NVDA left after the sell is one long-term lot.
    await page.getByRole('link', { name: 'Taxes', exact: true }).click();
    await expect(page.locator('#lotsTable tr[data-ticker="NVDA"]')).toContainText('Long');

    await page.goto('/portfolio/#watchlist');
    await page.locator('#watchTicker').fill('tsla');
    await page.locator('#watchAbove').fill('500');
    await page.getByRole('button', { name: 'Watch', exact: true }).click();
    await expect(page.locator('#watchTable')).toContainText('TSLA');
    await expect(page.locator('#watchTable')).toContainText('Above $500.00');
    await page.getByRole('button', { name: 'Stop watching TSLA' }).click();
    await expect(page.locator('#watchSub')).toHaveText('No tickers yet.');
});

test('the holdings page switches to closed positions, sorts, groups, and remembers its layout', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    await page.getByPlaceholder(/Symbol,Quantity/).fill([
        'date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes',
        '2024-02-06,Uploaded CSV,Robinhood,buy,AAPL,10,150.00,1500.00,0,,',
        '2024-03-06,Uploaded CSV,Robinhood,buy,XOM,30,100.00,3000.00,0,,',
        '2024-04-06,Uploaded CSV,Robinhood,buy,MSFT,4,330.00,1320.00,0,,',
        '2024-05-06,Uploaded CSV,Robinhood,buy,KO,10,60.00,600.00,0,,',
        '2024-06-06,Uploaded CSV,Robinhood,sell,KO,10,50.00,500.00,0,,',
    ].join('\n'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 5 trades.')).toBeVisible();
    await page.getByRole('link', { name: 'Holdings', exact: true }).click();

    const rows = page.locator('#holdingsTable tbody tr[data-ticker]');
    const tickers = () => rows.evaluateAll((all) => all.map((row) => row.dataset.ticker));
    await expect(rows).toHaveCount(3);
    await expect(page.locator('#holdingsSummary')).toContainText('1 closed');

    // The menu and the headers drive one sort.
    await page.locator('#holdingsSort').selectOption('name:1');
    expect(await tickers()).toEqual(['AAPL', 'XOM', 'MSFT']);
    // Everyday names, with only the shares under them.
    await expect(rows.locator('td:first-child .pf-ticker')).toHaveText(['Apple', 'Exxon', 'Microsoft']);
    await expect(rows.locator('td:first-child .pf-sub')).toHaveText(['10 shares', '30 shares', '4 shares']);
    await page.locator('#holdingsTable').getByRole('button', { name: 'Cost' }).click();
    expect(await tickers()).toEqual(['XOM', 'AAPL', 'MSFT']);
    await expect(page.locator('#holdingsSort')).toHaveValue('costBasis:-1');

    // The closed position's loss reads as one, in the loss colour.
    await page.getByRole('button', { name: 'Closed 1' }).click();
    await expect(page.locator('#openView')).toBeHidden();
    await expect(page.locator('#closedTable tr[data-ticker="KO"] td').first()).toHaveText('Coca-Cola');
    const realized = page.locator('#closedTable tr[data-ticker="KO"] td').nth(1);
    await expect(realized).toHaveText('−$100');
    const colours = await realized.evaluate((cell) => {
        const probe = document.createElement('i');
        probe.className = 'is-loss';
        document.body.append(probe);
        return [getComputedStyle(cell).color, getComputedStyle(probe).color];
    });
    expect(colours[0]).toBe(colours[1]);
    await page.getByRole('button', { name: 'Open 3' }).click();

    await page.locator('#holdingsGroup').selectOption('sector');
    await expect(page.locator('#holdingsTable .pf-group').first()).toBeVisible();
    await expect(rows).toHaveCount(3);

    await page.reload();
    await expect(page.locator('#holdingsTable .pf-group').first()).toBeVisible();
    await expect(page.locator('#holdingsSort')).toHaveValue('costBasis:-1');

    // A phone shows one change at a time.
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('#holdingsTable th.pf-col-day')).toBeVisible();
    await expect(page.locator('#holdingsTable th.pf-col-gain')).toBeHidden();
    await page.locator('#changeModes').getByRole('button', { name: 'Total' }).click();
    await expect(page.locator('#holdingsTable th.pf-col-day')).toBeHidden();
    await expect(page.locator('#holdingsTable th.pf-col-gain')).toBeVisible();
});

test('the account menu opens from the initial in the top menu', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await expect(page.locator('#navUser')).toBeHidden();
    await expect(page.locator('#navInitial')).not.toBeEmpty();
    await page.locator('#navMore').click();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.locator('#main').click({ position: { x: 5, y: 5 } });
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
});

test('one tap on a phone goes back to the home page', async ({ page }) => {
    await signUp(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/portfolio/');
    await expect(page.locator('#navMore')).toBeHidden();
    await page.locator('#appNav').getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
});

test('holdings group by retirement account, and an account can be switched', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    await page.getByPlaceholder(/Symbol,Quantity/).fill([
        'date,source,account,type,security,quantity,price',
        '2024-02-06,RH,Roth IRA,buy,AAPL,10,150',
        '2024-03-06,RH,Brokerage,buy,AAPL,4,100',
        '2024-03-06,RH,Brokerage,buy,XOM,30,100',
    ].join('\n'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 3 trades.')).toBeVisible();
    await page.getByRole('link', { name: 'Holdings', exact: true }).click();

    await page.locator('#holdingsGroup').selectOption('account');
    const groups = page.locator('#holdingsTable .pf-group');
    await expect(groups).toHaveCount(2);
    await expect(groups.filter({ hasText: /Retirement \d/ })).toContainText('$1,500');
    await expect(groups.filter({ hasText: /Non-retirement \d/ })).toContainText('$3,400');
    await expect(page.locator('#holdingsTable tr[data-ticker="AAPL"]')).toHaveCount(2);

    await page.getByRole('link', { name: 'Choose which accounts are for retirement' }).click();
    await page.getByRole('group', { name: 'Brokerage' }).getByRole('button', { name: 'Retirement', exact: true }).click();
    await page.getByRole('link', { name: 'Holdings', exact: true }).click();
    await expect(groups).toHaveCount(1);
    await expect(page.locator('#holdingsTable tr[data-ticker="AAPL"]')).toHaveCount(1);
});

const TRADES = [
    'date,source,account,type,security,quantity,price,amount_usd,fees_usd,realized_gain_loss,notes',
    '2023-02-06,Uploaded CSV,Robinhood,buy,AAPL,10,150.00,1500.00,0,,',
    '2023-05-06,Uploaded CSV,Robinhood,sell,AAPL,4,200.00,800.00,0,,',
    '2024-05-06,Uploaded CSV,Robinhood,buy,KO,10,60.00,600.00,0,,',
    '2024-06-06,Uploaded CSV,Robinhood,sell,KO,10,50.00,500.00,0,,',
    '2025-12-10,Uploaded CSV,Robinhood Roth IRA,buy,Twenty One Capital,40,11.50,460.00,0,,',
].join('\n');
async function uploadTrades(page) {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    await page.getByPlaceholder(/Symbol,Quantity/).fill(TRADES);
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 5 trades.')).toBeVisible();
}

test('deleting a trade asks first, and can be undone', async ({ page }) => {
    await uploadTrades(page);
    await page.getByRole('link', { name: 'Activity', exact: true }).click();
    const rows = page.locator('#transactionsTable tbody tr');
    await expect(rows).toHaveCount(5);
    const remove = page.getByRole('button', { name: 'Remove sell of Coca-Cola on 2024-06-06' });

    // Saying no, by button or by Escape, deletes nothing.
    await remove.click();
    const dialog = page.getByRole('dialog', { name: 'Delete this trade?' });
    await expect(dialog).toContainText('Sell of Coca-Cola on Jun 6, 2024');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await remove.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(rows).toHaveCount(5);

    await remove.click();
    await dialog.getByRole('button', { name: 'Delete trade' }).click();
    await expect(rows).toHaveCount(4);
    await expect(remove).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('The trade is back.')).toBeVisible();
    await expect(rows).toHaveCount(5);
    await expect(remove).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
});

test('a phone shows every trade and lot without scrolling sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await uploadTrades(page);
    const inside = async (locator) => {
        const box = await locator.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
    };
    await page.goto('/portfolio/#activity');
    const trade = page.locator('#transactionsTable tbody tr', { hasText: 'Twenty One Capital' });
    await inside(trade.getByText('$460.00'));
    await inside(trade.getByRole('button'));
    await expect(trade).toContainText('Dec 10, 2025');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.goto('/portfolio/#taxes');
    await inside(page.locator('#lotsTable tbody tr', { hasText: 'Twenty One Capital' }).locator('.pf-term'));
});

test('a year of losses hangs below the zero line', async ({ page }) => {
    await uploadTrades(page);
    await page.goto('/portfolio/#gains');
    await expect(page.locator('.pf-year[data-year="2024"]')).toContainText('−$100');
    // both in one go: the page above may still be settling
    const [gain, loss] = await page.evaluate(() => [2023, 2024].map((year) => document.querySelector(`.pf-year[data-year="${year}"] .pf-year__bar`).getBoundingClientRect().toJSON()));
    expect(gain.height).toBeGreaterThan(loss.height);
    expect(Math.abs(gain.y + gain.height - loss.y)).toBeLessThan(2);
});

test('Research and the watchlist are tabs of one section', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/research/');
    await page.getByRole('link', { name: 'Watchlist', exact: true }).click();
    await expect(page).toHaveURL(/\/portfolio\/#watchlist$/);
    // It works before anything is uploaded.
    await expect(page.getByRole('button', { name: 'Watch', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add your portfolio' })).toBeHidden();
    await page.getByRole('link', { name: 'Holdings', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Add your portfolio' })).toBeVisible();
});

test('taxes list capital gains by year', async ({ page }) => {
    await uploadTrades(page);
    await page.goto('/portfolio/#taxes');
    await expect(page.locator('#gainYearsTable thead')).toHaveText(/Year\s*Short-term\s*Long-term\s*Total\s*Sales/);
    await expect(page.locator('#gainYearsTable tbody tr', { hasText: '2024' })).toContainText('−$100');
    // Few enough lots to show them all.
    await expect(page.locator('.pf-card', { has: page.locator('#lotsTable') }).locator('.pf-more')).toBeHidden();
});

test('a long list of tax lots opens and folds', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    await page.getByPlaceholder(/Symbol,Quantity/).fill([
        'date,type,security,quantity,price',
        ...Array.from({ length: 14 }, (_, i) => `2024-01-${String(i + 1).padStart(2, '0')},buy,AAPL,${i + 1},150`),
        '2025-03-03,sell,AAPL,1,180',
    ].join('\n'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 15 trades.')).toBeVisible();
    await page.goto('/portfolio/#taxes');
    const rows = page.locator('#lotsTable tbody tr');
    const toggle = page.locator('.pf-card', { has: page.locator('#lotsTable') }).locator('.pf-more');
    await expect(rows).toHaveCount(5);
    await expect(toggle).toHaveText('Show 8 more');
    await toggle.click();
    await expect(rows).toHaveCount(13);
    await expect(toggle).toHaveText('Show fewer');
    await toggle.click();
    await expect(rows).toHaveCount(5);
    await expect(toggle).toBeInViewport();
});

test('a folded contribution list keeps the biggest moves, losses included', async ({ page }) => {
    const gains = { AAPL: 900, MSFT: 700, NVDA: 50, KO: 40, XOM: 30, VZ: 20, PEP: -10, INTC: -600, PFE: -800 };
    const rows = Object.entries(gains).map(([ticker, gain]) => ({ ticker, asset: 'stock', name: null, gain }));
    await page.route('**/api/stocks/portfolio/history*', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const none = { capital: 1000, rows: [] };
        await route.fulfill({ response, json: { ...body, attribution: { ALL: { capital: 10000, rows }, '1M': none, '3M': none, YTD: none, '1Y': none } } });
    });
    await uploadTrades(page);
    await page.goto('/portfolio/#gains');
    const card = page.locator('#contribCard');
    const values = card.locator('.pf-contrib__value');
    const more = card.locator('.pf-more');
    await expect(values).toHaveText(['+$900', '+$700', '+$50', '−$600', '−$800']);
    await expect(more).toHaveText('Show 4 more');
    await more.click();
    await expect(values).toHaveCount(9);
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await more.click();
    await expect(values).toHaveCount(5);
    // A period with nothing in it has nothing to unfold.
    await card.getByRole('button', { name: '1M' }).click();
    await expect(card).toContainText('No change');
    await expect(more).toBeHidden();
});

test('Research folds a long row of holdings', async ({ page }) => {
    await signUp(page);
    await page.goto('/portfolio/');
    await page.getByText('Or paste CSV text').click();
    const tickers = ['AAPL', 'MSFT', 'KO', 'XOM', 'NVDA', 'PEP', 'VZ', 'PFE', 'INTC'];
    await page.getByPlaceholder(/Symbol,Quantity/).fill(['Symbol,Quantity,Cost Basis', ...tickers.map((t) => `${t},10,1000`)].join('\n'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByText('Imported 9 holdings.')).toBeVisible();
    await page.goto('/portfolio/research/');
    const tiles = page.locator('#researchHoldings .rt');
    const more = page.locator('#researchHoldings .pf-more');
    await expect(tiles).toHaveCount(6);
    await more.click();
    await expect(tiles).toHaveCount(9);
    await expect(more).toHaveText('Show fewer');
});
