import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { periodLabel, periodsOf } from '../src/lib/ride/history';
import { deviceZone } from '../src/lib/ride/when';
import { origin, ownAddress, signIn } from './env';
import { when } from './kit-dates';
import { bigTextMisfits, fakeSensors, finishedRides, holdAnswer, makeRider, newRider, onDevice, openForm, seedRide, seconds, signOut, status, workerActive, type SeedSample, finishRide } from './ride';
import { viewport, WIDTHS } from './views';

// Ride history (design § 6, § 7): server-rendered under (app), at /history because (offline)/rides holds /rides.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('history') });

const rider = newRider();
const pager = newRider();
const recorder = newRider();
const newcomer = newRider();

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
	for (const who of [rider, pager, recorder, newcomer]) await makeRider(context, who, true);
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

test('the list shows rides newest first, with totals per week and month beside it', async ({ page }) => {
	await signIn(page, rider);
	await page.goto('/history');
	await expect(heading(page, 'History')).toBeVisible();
	const names = await main(page).getByRole('link', { name: /Trainer session|Morning loop|November spin/ }).allInnerTexts();
	expect(names.map((n) => n.split('\n')[0])).toEqual(['Trainer session', 'Morning loop', 'November spin']);
	const now = periodsOf(Date.now());
	for (const [period, rides] of [
		['2026-W51', 2],
		['2026-W49', 1],
		['2026-12', 2],
		['2026-11', 1]
	] as const)
		await expect(page.getByRole('row', { name: new RegExp(`^${periodLabel(period, now)} ${rides} \\d+\\.\\d km \\d+:\\d\\d:\\d\\d$`) })).toBeVisible();
	await expect(main(page).getByText('Weeks and months in UTC').filter({ visible: true })).toHaveCount(2);
	// Nothing waits on this phone: no line about it.
	await expect(main(page).getByRole('link', { name: /only on this phone/ })).toHaveCount(0);
});

test('on a phone the newest totals stand above the list, the tables behind "All totals", and nothing scrolls sideways', async ({ page }) => {
	await signIn(page, rider);
	const now = new Date();
	await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: new Date(now.getTime() - 60_000).toISOString(),
		name: 'Just now',
		samples: samples(20, { fixes: false, hr: false, cadence: false })
	});
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto('/history');
		const list = heading(page, 'Rides', 2);
		await expect(list).toBeVisible();
		expect(await list.evaluate((el) => getComputedStyle(el).fontSize)).toBe('18px');
		for (const period of ['This week', 'This month']) {
			const term = main(page).getByRole('term').filter({ hasText: period });
			await expect(term.locator('xpath=following-sibling::dd[1]')).toHaveText(/^\d+\.\d km\s*\d+:\d\d:\d\d$/);
			expect((await term.boundingBox())!.y).toBeLessThan((await list.boundingBox())!.y);
		}
		await expect(page.getByRole('row')).toHaveCount(0);
		await main(page).getByText('All totals', { exact: true }).click();
		await expect(page.getByRole('row').first()).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBe(0);
		for (const table of await page.getByRole('region', { name: /^Totals by/ }).all())
			expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth), `table at ${width}`).toBe(0);
	}
});

