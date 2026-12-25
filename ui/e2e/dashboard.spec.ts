import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, SAVED, seconds, status, upload, workerActive, finishRide } from './ride';
import { viewport, WIDTHS } from './views';

// The ride dashboard and "Edit dashboard" (design § 8): the defaults per ride kind, every edit by a button, a save
// made offline and sent later, a save from an older version refused and replaced by the server's, and the dashboard's
// pages on the ride screen.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('dashboard') });

const REPLACED = 'Your settings were changed on another device. Those are shown now.';
const rider = newRider();
const newcomer = newRider();
const unedited = newRider();
// No power meter: its tiles show the dash and its name.
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140 };

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('dashboard') });
	await makeRider(context, rider, true);
	await makeRider(context, newcomer, false);
	await makeRider(context, unedited, true);
	await context.close();
});

test.afterEach(async ({ context }) => context.setOffline(false));

type ServerProfile = {
	updated_at?: string;
	static_layout: { pages: { tiles?: { kind: string; size: string }[] }[] };
	route_layout: { pages: { tiles?: { kind: string; size: string }[] }[] };
};
const serverProfile = async (request: APIRequestContext) => (await (await request.get('/api/profile')).json()) as ServerProfile;
const tilesOf = (layout: ServerProfile['static_layout']) =>
	layout.pages.map((p) => (p.tiles ?? []).map((t) => `${t.kind.replace('TILE_KIND_', '')} ${t.size.replace('TILE_SIZE_', '')}`));

const TILE = /^Tile \d+ of page \d+: /;
/** The tile names of the editor's preview of page n (from 1), in order. */
const editorTiles = (page: Page, n: number) =>
	page.getByRole('button', { name: new RegExp(`^Tile \\d+ of page ${n}: `) }).evaluateAll((tiles) => tiles.map((t) => t.getAttribute('aria-label')!.replace(/^Tile \d+ of page \d+: /, '')));
const tileButton = (page: Page, n: number, t: number) => page.getByRole('button', { name: new RegExp(`^Tile ${t} of page ${n}: `) });
/** Selects tile t of page n and returns the row of buttons that changes it. */
async function tileGroup(page: Page, n: number, t: number) {
	const tile = tileButton(page, n, t);
	if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click();
	await expect(page.getByRole('button', { name: TILE, pressed: true })).toHaveCount(1);
	return page.getByRole('group', { name: /^Change / });
}
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });

async function openEditor(page: Page, kind: 'static' | 'route' = 'static') {
	await page.goto(`/dashboard/edit?kind=${kind}`);
	await expect(page.getByRole('heading', { level: 1, name: 'Edit dashboard' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: 'Page 1', exact: true })).toBeVisible();
}

test('a new rider sees the default dashboard of each ride kind', async ({ page }) => {
	await signIn(page, newcomer);
	await openEditor(page, 'static');
	expect(await editorTiles(page, 1)).toEqual(['Ride time', 'Speed', 'Distance', 'Cadence', 'Heart rate', 'Power']);
	const kinds = page.getByRole('navigation', { name: 'Ride kind' });
	const look = (name: string) =>
		kinds.getByRole('link', { name }).evaluate((el) => {
			const { backgroundColor, borderTopColor } = getComputedStyle(el);
			return { height: el.getBoundingClientRect().height, filled: backgroundColor !== 'rgba(0, 0, 0, 0)', bordered: borderTopColor !== 'rgba(0, 0, 0, 0)' };
		});
	expect(await look('Static rides')).toEqual({ height: 44, filled: true, bordered: true });
	expect(await look('Route rides')).toEqual({ height: 44, filled: false, bordered: false });
	await page.getByRole('link', { name: 'Route rides' }).click();
	await expect(kinds.getByRole('link', { name: 'Route rides' })).toHaveAttribute('aria-current', 'page');
	expect(await look('Route rides')).toEqual({ height: 44, filled: true, bordered: true });
	await expect.poll(() => editorTiles(page, 1)).toEqual(['Speed', 'Distance', 'Ride time', 'Heart rate', 'Approx. ascent', 'Track']);
});

test('text at 200 %: every button of the editor has its words, inside its card and the window', async ({ page }) => {
	await signIn(page, unedited);
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await openEditor(page);
		await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
		await tileGroup(page, 1, 1);
		expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBe(0);
		const cut = await page.getByRole('main').evaluate((main) => {
			const card = main.querySelector('[data-slot="card"]')!.getBoundingClientRect();
			return Array.from(main.querySelectorAll('[data-slot="card"] :is(button, select)'))
				.filter((el) => {
					const { left, right } = el.getBoundingClientRect();
					return left < card.left || right > card.right || (el.matches('button') && el.scrollWidth > el.clientWidth + 1);
				})
				.map((el) => el.textContent!.trim());
		});
		expect.soft(cut, `${width}`).toEqual([]);
	}
});

