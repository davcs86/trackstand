import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { bigTextMisfits, makeRider, newRider, seedRide, underZoom, workerActive, type SeedSample } from './ride';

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

/** The same with 2 km between the 60th fix and the 61st, not recorded. */
const holed = samples.map((s, i) => (i < 60 ? s : { ...s, lat: s.lat! + 0.018, ...(i === 60 && { gap: true }) }));

/** Once round the corners, given in metres east and north of (51.5, -0.12), with a fix every 8 m or less. */
const round = (corners: [number, number][]): SeedSample[] =>
	corners
		.flatMap(([x, y], i) => {
			const [toX, toY] = corners[(i + 1) % corners.length];
			const n = Math.ceil(Math.hypot(toX - x, toY - y) / 8);
			return [...Array(n).keys()].map((k) => [x + ((toX - x) * k) / n, y + ((toY - y) * k) / n]);
		})
		.map(([x, y], i) => ({ t_ms: i * 1000, lat: 51.5 + y / 111_195, lon: -0.12 + x / 69_220, speed: 8, distance: i * 8 }));
const box = (wide: number, high: number) => round([[0, 0], [wide, 0], [wide, high], [0, high]]);

let routeId = '';
let holedId = '';
const outlines = { wide: '', high: '' };
let diamondId = '';

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('map') });
	await makeRider(context, rider, true);
	const page = await context.newPage();
	await signIn(page, rider);
	routeId = await seedRide(page.request, { kind: 'RIDE_KIND_ROUTE', startedAt: '2026-12-14T10:00:00Z', name: 'Map loop', samples });
	holedId = await seedRide(page.request, { kind: 'RIDE_KIND_ROUTE', startedAt: '2026-12-13T10:00:00Z', name: 'With a gap', samples: holed });
	const seed = (name: string, of: SeedSample[]) =>
		seedRide(page.request, { kind: 'RIDE_KIND_ROUTE', startedAt: '2026-12-12T10:00:00Z', name, samples: of });
	outlines.wide = await seed('Wide', box(1300, 650));
	outlines.high = await seed('High', box(650, 1300));
	diamondId = await seed('Diamond', round([[745, 0], [1490, 535], [745, 1070], [0, 535]]));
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
	await expect(map(page).locator('.leaflet-overlay-pane path')).toHaveCount(2);
	await expect(map(page).locator('.leaflet-marker-pane .track-end')).toHaveCount(1);
	await expect(page.getByText('Start: circle. End: square.')).toBeVisible();
	await expect(page.getByText("The map couldn’t load.")).toHaveCount(0);
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a stretch that was not recorded is a dashed line, on the map, drawn, and without JavaScript; the sentence says so', async ({ page, browser }) => {
	const SAYS = 'Start: circle. End: square. Dashed line: not recorded.';
	await stubTiles(page);
	await signIn(page, rider);
	await page.goto(`/history/${holedId}`);
	await expect(map(page)).toBeVisible();
	await expect(page.getByText(SAYS, { exact: true })).toBeVisible();
	const lines = map(page).locator('.leaflet-overlay-pane path.track-line');
	await expect(lines).toHaveCount(3);
	await expect(lines.and(page.locator('[stroke-dasharray]'))).toHaveCount(1);

	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('map'), javaScriptEnabled: false });
	const plain = await context.newPage();
	await signIn(plain, rider);
	await plain.goto(`/history/${holedId}`);
	await expect(plain.getByText(SAYS, { exact: true })).toBeVisible();
	await expect(track(plain).locator('path[data-track]')).toHaveAttribute('d', /^M[^M]+ M[^M]+$/);
	await expect(track(plain).locator('path[stroke-dasharray]')).toHaveAttribute('d', /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
	await plain.goto(`/history/${routeId}`);
	await expect(plain.getByText('Start: circle. End: square.', { exact: true })).toBeVisible();
	await expect(track(plain).locator('path[stroke-dasharray]')).toHaveCount(0);
	await context.close();
});

