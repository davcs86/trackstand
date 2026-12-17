import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { makeRider, newRider, seedRide, workerActive, type SeedSample } from './ride';

// The map on the history ride page (design § 7). The tile server is never called: every tile request is routed to a stub.
// The UI runs with the default MAP_TILE_URL (scripts/ui-e2e.sh is generated and sets none).
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('map') });

const rider = newRider();
const TILES = 'https://tile.openstreetmap.org/**';
const isTile = (r: Request) => new URL(r.url()).hostname === 'tile.openstreetmap.org';
// A 1x1 transparent PNG: Leaflet scales it to the tile size.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** 120 s of a ride from (51.5, -0.12) heading north-east. */
const samples: SeedSample[] = [...Array(120).keys()].map((i) => ({
	t_ms: i * 1000,
	lat: 51.5 + i * 0.0001,
	lon: -0.12 + i * 0.00015,
	speed: 8,
	distance: i * 8
}));

let routeId = '';

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('map') });
	await makeRider(context, rider, true);
	const page = await context.newPage();
	await signIn(page, rider);
	routeId = await seedRide(page.request, { kind: 'RIDE_KIND_ROUTE', startedAt: '2026-12-14T10:00:00Z', name: 'Map loop', samples });
	await context.close();
});

const track = (page: Page) => page.getByRole('img', { name: 'Track of the ride, north up' });
const map = (page: Page) => page.getByRole('region', { name: 'Map of the ride' });

/** Routes every tile request to the stub (or `status`), recording the requests as they are made. */
async function stubTiles(page: Page, status = 200) {
	const seen: Request[] = [];
	await page.route(TILES, (route) => {
		seen.push(route.request());
		return status === 200
			? route.fulfill({ status, contentType: 'image/png', body: PNG })
			: route.fulfill({ status, contentType: 'text/plain', body: 'no' });
	});
	return seen;
}

test('the map replaces the drawn line, with the track, both marks and the attribution', async ({ page }) => {
	const seen = await stubTiles(page);
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(map(page)).toBeVisible();
	await expect(track(page)).toHaveCount(0);
	await expect.poll(() => seen.length).toBeGreaterThan(0);
	const link = map(page).getByRole('link', { name: 'OpenStreetMap contributors' });
	await expect(link).toBeVisible();
	await expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
	await expect(map(page).getByText('©', { exact: false }).first()).toBeVisible();
	// the track as one segment (this ride has no break; segmentsOf is in map-unit.spec.ts) and the two marks
	await expect(map(page).locator('.leaflet-overlay-pane path')).toHaveCount(3);
	await expect(page.getByText("The map couldn't load.")).toHaveCount(0);
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('the tile request carries only the origin as its Referer, and no cache-busting query', async ({ page }) => {
	const seen = await stubTiles(page);
	await signIn(page, rider);
	const response = await page.goto(`/history/${routeId}`);
	expect(response?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
	await expect(map(page)).toBeVisible();
	await expect.poll(() => seen.length).toBeGreaterThan(0);
	for (const r of seen) {
		expect(await r.headerValue('referer')).toBe(`${origin}/`);
		expect(new URL(r.url()).search).toBe('');
		expect(r.url()).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
	}
});

test('the service worker keeps no tile: the cache holds none after viewing the map', async ({ page }) => {
	const seen = await stubTiles(page);
	await signIn(page, rider);
	await workerActive(page);
	// a reload puts the page under the worker, so its tile requests pass through it
	await page.goto(`/history/${routeId}`);
	await page.reload();
	await expect(map(page)).toBeVisible();
	await expect.poll(() => seen.length).toBeGreaterThan(0);
	expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
	const cached = await page.evaluate(async () => {
		const urls: string[] = [];
		for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
		return urls;
	});
	expect(cached.length).toBeGreaterThan(0); // the worker did cache its own files, so this looks at something
	expect(cached.filter((u) => u.includes('tile.openstreetmap.org') || /\/\d+\/\d+\/\d+\.png/.test(u))).toEqual([]);
});

test('a tile that fails puts the drawn line back with one sentence', async ({ page }) => {
	await stubTiles(page, 500);
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(page.getByText("The map couldn't load.")).toBeVisible();
	await expect(track(page)).toBeVisible();
	await expect(map(page)).toHaveCount(0);
	// nothing else depends on the map
	await expect(page.getByRole('heading', { level: 2, name: 'Summary' })).toBeVisible();
});

test('without JavaScript the drawn line stays and no tile is requested', async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('map'), javaScriptEnabled: false });
	const page = await context.newPage();
	const seen = await stubTiles(page);
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(track(page)).toBeVisible();
	await expect(map(page)).toHaveCount(0);
	expect(seen).toHaveLength(0);
	await context.close();
});

// scripts/ui-e2e.sh passes its environment on: run with MAP_TILE_URL= (empty) to cover maps turned off.
test('an empty MAP_TILE_URL runs no map code and makes no tile request', async ({ page }) => {
	test.skip(process.env.MAP_TILE_URL !== '', 'run with MAP_TILE_URL="" in the environment');
	const requests: string[] = [];
	page.on('request', (r) => requests.push(r.url()));
	await signIn(page, rider);
	await page.goto(`/history/${routeId}`);
	await expect(track(page)).toBeVisible();
	await expect(page.getByText("The map couldn't load.")).toHaveCount(0);
	await page.waitForTimeout(1500);
	expect(requests.filter((u) => /\.png(\?|$)/.test(u) && !u.startsWith(origin))).toEqual([]);
	expect(requests.filter((u) => u.includes('leaflet'))).toEqual([]);
});