test('text at 200 %: every label of the editor is inside its tile, and no figure is smaller than 12 px', async ({ page }) => {
	await signIn(page, unedited);
	await page.setViewportSize({ width: 390, height: 844 });
	await openEditor(page);
	for (const kind of ['Maximum speed', 'Heart-rate zone', 'Clock']) {
		await page.getByLabel('Tile to add to page 1').selectOption({ label: kind });
		await button(page, 'Add to page 1').click();
	}
	await expect.poll(async () => (await editorTiles(page, 1)).length).toBe(9);
	await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		const wrong = await page.getByRole('main').evaluate((main) =>
			Array.from(main.querySelectorAll('dl > div')).flatMap((tile) => {
				const box = tile.getBoundingClientRect();
				return Array.from(tile.querySelectorAll('dt, dd > span')).flatMap((el) => {
					const text = document.createRange();
					text.selectNodeContents(el);
					const out = Array.from(text.getClientRects()).some((r) => r.left < box.left || r.right > box.right || r.bottom > box.bottom);
					const px = parseFloat(getComputedStyle(el).fontSize);
					const words = `${el.textContent!.trim()}, ${px.toFixed(1)} px`;
					return out ? [`${words}: out of its tile`] : px < 12 ? [words] : [];
				});
			})
		);
		expect.soft(wrong, `${width}`).toEqual([]);
	}
});

test('every edit is a button: add, resize, move, remove tiles and pages, then one Save', async ({ page }) => {
	await signIn(page, rider);
	await workerActive(page);
	await openEditor(page);
	// Add a clock to page 1, make it large, move it one place earlier.
	await page.getByLabel('Tile to add to page 1').selectOption({ label: 'Clock' });
	await button(page, 'Add to page 1').click();
	await expect(tileButton(page, 1, 7)).toHaveAccessibleName('Tile 7 of page 1: Clock');
	await expect(page.getByRole('group', { name: /^Change / })).toHaveCount(0);
	const clock = await tileGroup(page, 1, 7);
	const small = (await tileButton(page, 1, 7).boundingBox())!;
	await clock.getByRole('group', { name: 'Size of Clock' }).getByText('Large').click();
	expect((await tileButton(page, 1, 7).boundingBox())!.width).toBeGreaterThan(1.9 * small.width);
	await button(clock, 'Earlier').click();
	// The tile stays selected where it went.
	await expect(tileButton(page, 1, 6)).toHaveAttribute('aria-pressed', 'true');
	expect(await editorTiles(page, 1)).toEqual(['Ride time', 'Speed', 'Distance', 'Cadence', 'Heart rate', 'Clock', 'Power']);
	// A second page; Power moves on to it from the end of page 1.
	await button(page, 'Add page').click();
	await expect(page.getByRole('heading', { level: 2, name: 'Page 2', exact: true })).toBeVisible();
	await button(await tileGroup(page, 1, 7), 'Later').click();
	expect(await editorTiles(page, 2)).toEqual(['Power']);
	await expect(tileButton(page, 2, 1)).toBeFocused();
	// Ride time is removed; then page 2 moves before page 1.
	await button(await tileGroup(page, 1, 1), 'Remove').click();
	await expect(tileButton(page, 1, 1)).toBeFocused();
	await button(page, 'Move page 2 earlier').click();
	expect(await editorTiles(page, 1)).toEqual(['Power']);
	expect(await editorTiles(page, 2)).toEqual(['Speed', 'Distance', 'Cadence', 'Heart rate', 'Clock']);
	// A third page added and removed again.
	await button(page, 'Add page').click();
	await button(page, 'Remove page 3').click();
	await expect(page.getByRole('heading', { level: 2, name: 'Page 3', exact: true })).toHaveCount(0);
	// Nothing reaches the server until Save.
	expect(tilesOf((await serverProfile(page.request)).static_layout)).toEqual([
		['RIDE_TIME 1X1', 'SPEED 1X1', 'DISTANCE 1X1', 'CADENCE 1X1', 'HEART_RATE 1X1', 'POWER 1X1']
	]);
	await button(page, 'Save').click();
	// Told in a toast, on the screen wherever the page is scrolled to.
	await expect(page.locator('[data-sonner-toast]').getByText(SAVED)).toBeInViewport();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await expect
		.poll(async () => tilesOf((await serverProfile(page.request)).static_layout))
		.toEqual([['POWER 1X1'], ['SPEED 1X1', 'DISTANCE 1X1', 'CADENCE 1X1', 'HEART_RATE 1X1', 'CLOCK 2X2']]);
	// The route layout is left as it was.
	expect(tilesOf((await serverProfile(page.request)).route_layout)).toEqual([
		['SPEED 1X1', 'DISTANCE 1X1', 'RIDE_TIME 1X1', 'HEART_RATE 1X1', 'ASCENT 1X1', 'TRACK 1X1']
	]);
});

