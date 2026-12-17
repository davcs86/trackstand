import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishedRides, makeRider, newRider, onDevice, seedRide, seconds, status, workerActive, type SeedSample } from './ride';
import { viewport, WIDTHS } from './views';

// Ride history (design § 6, § 7): server-rendered under (app), at /history because (offline)/rides holds /rides.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('history') });

const rider = newRider();
const pager = newRider();
const recorder = newRider();

/** n seconds of a ride from (51.5, -0.12) heading north-east with every sensor; pause jumps the clock by 30 s after 60 s. */
function samples(n: number, opts: { fixes: boolean; hr: boolean; cadence: boolean; pause?: boolean }): SeedSample[] {
	return [...Array(n).keys()].map((i) => {
		const resume = opts.pause && i >= 60;
		return {
			t_ms: (i + (resume ? 30 : 0)) * 1000,
			...(opts.pause && i === 60 && { gap: true }),
			...(opts.fixes && { lat: 51.5 + i * 0.0001, lon: -0.12 + i * 0.00015 }),
			speed: 8 + (i % 10) / 10,
			distance: i * 8,
			...(opts.hr && { hr: 120 + (i % 40) }),
			...(opts.cadence && { cadence: 85 + (i % 10) }),
			power: 180 + (i % 50)
		};
	});
}

let routeId = '';
let staticId = '';
let oldId = '';

test.beforeAll(async ({ browser }) => {
	test.setTimeout(180_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('history') });
	for (const who of [rider, pager, recorder]) await makeRider(context, who, true);
	const page = await context.newPage();
	await signIn(page, rider);
	routeId = await seedRide(page.request, {
		kind: 'RIDE_KIND_ROUTE',
		startedAt: '2026-12-14T10:00:00Z',
		name: 'Morning loop',
		samples: samples(120, { fixes: true, hr: true, cadence: true, pause: true })
	});
	staticId = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-15T18:00:00Z',
		name: 'Trainer session',
		samples: samples(90, { fixes: false, hr: false, cadence: false })
	});
	oldId = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-11-30T09:00:00Z',
		name: 'November spin',
		samples: samples(30, { fixes: false, hr: true, cadence: false })
	});
	const other = await context.newPage();
	await signIn(other, pager);
	// finishedRides starts n rides at once: 11 + 11 stays inside one batch of 50 entries.
	await finishedRides(other.request, 11);
	await finishedRides(other.request, 11);
	await context.close();
});

// The ride page asks for map tiles when online; the real tile server is never called (design § 7).
test.beforeEach(({ page }) => page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 404 })));

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page, name: string, level = 1) => page.getByRole('heading', { level, name, exact: true });

test('the list shows rides newest first, with totals per week and month, and a link to this phone', async ({ page }) => {
	await signIn(page, rider);
	await page.goto('/history');
	await expect(heading(page, 'History')).toBeVisible();
	const names = await main(page).getByRole('link', { name: /Trainer session|Morning loop|November spin/ }).allInnerTexts();
	expect(names.map((n) => n.split('\n')[0])).toEqual(['Trainer session', 'Morning loop', 'November spin']);
	await expect(page.getByRole('row', { name: /Week 51, 2026.*2 rides/ })).toBeVisible();
	await expect(page.getByRole('row', { name: /Week 49, 2026.*1 ride/ })).toBeVisible();
	await expect(page.getByRole('row', { name: /December 2026.*2 rides/ })).toBeVisible();
	await expect(page.getByRole('row', { name: /November 2026.*1 ride/ })).toBeVisible();
	const phone = main(page).getByRole('link', { name: 'On this phone' });
	await expect(phone).toHaveAttribute('href', '/rides');
	await phone.click();
	await expect(heading(page, 'On this phone')).toBeVisible();
});