test('a ride has the rider\'s own time zone; without JavaScript one line says that it is UTC; the totals stay in UTC and say so', async ({ browser }) => {
	const own = { baseURL: origin, extraHTTPHeaders: ownAddress('history'), timezoneId: 'America/New_York' };
	const inUtc = (page: Page) => main(page).getByText('Weeks and months in UTC', { exact: true }).filter({ visible: true });
	const zoneLine = (page: Page) => page.getByText(/^Times are in/);
	const context = await browser.newContext(own);
	const page = await context.newPage();
	await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 404 }));
	await signIn(page, rider);
	// 16 December in UTC, still the 15th in New York: Trainer session started at 18:00 UTC, 13:00 there.
	await page.clock.setFixedTime(new Date('2026-12-16T02:00:00Z'));
	await page.goto('/history');
	await expect(main(page).getByRole('link', { name: /^Trainer session 13:00 · / })).toBeVisible();
	await expect(main(page).getByRole('link', { name: /^Morning loop Yesterday 05:00 · / })).toBeVisible();
	await expect(main(page).getByRole('link', { name: /^November spin 30 Nov, 04:00 · / })).toBeVisible();
	await expect(inUtc(page)).toHaveCount(2);
	await expect(zoneLine(page)).toHaveCount(0);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(inUtc(page)).toHaveCount(1);
	expect((await inUtc(page).boundingBox())!.y).toBeLessThan((await heading(page, 'Rides', 2).boundingBox())!.y);
	await page.goto(`/history/${staticId}`);
	await expect(main(page).getByText('Static ride, 13:00', { exact: true })).toBeVisible();
	await expect(zoneLine(page)).toHaveCount(0);
	await signOut(page.request);
	await context.close();

	const noScript = await browser.newContext({ ...own, javaScriptEnabled: false });
	const plain = await noScript.newPage();
	await signIn(plain, rider);
	await plain.goto('/history');
	// The server's clock is the real one.
	const started = when(Date.parse('2026-11-30T09:00:00Z'), Date.now(), 'UTC');
	await expect(main(plain).getByRole('link', { name: new RegExp(`^November spin ${started} · `) })).toBeVisible();
	await expect(zoneLine(plain)).toHaveText(['Times are in UTC']);
	await expect(zoneLine(plain)).toBeVisible();
	await plain.goto(`/history/${oldId}`);
	await expect(main(plain).getByText(`Static ride, ${started}`, { exact: true })).toBeVisible();
	await expect(zoneLine(plain)).toHaveText(['Times are in UTC']);
	await expect(zoneLine(plain)).toBeVisible();
	await signOut(plain.request);
	await noScript.close();
});

test('without a ride, both lists say so in one place and lead to the first one', async ({ page }) => {
	await signIn(page, newcomer);
	for (const [path, ...words] of [
		['/history', 'No rides yet', 'A ride you record is listed here once it is uploaded.'],
		['/rides', 'No rides on this phone yet']
	]) {
		await page.goto(path);
		for (const text of words) await expect(main(page).getByText(text, { exact: true })).toBeVisible();
		await expect(main(page).getByRole('link', { name: 'Start a ride', exact: true })).toHaveAttribute('href', '/ride');
		await expect(main(page).getByRole('heading', { level: 2 })).toHaveCount(0);
	}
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
		await expect(main(page).getByText(new RegExp(`^${metric}: lowest .* average.* highest .*${unit}`))).toBeVisible();
		// the pause: the line is two pieces, never joined across the missing 30 s
		const d = await chart.locator('path[data-series]').getAttribute('d');
		expect(d!.match(/M/g)).toHaveLength(2);
	}
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	// The sentences take the average and the highest from the summary, not from the drawn points.
	const figure = (label: string) =>
		main(page).getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');
	const [average, top] = [await figure('Average, moving').innerText(), await figure('Top speed').innerText()];
	await expect(main(page).getByText(new RegExp(`^Speed: lowest 28\\.8 km/h, average, moving, ${average}, highest ${top}\\.$`))).toBeVisible();
	const [hr, most] = (await figure('Heart rate').innerText()).split(/\n/);
	await expect(main(page).getByText(`average ${hr}, highest ${most.replace(' max', ' bpm')}.`)).toBeVisible();
});

