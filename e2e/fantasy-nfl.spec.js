// The NFL stats page against a small stubbed API: the suite's database has
// no collected data.
const { test, expect, signUp } = require('./helpers');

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
    await page.goto('/fantasy/?view=players&pos=WR');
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
    await page.goto('/fantasy/?view=players&pos=WR');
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
        await page.goto('/fantasy/?player=nobody');
        await expect(page.getByRole('alert')).toBeVisible();
        await page.getByRole('link', { name: 'Players' }).click();
        await expect(page.locator('table.data tbody tr')).toHaveCount(4);
        await expect(page.getByRole('alert')).toBeHidden();
    });
});

test('with nothing collected the page says so', async ({ page }) => {
    await page.goto('/fantasy/');
    await expect(page.getByText('No NFL stats yet.')).toBeVisible();
});

test.describe('the league under the stats', () => {
    const TEAMS = [{ espn_team_id: 1, name: 'My Side', wins: 9, losses: 6, ties: 0 }, { espn_team_id: 2, name: 'Rivals', wins: 10, losses: 5, ties: 0 }];
    const stubLeague = (page) => page.route('**/api/fantasy/league/**', (route) => {
        const path = new URL(route.request().url()).pathname.split('/league')[1];
        const body = {
            '/overview': { season: 2026, name: 'Test League', seasons: [], freshness: {} },
            '/me': { week: 16, selected_team_id: 1, teams: TEAMS, snapshot: { team: TEAMS[0], opponent: TEAMS[1], is_bye: false } },
            '/roster-power': {
                available: true, slots: ['QB', 'WR'], teams: [{ ...TEAMS[1], rank: 1, expected: 130, players: [] }, {
                    ...TEAMS[0], rank: 2, expected: 120, players: [
                        { player_id: '7', name: 'Bo Late', position: 'WR', pro_team: 'SEA', slot: 'WR', ppg: 14 },
                        { player_id: '8', name: 'Quinn Back', position: 'QB', pro_team: 'SF', slot: 'QB', ppg: 20 },
                        { player_id: '9', name: 'Benny Seat', position: 'WR', pro_team: 'SF', slot: null, ppg: 4 }],
                }],
            },
            '/free-agents': { available: true, week: 16, entries: [{ player_id: '10', name: 'Free Guy', position: 'RB', team: 'LA', projected_points: 9.4 }] },
        }[path];
        return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: {} });
    });

    test('shows a member their lineup, the rankings and free agents, but not on a player page', async ({ page }) => {
        await signUp(page);
        await stub(page);
        await page.route('**/api/fantasy/nfl/players/sleeper**', (route) => route.fulfill({ json: {
            player: { id: 'b', name: 'Bo Late', team: 'SEA', pos: 'WR', group: 'WR', photo: null, bio: {} },
            stats: PLAYERS[1], ranks: {}, ranked: 4, upcoming: [], injury: null, log: [],
        } }));
        await stubLeague(page);
        await page.goto('/fantasy/');
        const league = page.getByRole('region', { name: 'Test League' });
        await expect(league.locator('.card').first().locator('tbody strong')).toHaveText(['Quinn Back', 'Bo Late']);
        await expect(league.locator('.is-mine')).toContainText('My Side');
        await expect(league.getByRole('link', { name: /Free Guy/ })).toBeVisible();
        await league.getByRole('link', { name: /Bo Late/ }).click();
        await expect(page.getByRole('heading', { name: 'Bo Late' })).toBeVisible();
        await expect(league).toBeHidden();
        await page.goBack();
        await expect(league).toBeVisible();
    });

    test('signed out, offers sign in and asks for no league data', async ({ page }) => {
        await stub(page);
        const asked = [];
        page.on('request', (request) => request.url().includes('/api/fantasy/league') && asked.push(request.url()));
        await page.goto('/fantasy/');
        await expect(page.locator('#league').getByRole('link', { name: 'Sign in' })).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(asked).toEqual([]);
    });
});

test.describe('the hub\'s old addresses', () => {
    test.use({ allowErrors: [/status of 403/] });
    for (const old of ['?team=me', '?team=4', '?view=rosters', '#free-agents']) {
        test(`/fantasy/${old} forwards to the league`, async ({ page }) => {
            await page.goto(`/fantasy/${old}`);
            await expect(page).toHaveURL(new RegExp('/fantasy/my-league/'));
            await expect(page.getByRole('heading', { name: 'League Hub' })).toBeVisible();
        });
    }
});

test('the league\'s own tabs show only inside the league', async ({ page }) => {
    await stub(page);
    await page.goto('/fantasy/');
    const nav = page.getByRole('navigation', { name: 'Fantasy sections' });
    await expect(nav.getByRole('link', { name: 'NFL' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Rosters' })).toBeHidden();
    await expect(nav.getByRole('link', { name: 'My team' })).toBeHidden();
    await nav.getByRole('button', { name: 'Tools' }).click();
    await expect(nav.getByRole('link', { name: /Implied Value/ })).toBeVisible();
    await signUp(page);
    await page.route('**/api/fantasy/league/overview**', (route) => route.fulfill({ json: { season: null, seasons: [] } }));
    await page.goto('/fantasy/my-league/?view=rosters');
    await expect(nav.getByRole('link', { name: 'League' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Rosters' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'My team' })).toBeVisible();
});