test('the ride page: summary, the drawn track and four charts, broken across the pause', async ({ page }) => {
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(heading(page, 'Morning loop')).toBeVisible();
	await expect(page.getByText('0.95 km')).toBeVisible();
	const track = page.getByRole('img', { name: 'Track of the ride, north up' });
	await expect(track).toBeVisible();
	expect(await track.locator('path[data-track]').getAttribute('d')).toMatch(/^M[^M]+$/);
	await expect(track.getByText(/m$/).first()).toBeVisible();
	for (const [metric, unit] of [
		['Speed', 'km/h'],
		['Heart rate', 'bpm'],
		['Cadence', 'rpm'],
		['Power', 'W']
	]) {
		const chart = page.getByRole('img', { name: `${metric} over time` });
		await expect(chart).toBeVisible();
		await expect(chart.getByText(unit, { exact: true })).toBeVisible();
		await expect(main(page).getByText(new RegExp(`^${metric}: lowest .* average .* highest .*${unit}`))).toBeVisible();
		// the pause: the line is two pieces, never joined across the missing 30 s
		const d = await chart.locator('path[data-series]').getAttribute('d');
		expect(d!.match(/M/g)).toHaveLength(2);
	}
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a ride without fixes has no track, and a chart of a metric it lacks is left out', async ({ page }) => {
	await signIn(page, rider);
	await page.goto(`/history/${staticId}`);
	await expect(heading(page, 'Trainer session')).toBeVisible();
	await expect(page.getByRole('img', { name: 'Speed over time' })).toBeVisible();
	await expect(page.getByRole('img', { name: 'Power over time' })).toBeVisible();
	await expect(page.getByRole('img', { name: 'Heart rate over time' })).toHaveCount(0);
	await expect(page.getByRole('img', { name: 'Cadence over time' })).toHaveCount(0);
	await expect(page.getByRole('img', { name: /^Track of the ride/ })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });
		test('the history pages pass axe at every width', async ({ page }) => {
			await signIn(page, rider);
			for (const width of WIDTHS) {
				await page.setViewportSize(viewport(width));
				for (const path of ['/history', `/history/${routeId}`]) {
					await page.goto(path);
					await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
					expect((await new AxeBuilder({ page }).analyze()).violations, `${path} at ${width}`).toEqual([]);
				}
			}
		});
	});
}

test('another rider\'s ride, and one that does not exist, are not found', async ({ page }) => {
	await signIn(page, pager);
	for (const id of [routeId, 'AAAAAAAAAAAAAAAAAAAAAA', 'not an id']) {
		const res = await page.goto(`/history/${encodeURIComponent(id)}`);
		expect(res?.status(), id).toBe(404);
	}
	// nor can they rename or delete it
	const res = await page.request.post(`/history/${routeId}?/delete`, {
		headers: { origin, 'x-sveltekit-action': 'true' },
		form: { confirmed: 'yes' }
	});
	expect(JSON.stringify(await res.json())).not.toContain('"type":"redirect"');
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(heading(page, 'Morning loop')).toBeVisible();
});

test('the list pages by the API\'s token', async ({ page }) => {
	await signIn(page, pager);
	await page.goto('/history');
	const rides = () => main(page).getByRole('link', { name: /^Static ride/ });
	await expect(rides()).toHaveCount(20);
	await main(page).getByRole('link', { name: 'Older rides' }).click();
	await expect(rides()).toHaveCount(2);
	await expect(main(page).getByRole('link', { name: 'Older rides' })).toHaveCount(0);
	await expect(main(page).getByRole('link', { name: 'Newest rides' })).toHaveAttribute('href', '/history');
});

test('rename, with JavaScript', async ({ page }) => {
	await signIn(page, rider);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-10T09:00:00Z',
		name: 'Rename me',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await page.goto(`/history/${id}`);
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Name').fill('');
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(page.getByText('Enter a name')).toBeVisible();
	await page.getByLabel('Name').fill('Renamed with script');
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(heading(page, 'Renamed with script')).toBeVisible();
	await page.reload();
	await expect(heading(page, 'Renamed with script')).toBeVisible();
});

