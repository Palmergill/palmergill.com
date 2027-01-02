// Chess Lab: every line in the opening files is legal chess, and the deck and lessons can be swiped, stepped and linked to.
const { test, expect } = require('./helpers');
const { Chess } = require('../chess-lab/chess.js');
const { Lessons } = require('../chess-lab/lessons.js');
const Openings = [...require('../chess-lab/openings-white.js').Openings, ...require('../chess-lab/openings-black.js').Openings];

const shownMove = (page) => page.locator('#nowMove');

test('the rules engine counts the known number of positions', () => {
    const count = (pos, depth) => (depth ? Chess.moves(pos).reduce((sum, move) => sum + count(Chess.play(pos, move), depth - 1), 0) : 1);
    expect(count(Chess.start(), 3)).toBe(8902);
    // A position full of castling, pins, promotions and en passant
    const kiwipete = { board: [...'r...k..rp.ppqpb.bn..pnp....PN....p..P.....N..Q.pPPPBBPPPR...K..R'].map((c) => (c === '.' ? null : c)), turn: 'w', castle: 'KQkq', ep: -1 };
    expect(count(kiwipete, 1)).toBe(48);
    expect(count(kiwipete, 2)).toBe(2039);
});

test('every move of every line is legal, explained and marked for check or mate', () => {
    expect(Openings).toHaveLength(12);
    for (const opening of Openings) {
        const picture = Lessons.replay(opening.moves).at(-1);
        expect(picture.pos.board.filter(Boolean).length).toBeGreaterThan(28);
        for (const role of ['play', 'against']) {
            expect(opening[role].errors).toHaveLength(2);
            for (const line of [opening[role], ...opening[role].errors]) {
                const { frames } = Lessons.open(line);
                expect(frames[0].text, `${opening.id} ${role}`).toBeTruthy();
                for (const frame of frames.slice(1)) {
                    const where = `${opening.id} ${role} ${line.name || 'main'} ${frame.san}`;
                    expect(frame.text, where).toBeTruthy();
                    for (const mark of frame.marks) expect(mark, where).toMatch(/^([a-h][1-8]){1,2}$/);
                    expect((frame.san.match(/[+#]/) || [''])[0], where).toBe(Chess.moves(frame.pos).length ? (frame.check ? '+' : '') : '#');
                    expect(frame.pieces.map((p) => p.kind + p.at).sort(), where).toEqual(frame.pos.board.flatMap((kind, at) => (kind ? [kind + at] : [])).sort());
                }
            }
        }
        // both main lines pass through the opening itself
        for (const role of ['play', 'against']) expect(Lessons.open(opening[role]).frames.some((f) => Chess.fen(f.pos) === Chess.fen(picture.pos)), `${opening.id} ${role}`).toBe(true);
    }
});

test('the deck turns by swipe, button, key and name', async ({ page }) => {
    await page.goto('/chess-lab/');
    const count = page.locator('#deckCount');
    await expect(count).toHaveText('1 / 12');
    await expect(page.getByRole('button', { name: 'Previous opening' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next opening' }).click();
    await expect(count).toHaveText('2 / 12');
    await expect(page).toHaveURL(/#ruy-lopez$/);
    await page.waitForTimeout(600);
    await page.keyboard.press('ArrowRight');
    await expect(count).toHaveText('3 / 12');
    await page.locator('#slides').evaluate((el) => el.scrollTo({ left: el.clientWidth * 6, behavior: 'instant' })); // where a swipe lands
    await expect(count).toHaveText('7 / 12');
    await expect(page.getByRole('heading', { name: 'Sicilian Defence' })).toBeInViewport();
    await page.getByRole('navigation', { name: 'Openings' }).getByRole('link', { name: 'Slav Defence' }).click();
    await expect(count).toHaveText('12 / 12');
    await expect(page.getByRole('heading', { name: 'Slav Defence' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Next opening' })).toBeDisabled();
});

test('an opening opens as a lesson, from either side, and back again', async ({ page }) => {
    await page.goto('/chess-lab/#french');
    const slide = page.getByRole('article', { name: 'French Defence' });
    await expect(slide.getByText('1.e4 e6')).toBeVisible();
    await slide.getByRole('link', { name: 'Learn the French Defence' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'French Defence' })).toBeVisible();
    await expect(shownMove(page)).toHaveText('The idea');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(shownMove(page)).toHaveText('1. e4');
    await page.keyboard.press('ArrowRight');
    await expect(shownMove(page)).toHaveText('1…e6');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(shownMove(page)).toHaveText('1. e4');

    const corner = () => page.locator('#board .board text').first().textContent();
    expect(await corner()).toBe('h'); // Black at the bottom
    await page.getByRole('link', { name: 'Play against it as White' }).click();
    await expect(shownMove(page)).toHaveText('The idea');
    expect(await corner()).toBe('a');
    await page.getByRole('link', { name: 'Openings' }).click();
    await expect(page.locator('#deckCount')).toHaveText('8 / 12');
    await expect(page.getByRole('heading', { name: 'French Defence' })).toBeInViewport();
    await page.goBack();
    await expect(page.getByRole('link', { name: 'Play against it as White' })).toHaveAttribute('aria-current', 'page');
});

test('a common error plays out to mate', async ({ page }) => {
    await page.goto('/chess-lab/#italian/play');
    await page.getByRole('link', { name: 'Trusting the pin on f3' }).click();
    await expect(page).toHaveURL(/#italian\/play\/2$/);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(shownMove(page)).toHaveText('5…Bh5?');
    await expect(page.locator('.grade.bad')).toBeVisible();
    await page.getByRole('button', { name: 'Nd5#' }).click();
    await expect(shownMove(page)).toHaveText('8. Nd5#');
    await expect(page.locator('.checked')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await expect(page.locator('#board .board')).toHaveAttribute('aria-label', /White: king e1.*Black: king e7, queen d8/);
});

test('fits phones and laptops', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 740], [768, 1024], [1024, 700], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        for (const hash of ['', '#queens-gambit', '#kings-indian/against', '#french/against/2']) {
            await page.goto(`/chess-lab/${hash}`);
            await page.evaluate(() => document.fonts.ready);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} ${hash}`).toBeLessThanOrEqual(0);
            if (hash.includes('/')) await expect(page.getByRole('button', { name: 'Next' }), `${width} ${hash}`).toBeInViewport({ ratio: 1 });
        }
    }
});