test('a dashboard edited offline is kept on this phone and saved once back online', async ({ page, context }) => {
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await openEditor(page, 'route');
	await context.setOffline(true);
	const res = await page.reload();
	expect(res?.fromServiceWorker()).toBe(true);
	await expect(page.getByRole('heading', { level: 2, name: 'Page 1', exact: true })).toBeVisible();
	await page.getByLabel('Tile to add to page 1').selectOption({ label: '3 s power' });
	await button(page, 'Add to page 1').click();
	await button(page, 'Save').click();
	await expect(page.getByText(SAVED)).toBeVisible();
	await expect(status(page, 'Offline · 1 waiting')).toBeVisible();
	// Reloaded offline, the editor shows the edit kept on this phone.
	await page.reload();
	await expect.poll(() => editorTiles(page, 1)).toContain('3 s power');

	await context.setOffline(false);
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	const saved = await serverProfile(page.request);
	expect(tilesOf(saved.route_layout)[0]).toContain('POWER_3S 1X1');
	// The phone keeps the server's new version: the next save starts from it and is accepted.
	await page.reload();
	await button(await tileGroup(page, 1, 7), 'Remove').click();
	await button(page, 'Save').click();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await expect.poll(async () => tilesOf((await serverProfile(page.request)).route_layout)[0]).not.toContain('POWER_3S 1X1');
	await expect(page.getByText(REPLACED)).toHaveCount(0);
});

test('the preview draws the page as the ride screen does, with example figures', async ({ page }) => {
	await signIn(page, newcomer);
	await page.setViewportSize({ width: 390, height: 844 });
	await openEditor(page, 'route');
	const card = page.locator('[data-slot="card"]').first();
	await expect(card.getByText('6 tiles, with example figures')).toBeVisible();
	await expect(card.getByRole('definition').first()).toContainText('28.1');
	await expect(card.getByRole('img', { name: 'Track so far, north up' })).toBeVisible();
	await expect(card.getByText('Select a tile to size, move or remove it.')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test('every figure fits its tile on one line, in the preview and on the ride, on a phone of 320, 360 and 390 px', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await signIn(page, unedited);
	const wrapped = () =>
		page.locator('dd > span.tabular-nums').evaluateAll((all) => all.filter((f) => f.scrollWidth > f.clientWidth).map((f) => f.textContent));
	const onOneLine = async (figure: string) => {
		await expect(page.getByText(figure, { exact: true })).toBeVisible();
		for (const width of [320, 360, 390]) {
			await page.setViewportSize({ width, height: 844 });
			expect(await wrapped(), `at ${width} px`).toEqual([]);
		}
	};
	await openEditor(page);
	await onOneLine('28.1');
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await onOneLine('28.8');
	await finishRide(page);
});

test('a save that fails says so directly above Save, and the shell alone says why', async ({ page, context }) => {
	await context.addInitScript(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
			if ((window as { __full?: boolean }).__full) throw new DOMException('no room', 'QuotaExceededError');
			return put.apply(this, args);
		};
	});
	await signIn(page, unedited);
	await page.setViewportSize({ width: 390, height: 844 });
	await openEditor(page);
	await page.evaluate(() => void ((window as { __full?: boolean }).__full = true));
	const save = button(page, 'Save');
	await save.click();
	const alert = page.getByRole('alert').filter({ has: page.getByText('Couldn’t save.', { exact: true }) });
	const why = page.getByText('This phone has no room left for this app. Free some space, then reload.', { exact: true });
	await expect(alert).toBeInViewport();
	await expect(why).toHaveCount(1);
	const [above, below] = [(await alert.boundingBox())!, (await save.boundingBox())!];
	expect(below.y - (above.y + above.height)).toBeLessThanOrEqual(18);
	expect(below.y).toBeGreaterThan(above.y);
	await expect(page.getByText(SAVED)).toHaveCount(0);

	// The ride screen too, when a ride can't start.
	await page.goto('/ride');
	await expect(button(page, 'Start')).toBeEnabled();
	await page.evaluate(() => void ((window as { __full?: boolean }).__full = true));
	await button(page, 'Start').click();
	await expect(alert).toBeVisible();
	await expect(why).toHaveCount(1);
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toHaveCount(0);
});