test('the ride page has the time in each heart-rate zone, by the floors that the ride was recorded under', async ({ page }) => {
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	const zones = main(page).getByRole('region', { name: 'Time in heart-rate zones' });
	// 120 to 159 bpm, three times over.
	await expect(zones.getByRole('row')).toHaveText([
		/^\s*Zone\s+Time\s*$/,
		/^\s*Zone 1\s+95 to 113 bpm\s+0:00:00\s*$/,
		/^\s*Zone 2\s+114 to 132 bpm\s+0:00:39\s*$/,
		/^\s*Zone 3\s+133 to 151 bpm\s+0:00:57\s*$/,
		/^\s*Zone 4\s+152 to 170 bpm\s+0:00:24\s*$/,
		/^\s*Zone 5\s+171 bpm or more\s+0:00:00\s*$/
	]);
	const from = 'From the zones in your settings when you rode. Seconds below zone 1 or without a heart rate are left out.';
	await expect(main(page).getByText(from, { exact: true })).toBeVisible();
	await expect(main(page).getByRole('link', { name: 'settings', exact: true })).toHaveAttribute('href', '/settings');
	// Text at 200 % on a phone: the times stay in view.
	await page.setViewportSize({ width: 360, height: 844 });
	expect(await bigTextMisfits(page)).toEqual([]);
	expect(await zones.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
	// No heart rate, no zones.
	await page.goto(`/history/${staticId}`);
	await expect(heading(page, 'Trainer session')).toBeVisible();
	await expect(page.getByText('Time in heart-rate zones')).toHaveCount(0);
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
	// Nor can they delete it: the answer is the one for a ride that does not exist, and its rider still has it.
	const deleted = async (id: string) =>
		(
			await page.request.post(`/history/${id}?/delete`, {
				headers: { origin, 'x-sveltekit-action': 'true' },
				form: { confirmed: 'yes' }
			})
		).json();
	expect(await deleted(routeId)).toEqual(await deleted('AAAAAAAAAAAAAAAAAAAAAA'));
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(heading(page, 'Morning loop')).toBeVisible();
});

test('the list pages by the API\'s token', async ({ page }) => {
	await signIn(page, pager);
	await page.goto('/history');
	const rides = () => main(page).getByRole('link', { name: /^Static ride/ });
	await expect(rides()).toHaveCount(20);
	await expect(page.getByRole('region', { name: 'Totals by week' })).toBeVisible();
	await main(page).getByRole('link', { name: 'Older rides' }).click();
	await expect(rides()).toHaveCount(2);
	// The totals are the first page's.
	await expect(page.getByRole('region', { name: 'Totals by week' })).toHaveCount(0);
	await expect(main(page).getByRole('link', { name: 'Older rides' })).toHaveCount(0);
	await expect(main(page).getByRole('link', { name: 'Newest rides' })).toHaveAttribute('href', '/history');
});

// A scroll that begins on a link touches it: an answer fetched then would still be shown hours later.
test('a link that was only touched before opens with what is true now', async ({ page }) => {
	await signIn(page, newcomer);
	await openForm(page, '/settings');
	const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'History', exact: true });
	const early = page.waitForResponse((r) => r.url().includes('/history/__data.json'), { timeout: 1000 }).catch(() => null);
	await link.dispatchEvent('touchstart');
	await early;
	// Another phone sends a ride meanwhile.
	await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-20T10:00:00Z',
		name: 'Sent since',
		samples: samples(30, { fixes: false, hr: true, cadence: false })
	});
	await link.click();
	await expect(heading(page, 'History')).toBeVisible();
	await expect(main(page).getByRole('link', { name: /^Sent since / })).toBeVisible();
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
	await expect(page.getByLabel('Name')).toHaveCount(0);
	await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'Rename ride' });
	const name = sheet.getByLabel('Name');
	await expect(name).toHaveValue('Rename me');
	await name.fill('');
	await sheet.getByRole('button', { name: 'Rename' }).click();
	await expect(sheet.getByText('Enter a name')).toBeVisible();
	await name.fill('Renamed with script');
	await sheet.getByRole('button', { name: 'Rename' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL(`/history/${id}`);
	await expect(page.getByText('Ride renamed')).toBeVisible();
	await expect(heading(page, 'Renamed with script')).toBeVisible();
	// Opened again, the field holds the name.
	await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
	await expect(name).toHaveValue('Renamed with script');
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await expect(sheet).toHaveCount(0);
	// On this phone takes the name over, and leads to the ride.
	await page.goto('/rides');
	const started = when(Date.parse('2026-12-10T09:00:00Z'), await page.evaluate(() => Date.now()), deviceZone());
	const listed = main(page).getByRole('link', { name: new RegExp(`^Renamed with script, ${started}`) });
	await expect(listed).toHaveAttribute('href', `/history/${id}`);
	await listed.click();
	await expect(heading(page, 'Renamed with script')).toBeVisible();
});

test('Rename opened again has the name of now', async ({ page, context }) => {
	await signIn(page, rider);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-10T08:00:00Z',
		name: 'Named first',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await openForm(page, `/history/${id}`);
	const rename = main(page).getByRole('link', { name: 'Rename', exact: true });
	const sheet = page.getByRole('dialog', { name: 'Rename ride' });
	await rename.click();
	await expect(sheet.getByLabel('Name')).toHaveValue('Named first');
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await expect(sheet).toHaveCount(0);
	const other = await context.newPage();
	await openForm(other, `/history/${id}/rename`);
	await other.getByLabel('Name').fill('Named elsewhere');
	await other.getByRole('button', { name: 'Rename' }).click();
	await expect(heading(other, 'Named elsewhere')).toBeVisible();
	await other.close();
	await rename.click();
	await expect(sheet.getByLabel('Name')).toHaveValue('Named elsewhere');
});

