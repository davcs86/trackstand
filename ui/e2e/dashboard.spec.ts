import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, SAVED, seconds, status, upload, workerActive } from './ride';
import { viewport, WIDTHS } from './views';

// The ride dashboard and "Edit dashboard" (design § 8): the defaults per ride kind, every edit by a button, a save
// made offline and sent later, a save from an older version refused and replaced by the server's, and the dashboard's
// pages on the ride screen.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('dashboard') });

const REPLACED = 'Your settings were changed on another device. Those are shown now.';
const rider = newRider();
const newcomer = newRider();
// No power meter: its tiles show the dash and its name.
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140 };

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('dashboard') });
	await makeRider(context, rider, true);
	await makeRider(context, newcomer, false);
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

/** The tile names the editor lists on page n (from 1), in order. */
const editorTiles = (page: Page, n: number) =>
	page.getByRole('heading', { level: 2, name: `Page ${n}`, exact: true }).locator('xpath=ancestor::*[@data-slot="card"][1]').getByRole('group', { name: /^Tile \d+ of page \d+: / }).evaluateAll((groups) => groups.map((g) => g.getAttribute('aria-label')!.replace(/^Tile \d+ of page \d+: /, '')));
const tileGroup = (page: Page, n: number, t: number) => page.getByRole('group', { name: new RegExp(`^Tile ${t} of page ${n}: `) });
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
	await page.getByRole('link', { name: 'Route rides' }).click();
	await expect(page.getByText('Route rides').first()).toBeVisible();
	await expect.poll(() => editorTiles(page, 1)).toEqual(['Speed', 'Distance', 'Ride time', 'Heart rate', 'Ascent', 'Track']);
});

test('every edit is a button: add, resize, move, remove tiles and pages, then one Save', async ({ page }) => {
	await signIn(page, rider);
	await workerActive(page);
	await openEditor(page);
	// Add a clock to page 1, make it 2×2, move it one place earlier.
	await page.getByLabel('Tile to add to page 1').selectOption({ label: 'Clock' });
	await button(page, 'Add to page 1').click();
	const clock = tileGroup(page, 1, 7);
	await expect(clock).toHaveAccessibleName('Tile 7 of page 1: Clock');
	await clock.getByRole('group', { name: 'Size of Clock' }).getByText('2×2').click();
	await button(clock, 'Earlier').click();
	expect(await editorTiles(page, 1)).toEqual(['Ride time', 'Speed', 'Distance', 'Cadence', 'Heart rate', 'Clock', 'Power']);
	// A second page; Power moves on to it from the end of page 1.
	await button(page, 'Add page').click();
	await expect(page.getByRole('heading', { level: 2, name: 'Page 2', exact: true })).toBeVisible();
	await button(tileGroup(page, 1, 7), 'Later').click();
	expect(await editorTiles(page, 2)).toEqual(['Power']);
	// Ride time is removed; then page 2 moves before page 1.
	await button(tileGroup(page, 1, 1), 'Remove').click();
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
	await expect(page.getByText(SAVED)).toBeVisible();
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
	await button(tileGroup(page, 1, 7), 'Remove').click();
	await button(page, 'Save').click();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await expect.poll(async () => tilesOf((await serverProfile(page.request)).route_layout)[0]).not.toContain('POWER_3S 1X1');
	await expect(page.getByText(REPLACED)).toHaveCount(0);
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

		await button(tileGroup(second, 1, 1), 'Remove').click();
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
	const tile = (name: string) => dashboard.getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
	await expect(tile('Speed')).toHaveText('28.8 km/h');
	await expect(tile('Heart rate')).toHaveText('140 bpm');
	await expect(tile('Power')).toHaveText(/^—\s*Power meter$/);
	await expect(tile('3 s power')).toHaveText(/^—\s*Power meter$/);
	const mute = page.getByRole('button', { name: 'Mute cues' });
	await expect(mute).toBeVisible();
	await expect(dashboard.getByText('Page 1 of 2')).toBeVisible();
	await expect(button(dashboard, 'Previous page')).toBeDisabled();

	await button(dashboard, 'Next page').click();
	await expect(dashboard.getByText('Page 2 of 2')).toBeVisible();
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
	await expect(dashboard.getByText('Page 1 of 2')).toBeVisible();
	await expect(mute).toBeVisible();
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(page.getByText(SAVED)).toBeVisible();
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
