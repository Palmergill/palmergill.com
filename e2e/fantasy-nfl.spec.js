// The NFL stats page against a small stubbed API: the suite's database has
// no collected data.
const { test, expect } = require('./helpers');

const CLUBS = Object.fromEntries(['SEA', 'SF', 'LA', 'ARI'].map((abbr) => [abbr, {
    team: abbr, name: `Team ${abbr}`, nick: `Nick ${abbr}`, color: '#111', color2: '#222', logo: null,
}]));
const receiver = (id, name, fpg, ts) => ({
    id, name, team: 'SEA', pos: 'WR', group: 'WR', g: 10, regular: true, fpg, xfpg: 12, fpoe: fpg - 12, fpts: fpg * 10, ts, snap: 80,
});
const PLAYERS = [receiver('a', 'Ann Early', 20, 15), receiver('b', 'Bo Late', 10, 30), receiver('c', 'Cy Mid', 15, 20),
    receiver('d', 'Di Next', 12, 18), { ...receiver('e', 'Ed Bench', 3, 2), regular: false }];

async function stub(page) {
    await page.route('**/api/fantasy/nfl/**', (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname.split('/nfl')[1];
        const body = {
            '/overview': { season: 2026, updated_at: '2026-12-29T10:00:00Z', teams: CLUBS, seasons: [{ season: 2026, week: 16 }, { season: 2025, week: 18 }] },
            '/teams': { teams: [] },
            '/players': { players: PLAYERS },
            '/players/search': { players: [{ id: 'b', name: 'Bo Late', team: 'SEA', pos: 'WR' }] },
            '/players/b': {
                player: { id: 'b', name: 'Bo Late', team: 'SEA', pos: 'WR', group: 'WR', photo: null, bio: {} },
                stats: PLAYERS[1], ranks: { fpg: 4, ts: 1 }, ranked: 4, upcoming: [], injury: null,
                log: [{ w: 1, type: 'REG', id: '2026_01_SF_SEA', team: 'SEA', opp: 'SF', fpts: 10, xfpts: 12, tgt: 8 }],
            },
        }[path];
        return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: 'Not found' } });
    });
}

test('sorting and filtering the leaderboard stays in the address', async ({ page }) => {
    await stub(page);
    await page.goto('/fantasy/nfl/?view=players&pos=WR');
    const names = page.locator('table.data tbody .player-link strong');
    await expect(names).toHaveText(['Ann Early', 'Cy Mid', 'Di Next', 'Bo Late']);

    await page.getByRole('button', { name: 'Usage' }).click();
    await page.getByRole('button', { name: 'Target share' }).click();
    await expect(names.first()).toHaveText('Bo Late');
    await page.getByRole('button', { name: 'Target share' }).click();
    await expect(names.first()).toHaveText('Ann Early');

    await page.getByRole('button', { name: 'Everyone' }).click();
    await expect(names).toHaveCount(5);
    await page.reload();
    await expect(names.first()).toHaveText('Ed Bench');
});

test('search opens a player and Back returns to the list', async ({ page }) => {
    await stub(page);
    await page.goto('/fantasy/nfl/?view=players&pos=WR');
    await expect(page.locator('table.data tbody tr')).toHaveCount(4);
    await page.getByRole('combobox', { name: 'Search players and teams' }).fill('late');
    await expect(page.getByRole('option', { name: /Bo Late/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Bo Late' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Game log' })).toBeVisible();
    await page.goBack();
    await expect(page.locator('table.data tbody tr')).toHaveCount(4);
});

test.describe('a player with no stats', () => {
    test.use({ allowErrors: [/status of 404/] });
    test('says so and leaves the tabs working', async ({ page }) => {
        await stub(page);
        await page.goto('/fantasy/nfl/?player=nobody');
        await expect(page.getByRole('alert')).toBeVisible();
        await page.getByRole('link', { name: 'Players' }).click();
        await expect(page.locator('table.data tbody tr')).toHaveCount(4);
        await expect(page.getByRole('alert')).toBeHidden();
    });
});

test('with nothing collected the page says so', async ({ page }) => {
    await page.goto('/fantasy/nfl/');
    await expect(page.getByText('No NFL stats yet.')).toBeVisible();
});
