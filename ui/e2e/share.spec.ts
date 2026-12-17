import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Browser, type Page, type Request } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, upload, WHEEL_MM } from './ride';

// Sharing a ride in progress (design § 9): the sheet on the ride screen mints a link shown once and revokes it through
// the outbox; the ride screen feeds the link; /share shows the ride to anyone with the link, signed out. The tile
// server is never called: every tile request is routed to a stub.
test.describe.configure({ mode: 'serial' });
const HEADERS = ownAddress('share');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 };
const LINK = /^https?:\/\/[^/]+\/share\?t=([A-Za-z0-9_-]{43})$/;
const TILES = 'https://tile.openstreetmap.org/**';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const id = () => randomBytes(16).toString('base64url');

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await makeRider(context, rider, true);
	await context.close();
});

/** A context with no session: whoever the link was sent to. */
const viewerContext = (browser: Browser, opts: { javaScriptEnabled?: boolean } = {}) =>
	browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS, timezoneId: 'UTC', ...opts });

async function stubTiles(page: Page) {
	const seen: Request[] = [];
	await page.route(TILES, (route) => {
		seen.push(route.request());
		return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
	});
	return seen;
}

/** Everything this device keeps for the rider, as one string: the token must not be in it. */
const deviceDump = (page: Page) =>
	page.evaluate(async () => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		const out: Record<string, unknown[]> = {};
		for (const store of Array.from(db.objectStoreNames))
			out[store] = await new Promise<unknown[]>((resolve, reject) => {
				const get = db.transaction(store).objectStore(store).getAll();
				get.onsuccess = () => resolve(get.result);
				get.onerror = () => reject(get.error);
			});
		db.close();
		return JSON.stringify(out) + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
	});

/** Every attribute value in the page: the token must not be in one. */
const attributes = (page: Page) =>
	page.evaluate(() => Array.from(document.querySelectorAll('*')).flatMap((el) => Array.from(el.attributes, (a) => a.value)).join('\n'));

const shareButton = (page: Page) => page.getByRole('button', { name: 'Share this ride', exact: true });

test('a link minted on the ride screen shows the ride to a signed-out viewer, and a revoke made offline ends it once sent', async ({
	browser
}) => {
	test.setTimeout(180_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await fakeSensors(context, FAKES);
	const page = await context.newPage();
	await signIn(page, rider);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();

	// Offline the action is disabled, with its sentence.
	await context.setOffline(true);
	await expect(shareButton(page)).toBeDisabled();
	await expect(page.getByText('Sharing needs the phone online.')).toBeVisible();
	await context.setOffline(false);
	await expect(shareButton(page)).toBeEnabled();

	// The sheet says what a viewer will see, with and without location.
	await expect(page.getByText(`your name, ${rider.username}, and the figures. No track and no position.`)).toBeVisible();
	await page.getByRole('radio', { name: 'Figures and the track on a map' }).check();
	const privacy = page.locator('[data-share-privacy]');
	await expect(privacy).toContainText('trails you by the end distance');
	await expect(privacy).toContainText("The map's tile provider learns the viewer's address and roughly where the ride is.");
	await shareButton(page).click();

	// The link, shown once.
	const shown = page.locator('[data-share-link]');
	await expect(shown).toHaveText(LINK);
	const link = (await shown.textContent())!;
	const token = LINK.exec(link)![1];
	await expect(page.getByRole('button', { name: /^(Share|Copy) link$/ })).toBeVisible();
	expect(await attributes(page)).not.toContain(token);
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(shown).toHaveCount(0);
	await expect(page.getByText(/^With location, ends \d\d:\d\d$/)).toBeVisible();
	expect(await deviceDump(page)).not.toContain(token);

	// A second, signed-out context follows the ride from the snapshots the ride screen posts.
	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await stubTiles(watch);
	const res = await watch.goto(new URL(link).pathname + new URL(link).search);
	expect(res?.status()).toBe(200);
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}'s ride` })).toBeVisible();
	await expect(watch.getByText(/^updated \d+ seconds ago$/)).toBeVisible({ timeout: 15_000 });
	await expect(watch.getByText(/^140 bpm$/)).toBeVisible({ timeout: 15_000 });
	await expect(watch.getByText(/^90 rpm$/)).toBeVisible();
	await expect(watch.getByText(/^200 W$/)).toBeVisible();
	expect(await watch.content()).not.toContain(token);
	expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);

	// Revoked offline: queued, said so, and the link still answers until it is sent.
	await context.setOffline(true);
	await page.getByRole('button', { name: 'Revoke', exact: true }).click();
	await expect(page.getByText("Will be revoked when you're back online")).toBeVisible();
	expect((await viewer.request.get(`/share?t=${token}`)).status()).toBe(200);
	await context.setOffline(false);
	await expect.poll(async () => (await viewer.request.get(`/share?t=${token}`)).status(), { timeout: 30_000 }).toBe(404);
	await expect(page.getByText("Will be revoked when you're back online")).toHaveCount(0);
	await expect(page.getByText(/^With location, ends/)).toHaveCount(0);
	// The page that was open follows: its next refresh gets the 404.
	await expect(watch.getByRole('heading', { level: 1, name: 'This link has ended' })).toBeVisible({ timeout: 15_000 });

	// Every link that cannot be shown gets the same 404: revoked, unknown, malformed, missing; as the page and as the
	// JSON its refresh asks for.
	for (const accept of ['text/html', 'application/json']) {
		const bodies = await Promise.all(
			[`/share?t=${token}`, `/share?t=${randomBytes(32).toString('base64url')}`, '/share?t=short', '/share'].map(
				async (path) => {
					const r = await viewer.request.get(path, { headers: { accept } });
					expect(r.status(), path).toBe(404);
					expect(r.headers()['x-robots-tag']).toBe('noindex');
					expect(r.headers()['content-type']).toContain(accept);
					return r.text();
				}
			)
		);
		for (const b of bodies) expect(b).toBe(bodies[0]);
		expect(bodies[0]).not.toContain(token);
	}

	// Finishing tells the server at once: a live link shows the ride has finished.
	await shareButton(page).click();
	const second = LINK.exec((await shown.textContent())!)![1];
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await watch.goto(`/share?t=${second}`);
	await expect(watch.getByText(/^updated \d+ seconds ago$/)).toBeVisible();
	await expect(watch.getByText('The ride has finished.')).toHaveCount(0);
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Ride' })).toBeVisible();
	// The viewer's own refresh picks it up.
	await expect(watch.getByText('The ride has finished.')).toBeVisible({ timeout: 15_000 });

	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
	await context.close();
});