test('delete, with JavaScript: it asks first, Cancel keeps the ride, Delete removes it and goes to the list', async ({ page }) => {
	await signIn(page, rider);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-09T09:00:00Z',
		name: 'Delete me',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await page.goto(`/history/${id}`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Delete' }).click();
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride?' });
	await expect(ask.getByText(/cannot be undone/)).toBeVisible();
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(ask).toBeHidden();
	expect((await page.request.get(`/history/${id}`)).status()).toBe(200);
	await page.getByRole('button', { name: 'Delete' }).click();
	await ask.getByRole('button', { name: 'Delete' }).click();
	await expect(page).toHaveURL('/history');
	await expect(main(page).getByRole('link', { name: /Delete me/ })).toHaveCount(0);
	expect((await page.request.get(`/history/${id}`)).status()).toBe(404);
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('the list and the ride page render, with the track and charts drawn on the server', async ({ page }) => {
		await signIn(page, rider);
		await page.goto('/history');
		await expect(heading(page, 'History')).toBeVisible();
		await main(page).getByRole('link', { name: /Morning loop/ }).click();
		await expect(heading(page, 'Morning loop')).toBeVisible();
		await expect(page.getByRole('img', { name: 'Track of the ride, north up' })).toBeVisible();
		await expect(page.getByRole('img', { name: 'Speed over time' })).toBeVisible();
	});

	test('rename posts, and refuses a blank name', async ({ page }) => {
		await signIn(page, rider);
		const id = await seedRide(page.request, {
			kind: 'RIDE_KIND_STATIC',
			startedAt: '2026-12-08T09:00:00Z',
			name: 'Rename plain',
			samples: samples(10, { fixes: false, hr: false, cadence: false })
		});
		await page.goto(`/history/${id}`);
		await page.getByLabel('Name').fill('  ');
		await page.getByRole('button', { name: 'Rename' }).click();
		await expect(page.getByText('Enter a name')).toBeVisible();
		await page.getByLabel('Name').fill('Renamed plain');
		await page.getByRole('button', { name: 'Rename' }).click();
		await expect(heading(page, 'Renamed plain')).toBeVisible();
	});

	test('delete asks on a page of its own first, then removes the ride', async ({ page }) => {
		await signIn(page, rider);
		const id = await seedRide(page.request, {
			kind: 'RIDE_KIND_STATIC',
			startedAt: '2026-12-07T09:00:00Z',
			name: 'Delete plain',
			samples: samples(10, { fixes: false, hr: false, cadence: false })
		});
		await page.goto(`/history/${id}`);
		await page.getByRole('button', { name: 'Delete' }).click();
		await expect(page.getByText(/cannot be undone/)).toBeVisible();
		await page.getByRole('link', { name: 'Cancel' }).click();
		await expect(heading(page, 'Delete plain')).toBeVisible();
		await page.getByRole('button', { name: 'Delete' }).click();
		await page.getByRole('button', { name: 'Delete' }).click();
		await expect(page).toHaveURL('/history');
		await expect(main(page).getByRole('link', { name: /Delete plain/ })).toHaveCount(0);
	});
});

test('a ride recorded offline appears exactly once in history, with JavaScript and without', async ({ page, context, browser }) => {
	await fakeSensors(context, { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 });
	await page.clock.install();
	await signIn(page, recorder);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await expect(page.getByText('Fake speed and cadence: Connected')).toBeVisible();
	await context.setOffline(true);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await seconds(page, 65);
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(page.getByText("Saved on this phone. It will be sent when you're back online.")).toBeVisible();
	const rideId = (await onDevice(page)).rides[0].id;
	await context.setOffline(false);
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });

	const link = (p: Page) => main(p).locator(`a[href="/history/${rideId}"]`);
	await page.goto('/history');
	await expect(link(page)).toHaveCount(1);
	await expect(main(page).getByRole('link', { name: /^Static ride/ })).toHaveCount(1);
	await link(page).click();
	await expect(page.getByRole('img', { name: 'Speed over time' })).toBeVisible();

	const plain = await browser.newContext({
		baseURL: origin,
		javaScriptEnabled: false,
		storageState: await context.storageState(),
		extraHTTPHeaders: ownAddress('history')
	});
	const bare = await plain.newPage();
	await bare.goto('/history');
	await expect(link(bare)).toHaveCount(1);
	await plain.close();
});