test('a ride being recorded does not notice a sheet: nothing but the sheet is loaded, and no second is missing', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, newcomer);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-10T08:00:00Z',
		name: 'Renamed on the way',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await workerActive(page);
	await page.goto('/ride');
	const loads: string[] = [];
	page.on('request', (r) => {
		const { pathname } = new URL(r.url());
		if (pathname.endsWith('/__data.json')) loads.push(pathname);
	});
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await page.getByRole('button', { name: 'Share this ride', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Share this ride' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(loads).toEqual([]);

	const nav = page.getByRole('navigation', { name: 'Primary' });
	await nav.getByRole('link', { name: 'History', exact: true }).click();
	await main(page).getByRole('link', { name: /^Renamed on the way/ }).click();
	await expect(heading(page, 'Renamed on the way')).toBeVisible();
	loads.length = 0;
	const sheet = page.getByRole('dialog', { name: 'Rename ride' });
	for (let time = 1; time <= 2; time++) {
		await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
		await expect(sheet.getByLabel('Name')).toHaveValue('Renamed on the way');
		await page.waitForTimeout(1500);
		await sheet.getByRole('button', { name: 'Cancel' }).click();
		await expect(sheet).toHaveCount(0);
		expect(loads).toEqual(Array(time).fill(`/history/${id}/rename/__data.json`));
	}
	await nav.getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	const kept = (await onDevice(page)).samples.sort((a, b) => a.i - b.i);
	expect(kept.length).toBeGreaterThan(3);
	expect(kept.map((s) => s.i)).toEqual([...kept.keys()]);
	expect(kept.filter((s) => s.sample.gap)).toEqual([]);
	await finishRide(page);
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
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(ask.getByRole('button').first()).toHaveText('Delete');
	const [del, cancel] = [(await ask.getByRole('button', { name: 'Delete' }).boundingBox())!, (await ask.getByRole('button', { name: 'Cancel' }).boundingBox())!];
	expect(del.width).toBeCloseTo(cancel.width, 0);
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(ask).toBeHidden();
	expect((await page.request.get(`/history/${id}`)).status()).toBe(200);
	await page.getByRole('button', { name: 'Delete' }).click();
	await ask.getByRole('button', { name: 'Delete' }).click();
	await expect(page).toHaveURL('/history');
	await expect(main(page).getByRole('link', { name: /Delete me/ })).toHaveCount(0);
	expect((await page.request.get(`/history/${id}`)).status()).toBe(404);
});

test('a Delete that fails keeps the page and says why beside the button; after a lost answer, Delete again is done', async ({ page, context }) => {
	await signIn(page, rider);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-10T09:00:00Z',
		name: 'Delete twice',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await openForm(page, `/history/${id}`);
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride?' });
	const press = async () => {
		await page.waitForTimeout(600); // The question drops a second tap at the same place within half a second.
		await ask.getByRole('button', { name: 'Delete' }).click();
	};
	const action = `**/history/${id}?/delete*`;
	await page.getByRole('button', { name: 'Delete' }).click();

	await context.setOffline(true);
	await press();
	await expect(ask.getByRole('alert')).toContainText('No connection, so this wasn’t saved. Try again when you’re back online.');
	await context.setOffline(false);
	await page.route(action, (route) => route.fulfill({ status: 503, body: 'down' }));
	await press();
	await expect(ask.getByRole('alert')).toContainText('Something went wrong on our side');
	await page.unroute(action);

	// Closed while it waits: the failure is a toast, and the page of the ride stays.
	await page.route(action, async (route) => {
		await new Promise((r) => setTimeout(r, 700));
		await route.fulfill({ status: 503, body: 'down' });
	});
	await press();
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(ask).toHaveCount(0);
	await expect(page.getByText('Couldn’t save. Something went wrong on our side and this wasn’t saved. Try again in a moment.')).toBeVisible();
	await expect(heading(page, 'Delete twice')).toBeVisible();
	await page.unroute(action);

	// The server deletes it, and the answer is lost.
	await page.route(action, async (route) => {
		await route.fetch();
		await route.abort('failed');
	});
	await page.getByRole('button', { name: 'Delete' }).click();
	await press();
	await expect(ask.getByRole('alert')).toContainText('No answer. Delete again to be sure.');
	await page.unroute(action);
	expect((await page.request.get(`/history/${id}`)).status()).toBe(404);
	await press();
	await expect(page).toHaveURL('/history');
	await expect(page.getByText('Ride deleted: Delete twice')).toBeVisible();
});