test("a save from an older version is refused, and the phone shows the other device's settings", async ({ browser }) => {
	const one = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('dashboard') });
	const two = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('dashboard') });
	try {
		const first = await one.newPage();
		const second = await two.newPage();
		for (const p of [first, second]) {
			await signIn(p, rider);
			await openEditor(p);
		}
		const before = await editorTiles(second, 1);
		// The first device saves; the second still holds the version both started from.
		await first.getByLabel('Tile to add to page 1').selectOption({ label: 'Moving time' });
		await button(first, 'Add to page 1').click();
		await button(first, 'Save').click();
		await expect(status(first, 'Synced')).toBeVisible({ timeout: 15_000 });
		await expect.poll(async () => tilesOf((await serverProfile(first.request)).static_layout)[0]).toContain('MOVING_TIME 1X1');

		await button(await tileGroup(second, 1, 1), 'Remove').click();
		expect(await editorTiles(second, 1)).toEqual(before.slice(1));
		await button(second, 'Save').click();
		await expect(second.getByText(REPLACED)).toBeVisible({ timeout: 15_000 });
		await expect.poll(() => editorTiles(second, 1)).toEqual([...before, 'Moving time']);
		await expect(status(second, 'Synced')).toBeVisible();
		// The server holds the first device's save; the second's was dropped.
		expect(tilesOf((await serverProfile(second.request)).static_layout)[0]).toHaveLength(before.length + 1);
		expect(tilesOf((await serverProfile(second.request)).static_layout)[0].at(-1)).toBe('MOVING_TIME 1X1');
	} finally {
		await one.close();
		await two.close();
	}
});

test('the ride screen shows the dashboard: missing sources named, pages by button and by swipe, mute on every page', async ({
	page,
	context
}) => {
	await fakeSensors(context, FAKES);
	await signIn(page, rider);
	const profile = await serverProfile(page.request);
	await upload(page.request, [
		{
			method: 'SaveProfile',
			body: {
				profile: {
					...profile,
					updated_at: undefined,
					static_layout: {
						pages: [
							{ tiles: ['SPEED', 'HEART_RATE', 'POWER', 'POWER_3S'].map((k) => ({ kind: `TILE_KIND_${k}`, size: 'TILE_SIZE_1X1' })) },
							{ tiles: [{ kind: 'TILE_KIND_SENSORS', size: 'TILE_SIZE_2X1' }, { kind: 'TILE_KIND_TRACK', size: 'TILE_SIZE_1X1' }] }
						]
					}
				},
				base_updated_at: profile.updated_at
			}
		}
	]);
	await page.clock.install();
	await page.goto('/ride');
	await expect(page.getByText('Fake speed and cadence: Connected')).toBeVisible();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await seconds(page, 5);
	const dashboard = page.getByRole('region', { name: 'Dashboard' });
	const tile = (name: string) => dashboard.getByRole('term').filter({ hasText: new RegExp(`^${name}(, [\\w/]+)?$`) }).locator('xpath=following-sibling::dd[1]');
	await expect(tile('Speed')).toHaveText('28.8');
	await expect(tile('Heart rate')).toHaveText('140');
	await expect(tile('Power')).toHaveText(/^—\s*Power meter$/);
	await expect(tile('3 s power')).toHaveText(/^—\s*Power meter$/);
	const mute = page.getByRole('button', { name: 'Mute cues' });
	await expect(mute).toBeVisible();
	await expect(dashboard.getByText('1 of 2')).toBeVisible();
	await expect(button(dashboard, 'Previous page')).toBeDisabled();

	await button(dashboard, 'Next page').click();
	await expect(dashboard.getByText('2 of 2')).toBeVisible();
	await expect(tile('Sensors')).toContainText('Fake heart rate: Connected');
	// A static ride has no fixes: the track tile names GPS.
	await expect(tile('Track')).toHaveText(/^—\s*GPS$/);
	await expect(mute).toBeVisible();

	// A swipe to the right goes back a page.
	const box = (await dashboard.getByRole('definition').first().boundingBox())!;
	await page.mouse.move(box.x + 10, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 5 });
	await page.mouse.up();
	await expect(dashboard.getByText('1 of 2')).toBeVisible();
	await expect(mute).toBeVisible();
	await finishRide(page);
});

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });
		test.beforeEach(async ({ context }) => {
			await context.addCookies([{ name: 'tenantkit_theme', value: theme, url: origin }]);
		});

		test('Edit dashboard passes axe at 390, 980 and 1280 px', async ({ page }) => {
			await signIn(page, rider);
			for (const width of WIDTHS) {
				await page.setViewportSize(viewport(width));
				await openEditor(page);
				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				const { violations } = await new AxeBuilder({ page }).analyze();
				expect.soft(violations, `Edit dashboard at ${width} px`).toEqual([]);
			}
		});
	});
}

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('/dashboard/edit says it needs JavaScript, and nothing else', async ({ page }) => {
		await signIn(page, rider);
		await page.goto('/dashboard/edit?kind=static');
		const notice = page.locator('noscript > p');
		await expect(notice).toBeVisible();
		await expect(notice).toHaveText('This screen needs JavaScript');
		await expect(page.getByRole('heading')).toHaveCount(0);
	});
});