test('the line and its marks lie beside the zoom buttons, not under them, wide or high', async ({ page }) => {
	await stubTiles(page);
	await signIn(page, rider);
	for (const [name, id] of Object.entries(outlines))
		for (const width of [320, 390, 1280]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/history/${id}`);
			await expect(map(page)).toBeVisible();
			expect.soft(await underZoom(map(page)), `${name}, ${width} px`).toEqual([]);
		}
});

test('a line whose corner the zoom buttons leave free is as large as without them', async ({ page }) => {
	await stubTiles(page);
	await signIn(page, rider);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/history/${diamondId}`);
	await expect(map(page)).toBeVisible();
	expect(await underZoom(map(page))).toEqual([]);
	// 250 of 326 px: with the strip of the buttons left free, the next zoom step would halve it.
	expect((await map(page).locator('.track-line').boundingBox())!.width).toBeGreaterThan(240);
});

test('text at 200 %: the attribution lies beside the zoom buttons, not over them', async ({ page }) => {
	await stubTiles(page);
	await signIn(page, rider);
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto(`/history/${routeId}`);
		await expect(map(page)).toBeVisible();
		expect.soft(await bigTextMisfits(page), `${width} px`).toEqual([]);
	}
});

for (const theme of ['light', 'dark'] as const)
	test(`the tiles show inside the map's box, with its controls, in ${theme}`, async ({ page, context }) => {
		await context.addCookies([{ name: 'tenantkit_theme', value: theme, url: origin }]);
		await stubTiles(page);
		await signIn(page, rider);
		for (const width of [320, 390, 768, 1280]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`/history/${routeId}`);
			await expect(map(page)).toBeVisible();
			const box = (await map(page).boundingBox())!;
			expect(box.width / box.height, `${width}`).toBeCloseTo(360 / 280, 1);
			for (const tile of await map(page).locator('img.leaflet-tile').all()) expect((await tile.boundingBox())!.width).toBeGreaterThan(200);
			for (const name of ['Zoom in', 'Zoom out']) {
				const zoom = (await map(page).getByRole('button', { name }).boundingBox())!;
				expect(Math.min(zoom.width, zoom.height), name).toBeGreaterThanOrEqual(44);
			}
			const credit = (await map(page).locator('.leaflet-control-attribution').boundingBox())!;
			expect(credit.y + credit.height).toBeLessThanOrEqual(box.y + box.height + 1);
			expect(credit.x + credit.width).toBeLessThanOrEqual(box.x + box.width + 1);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBe(0);
		}
		// Still Leaflet's own after the map was moved, and the same line on light tiles in both themes.
		await map(page).getByRole('button', { name: 'Zoom in' }).click();
		await expect(map(page)).toHaveClass(/leaflet-container/);
		const token = (name: string) => page.evaluate((n) => {
			const probe = document.body.appendChild(document.createElement('i'));
			probe.style.color = `var(${n})`;
			const colour = getComputedStyle(probe).color;
			probe.remove();
			return colour;
		}, name);
		const css = (selector: string, property: string) => map(page).locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
		expect(await css('.track-line', 'stroke')).toBe(await token('--map-line'));
		expect(await token('--map-line')).toBe('oklch(0.488 0.243 264.376)');
		expect(await css('.leaflet-control-attribution', 'color')).toBe(await token('--card-foreground'));
		expect(await css('.leaflet-control-attribution', 'background-color')).toBe(await token('--card'));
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
	await expect(page.getByText("The map couldn’t load.")).toBeVisible();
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
	await expect(page.getByText("The map couldn’t load.")).toHaveCount(0);
	await page.waitForTimeout(1500);
	expect(requests.filter((u) => /\.png(\?|$)/.test(u) && !u.startsWith(origin))).toEqual([]);
	expect(requests.filter((u) => u.includes('leaflet'))).toEqual([]);
});