/** A route ride recording on the server with one chunk of 60 fixes heading north, ~33 m apart, and a live link. */
async function sharedRouteRide(request: APIRequestContext, withLocation: boolean) {
	const ride = {
		id: id(),
		kind: 'RIDE_KIND_ROUTE',
		started_at: new Date(Date.now() - 120_000).toISOString(),
		name: '',
		settings: { wheel_mm: WHEEL_MM, zone_floors: [95, 114, 133, 152, 171] }
	};
	const samples = [...Array(60).keys()].map((i) => ({ t_ms: i * 1000, lat: 51.5 + i * 0.0003, lon: -0.12, accuracy: 5, speed: 8, distance: i * 33 }));
	await upload(request, [
		{ method: 'CreateRide', body: ride },
		{ method: 'AppendRideChunk', body: { ride_id: ride.id, seq: 0, samples } }
	]);
	const mint = await request.post('/api/shares', { headers: { origin }, data: { ride, with_location: withLocation } });
	expect(mint.status()).toBe(200);
	const { token } = (await mint.json()) as { token: string };
	const live = await request.post('/api/live', {
		headers: { origin },
		data: { ride_id: ride.id, snapshot: { ride_time_s: 61, distance_m: 1950, speed: 8, hr: 150, t_ms: 61000, lat: 51.52, lon: -0.12, accuracy: 5 } }
	});
	expect(live.status()).toBe(204);
	return { token, rideId: ride.id, publishedAt: Date.now() };
}

const publish = (request: APIRequestContext, rideId: string, hr: number) =>
	request.post('/api/live', { headers: { origin }, data: { ride_id: rideId, snapshot: { ride_time_s: 70, distance_m: 2000, speed: 8, hr, t_ms: 70000 } } });