test('a Delete after the session has ended deletes nothing, and says so', async ({ page }) => {
	await signIn(page, rider);
	const id = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-11T09:00:00Z',
		name: 'Signed out',
		samples: samples(10, { fixes: false, hr: false, cadence: false })
	});
	await openForm(page, `/history/${id}`);
	await page.getByRole('button', { name: 'Delete' }).click();
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride?' });
	await signOut(page.request);
	await ask.getByRole('button', { name: 'Delete' }).click();
	await expect(ask.getByRole('alert')).toContainText('You’ve been signed out, so this wasn’t saved.');
	await expect(ask.getByRole('link', { name: 'Sign in' })).toHaveAttribute('target', '_blank');
	await expect(page.getByText(/^Ride deleted/)).toHaveCount(0);
	await signIn(page, rider);
	expect((await page.request.get(`/history/${id}`)).status()).toBe(200);
});

test('a rename or a delete answered once its page is left moves nobody, and a toast tells it', async ({ page }) => {
	await signIn(page, rider);
	const seeded = await seedRide(page.request, {
		kind: 'RIDE_KIND_STATIC',
		startedAt: '2026-12-01T07:00:00Z',
		name: 'Leave me',
		samples: [{ t_ms: 0, speed: 5 }, { t_ms: 1000, speed: 5 }]
	});
	const link = (name: string) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true }).first();
	await openForm(page, `/history/${seeded}`);
	await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'Rename ride' });
	const rename = async (name: string) => {
		await sheet.getByLabel('Name').fill(name);
		const answer = await holdAnswer(page, '**/rename?/rename*');
		await sheet.getByRole('button', { name: 'Rename' }).click();
		return answer;
	};
	// The sheet closed, on its ride's page still.
	let answer = await rename('Left once');
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await expect(sheet).toHaveCount(0);
	answer();
	await expect(page.getByText('Ride renamed')).toBeVisible();
	await expect(heading(page, 'Left once')).toBeVisible();

	// The ride screen by then.
	await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
	answer = await rename(' ');
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await link('Ride').click();
	await expect(heading(page, 'Ride')).toBeVisible();
	answer();
	await expect(page.getByText('Couldn’t save. What you entered was not accepted. Open the form and try again.')).toBeVisible();
	await expect(page).toHaveURL('/ride');

	await openForm(page, `/history/${seeded}`);
	await page.getByRole('button', { name: 'Delete' }).click();
	answer = await holdAnswer(page, `**/history/${seeded}?/delete*`);
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride?' });
	await ask.getByRole('button', { name: 'Delete' }).click();
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await link('Ride').click();
	await expect(heading(page, 'Ride')).toBeVisible();
	answer();
	await expect(page.getByText('Ride deleted')).toBeVisible();
	await expect(page).toHaveURL('/ride');
	await link('History').click();
	await expect(heading(page, 'History')).toBeVisible();
	await expect(main(page).getByRole('link', { name: /Left once/ })).toHaveCount(0);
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
		await main(page).getByRole('link', { name: 'Rename', exact: true }).click();
		await expect(heading(page, 'Rename ride')).toBeVisible();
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
		await expect(page.getByText(/cannot be undone/)).toBeInViewport();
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
	await finishRide(page);
	await expect(page.getByText("Saved on this phone. It will be sent when you’re back online.")).toBeVisible();
	const rideId = (await onDevice(page)).rides[0].id;
	// Its upload is held back: History says that the ride is only here, until it is not.
	const waits = main(page).getByRole('link', { name: '1 ride is only on this phone' });
	await page.route('**/offline/outbox', (route) => route.abort('failed'));
	await context.setOffline(false);
	await page.goto('/history');
	await expect(waits).toHaveAttribute('href', '/rides');
	await page.unroute('**/offline/outbox');
	await page.reload();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await expect(waits).toHaveCount(0);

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