test('with location, the viewer gets the visible track on the stubbed map, and the tile server only the origin', async ({
	browser,
	page
}) => {
	test.setTimeout(60_000);
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, true);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	const seen = await stubTiles(watch);
	const res = await watch.goto(`/share?t=${token}`);
	expect(res?.status()).toBe(200);
	const headers = res!.headers();
	expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
	expect(headers['x-robots-tag']).toBe('noindex');
	// No Refresh header: it would reload pages that run JavaScript too.
	expect(headers['refresh']).toBeUndefined();
	expect(headers['cache-control']).toBe('no-store');

	const map = watch.getByRole('region', { name: 'Map of the ride' });
	await expect(map).toBeVisible();
	await expect(watch.getByRole('img', { name: 'Track of the ride, north up' })).toHaveCount(0);
	// One run of the track and one mark, the rider, on its last point: the start is hidden, so it has no mark.
	await expect(map.locator('.leaflet-overlay-pane path')).toHaveCount(2);
	await expect(map.getByRole('link', { name: 'OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	await expect.poll(() => seen.length).toBeGreaterThan(0);
	for (const r of seen) {
		expect(await r.headerValue('referer')).toBe(`${origin}/`);
		expect(r.url()).not.toContain(token);
	}
	expect(await attributes(watch)).not.toContain(token);
	// The 5 s refresh redraws the track on the same map: it is not built again.
	await map.evaluate((el) => ((el.querySelector('.leaflet-map-pane') as HTMLElement).dataset.kept = 'yes'));
	await watch.waitForResponse((r) => r.url().startsWith(`${origin}/share?t=`) && !r.request().isNavigationRequest(), { timeout: 10_000 });
	await expect(map.locator('.leaflet-overlay-pane path')).toHaveCount(2);
	expect(await map.evaluate((el) => (el.querySelector('.leaflet-map-pane') as HTMLElement).dataset.kept)).toBe('yes');

	// With JavaScript the page is never reloaded whole (the 15 s refresh is for pages without it): 20 s, one navigation.
	let navigations = 0;
	watch.on('framenavigated', (f) => {
		if (f === watch.mainFrame()) navigations++;
	});
	await watch.waitForTimeout(20_000);
	expect(navigations).toBe(0);
	await expect(map).toBeVisible();
	expect(await map.evaluate((el) => (el.querySelector('.leaflet-map-pane') as HTMLElement).dataset.kept)).toBe('yes');

	// The page's data is reachable without a session too (kit public_paths holds /share exactly).
	const data = await viewer.request.get(`/share/__data.json?t=${token}`, { maxRedirects: 0 });
	expect(data.status()).toBe(200);
	expect(data.headers()['cache-control']).toBe('no-store');
	expect(await data.text()).toContain(rider.username);
	await viewer.close();
});

test('without JavaScript the page renders the figures and the drawn track, and reloads itself by a meta refresh', async ({ browser, page }) => {
	test.setTimeout(60_000);
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, true);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });

	const viewer = await viewerContext(browser, { javaScriptEnabled: false });
	const watch = await viewer.newPage();
	const seen = await stubTiles(watch);
	const res = await watch.goto(`/share?t=${token}`);
	expect(res?.status()).toBe(200);
	expect(res!.headers()['refresh']).toBeUndefined();
	await expect(watch.locator('head meta[http-equiv="refresh"]')).toHaveAttribute('content', '15');
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}'s ride` })).toBeVisible();
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	await expect(watch.getByText(/^updated \d+ seconds ago$/)).toBeVisible();
	await expect(watch.getByRole('img', { name: 'Track of the ride, north up' })).toBeVisible();
	// The meta refresh loads the page again after 15 s, with no script.
	const again = await watch.waitForResponse((r) => r.url().startsWith(`${origin}/share?t=`) && r.request().isNavigationRequest(), { timeout: 20_000 });
	expect(again.status()).toBe(200);
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	expect(seen).toHaveLength(0);
	await viewer.close();
});

test('30 s without a snapshot, the viewer says since when there has been no signal', async ({ browser, page }) => {
	await signIn(page, rider);
	const { token, publishedAt } = await sharedRouteRide(page.request, false);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	// The viewer's clock runs 2 minutes fast: ages are measured on the server's clock, so it fakes no "No signal".
	await watch.clock.install({ time: Date.now() + 120_000 });
	await watch.goto(`/share?t=${token}`);
	const updated = watch.getByText(/^updated \d+ seconds ago$/);
	await expect(updated).toBeVisible();
	expect(Number(/\d+/.exec((await updated.textContent())!)![0])).toBeLessThan(20);
	// Without location there is no track and no map.
	await expect(watch.getByRole('heading', { name: 'Track' })).toHaveCount(0);
	await expect(watch.getByText(/^No signal from the rider/)).toHaveCount(0);
	// 31 s pass for the viewer while its refreshes get no answer (they would bring the server's real clock back).
	await watch.route(
		(url) => url.pathname === '/share',
		(route) => (route.request().isNavigationRequest() ? route.fallback() : route.abort('internetdisconnected'))
	);
	await watch.clock.fastForward(31_000);
	const since = watch.getByText(/^No signal from the rider since \d\d:\d\d$/);
	await expect(since).toBeVisible();
	// The snapshot's time, in the viewer's zone (UTC here); the server keeps it to the second.
	const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
	expect([hhmm(publishedAt - 2000), hhmm(publishedAt)]).toContain((await since.textContent())!.slice(-5));
	await viewer.close();
});

test('the 5 s refresh goes on after a refresh that fails and one answered 500', async ({ browser, page }) => {
	test.setTimeout(60_000);
	await signIn(page, rider);
	const { token, rideId } = await sharedRouteRide(page.request, false);

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await watch.goto(`/share?t=${token}`);
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	// The page's own refreshes (not its navigation): the first fails on the network, the second gets a 500.
	const failures = ['abort', 500];
	let refreshes = 0;
	await watch.route(
		(url) => url.pathname === '/share' || url.pathname === '/share/__data.json',
		async (route) => {
			if (route.request().isNavigationRequest()) return route.fallback();
			refreshes++;
			const next = failures.shift();
			if (next === 'abort') return route.abort('internetdisconnected');
			if (next === 500) return route.fulfill({ status: 500, contentType: 'text/plain', body: 'no' });
			return route.fallback();
		}
	);
	await expect.poll(() => refreshes, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
	expect((await publish(page.request, rideId, 160)).status()).toBe(204);
	await expect(watch.getByText(/^160 bpm$/)).toBeVisible({ timeout: 10_000 });
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}'s ride` })).toBeVisible();
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
});
