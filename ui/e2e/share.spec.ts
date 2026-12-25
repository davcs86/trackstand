import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Browser, type Page, type Request } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { bigTextMisfits, fakeSensors, makeRider, newRider, finishRide, underZoom, upload } from './ride';
import { sharedRouteRide } from './share';

// Sharing a ride in progress (design § 9): the sheet on the ride screen mints a link shown once and revokes it through
// the outbox; the ride screen feeds the link; /share shows the ride to anyone with the link, signed out. The tile
// server is never called: every tile request is routed to a stub.
test.describe.configure({ mode: 'serial' });
const HEADERS = ownAddress('share');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 };
const LINK = /^https?:\/\/[^/]+\/share\?t=([A-Za-z0-9_-]{43})$/;
const UPDATED = /^Updated (just now|\d+ seconds ago|\d+ minutes? ago)$/;
const TILES = 'https://tile.openstreetmap.org/**';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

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
const createLink = (page: Page) => page.getByRole('button', { name: 'Create link', exact: true });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Share this ride' });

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

	// Offline the sheet offers no link, with its sentence.
	await shareButton(page).click();
	await context.setOffline(true);
	await expect(createLink(page)).toHaveCount(0);
	await expect(page.getByText('Sharing needs the phone online.')).toBeVisible();
	await context.setOffline(false);
	await expect(createLink(page)).toBeEnabled();

	// The sheet says what a viewer will see, with and without location.
	await expect(page.getByText(`your name, ${rider.username}, and the figures. No track and no position.`)).toBeVisible();
	await page.getByRole('radio', { name: 'Figures and the track on a map' }).check();
	const privacy = page.locator('[data-share-privacy]');
	await expect(privacy).toContainText('the position they see trails you by the end distance or more, up to twice as much.');
	await expect(privacy).toContainText("The map’s tile provider learns the viewer’s address and roughly where the ride is.");
	await createLink(page).click();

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
	await expect(sheet(page)).toHaveCount(0);
	await expect(page.getByText('1 live link', { exact: true })).toBeVisible();
	expect(await deviceDump(page)).not.toContain(token);

	// A second, signed-out context follows the ride from the snapshots the ride screen posts.
	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await stubTiles(watch);
	const res = await watch.goto(new URL(link).pathname + new URL(link).search);
	expect(res?.status()).toBe(200);
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}’s ride` })).toBeVisible();
	await expect(watch.getByText(UPDATED)).toBeVisible({ timeout: 15_000 });
	await expect(watch.getByText(/^140 bpm$/)).toBeVisible({ timeout: 15_000 });
	// The first snapshot goes at once, and a ride of a second has no cadence yet.
	await expect(watch.getByText(/^90 rpm$/)).toBeVisible({ timeout: 15_000 });
	await expect(watch.getByText(/^200 W$/)).toBeVisible();
	expect(await watch.content()).not.toContain(token);
	expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);

	// Revoked offline: queued, said so, and the link still answers until it is sent.
	await shareButton(page).click();
	await expect(sheet(page).getByText(/^Made \d\d:\d\d, with location$/)).toBeVisible();
	await context.setOffline(true);
	await page.getByRole('button', { name: 'Revoke', exact: true }).click();
	await expect(page.getByText("Will be revoked when you’re back online")).toBeVisible();
	expect((await viewer.request.get(`/share?t=${token}`)).status()).toBe(200);
	await context.setOffline(false);
	await expect.poll(async () => (await viewer.request.get(`/share?t=${token}`)).status(), { timeout: 30_000 }).toBe(404);
	await expect(page.getByText("Will be revoked when you’re back online")).toHaveCount(0);
	await expect(page.getByText(/with location$/)).toHaveCount(0);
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
	await createLink(page).click();
	const second = LINK.exec((await shown.textContent())!)![1];
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await watch.goto(`/share?t=${second}`);
	await expect(watch.getByText(UPDATED)).toBeVisible();
	await expect(watch.getByText('The ride has finished.')).toHaveCount(0);
	await finishRide(page);
	await expect(page.getByRole('heading', { level: 1, name: 'Ride' })).toBeVisible();
	// The viewer's own refresh picks it up.
	await expect(watch.getByText('The ride has finished.')).toBeVisible({ timeout: 15_000 });
	// Nothing on the page still reads as live.
	await expect(watch.getByText(/^Route ride, finished \d\d:\d\d$/)).toBeVisible();
	await expect(watch.getByRole('heading', { level: 2, name: 'Ride', exact: true })).toBeVisible();
	await expect(watch.getByText(UPDATED)).toHaveCount(0);
	await expect(watch.getByText('shared while it is ridden')).toHaveCount(0);

	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
	await context.close();
});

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
	// One run of the track and two marks: the rider on its last point, and a circle on the first point of the line shown.
	await expect(map.locator('.track-line')).toHaveCount(1);
	await expect(map.locator('.leaflet-marker-pane .track-end')).toHaveCount(1);
	const [line, circle] = await Promise.all(['.track-line', '.track-start'].map((of) => map.locator(of).getAttribute('d')));
	const [x, y] = /^M(-?\d+) (-?\d+)/.exec(line!)!.slice(1).map(Number);
	expect(circle).toMatch(new RegExp(`^M${x - 7},${y}a7,7 `));
	await expect(watch.getByText('Circle: the first point shown. Square: the rider, shown behind where they are.', { exact: true })).toBeVisible();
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
	await expect(map.locator('.track-line')).toHaveCount(1);
	await expect(map.locator('.track-start')).toHaveCount(1);
	await expect(map.locator('.leaflet-marker-pane .track-end')).toHaveCount(1);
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

test('while a shared line grows it keeps clear of the zoom buttons, and the room for them stays once it is taken', async ({ browser, page }) => {
	test.setTimeout(90_000);
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, true);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	// Points in px at zoom 14, east and south of (51.5, -0.12).
	const PX = 360 / (256 * 2 ** 14);
	let shown: [number, number][] | undefined;
	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await watch.setViewportSize({ width: 390, height: 844 });
	await stubTiles(watch);
	await watch.route('**/share?t=*', async (route) => {
		if (route.request().isNavigationRequest() || !shown) return route.continue();
		const response = await route.fetch();
		const track = shown.map(([x, y]) => ({ lat: 51.5 - y * PX * Math.cos((51.5 * Math.PI) / 180), lon: -0.12 + x * PX, breakBefore: false }));
		await route.fulfill({ response, json: { ...((await response.json()) as object), track } });
	});
	await watch.goto(`/share?t=${token}`);
	const map = watch.getByRole('region', { name: 'Map of the ride' });
	await expect(map).toBeVisible();
	// Both boxes at once: each refresh draws the line anew, and a line that is gone has no box.
	const look = () =>
		map.evaluate((el) => {
			const [line, around] = [el.querySelector('.track-line')!, el].map((e) => e.getBoundingClientRect());
			return { width: line.width, middle: line.x + line.width / 2 - around.x - around.width / 2 };
		});
	const grows = async (track: [number, number][], width: number, middle: number) => {
		shown = track;
		await expect.poll(async () => Math.abs((await look()).width - width), { timeout: 15_000 }).toBeLessThan(8);
		expect(await underZoom(map)).toEqual([]);
		expect(Math.abs((await look()).middle - middle)).toBeLessThan(4);
	};
	// Free of the buttons in the middle of the map; then under them, so beside them at half the size.
	await grows([[100, 0], [300, 200]], 200, 0);
	await grows([[100, 0], [0, 0], [300, 200]], 150, 29);
	// In view: nothing moves. Out of view: free of them in the middle too, but the room stays.
	await grows([[100, 0], [0, 0], [300, 200], [340, 190]], 170, 39);
	await grows([[100, 0], [0, 0], [300, 200], [800, 150]], 200, 29);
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
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}’s ride` })).toBeVisible();
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	await expect(watch.getByText(UPDATED)).toBeVisible();
	const track = watch.getByRole('img', { name: 'Track of the ride, north up' });
	const [, x, y] = /^M([\d.]+) ([\d.]+) L/.exec((await track.locator('path[data-track]').getAttribute('d'))!)!;
	await expect(track.locator('circle')).toHaveCount(1);
	await expect(track.locator(`circle[cx="${x}"][cy="${y}"]`)).toBeVisible();
	await expect(watch.getByText('Circle: the first point shown. Square: the rider, shown behind where they are.', { exact: true })).toBeVisible();
	// The meta refresh loads the page again after 15 s, with no script.
	const again = await watch.waitForResponse((r) => r.url().startsWith(`${origin}/share?t=`) && r.request().isNavigationRequest(), { timeout: 20_000 });
	expect(again.status()).toBe(200);
	await expect(watch.getByText(/^150 bpm$/)).toBeVisible();
	expect(seen).toHaveLength(0);
	await viewer.close();
});

test('a link with location has the distance of its line, and nowhere the whole one', async ({ browser, page }) => {
	test.setTimeout(60_000);
	await signIn(page, rider);
	const SENTENCE = 'The distance is that of the line shown.';
	const { token, rideId } = await sharedRouteRide(page.request, true); // 1950 m, a line due north
	const { token: figuresOnly } = await sharedRouteRide(page.request, false);
	const viewer = await viewerContext(browser);
	const noScript = await viewerContext(browser, { javaScriptEnabled: false });
	const path = `/share?t=${token}`;

	const shows = async (state: string) => {
		const answer = await viewer.request.get(path, { headers: { accept: 'application/json' } });
		const { track } = (await answer.json()) as { track: { lat: number }[] };
		const metres = ((track.at(-1)!.lat - track[0].lat) * Math.PI * 6371008.8) / 180;
		expect(metres, state).toBeGreaterThan(100);
		const bodies = [await answer.text(), await (await viewer.request.get(`/share/__data.json?t=${token}`)).text()];
		for (const context of [viewer, noScript]) {
			const watch = await context.newPage();
			await stubTiles(watch);
			bodies.push(await (await watch.goto(path))!.text());
			await expect(watch.getByText(`${(metres / 1000).toFixed(2)} km`, { exact: true }), state).toBeVisible();
			await expect(watch.getByText(SENTENCE, { exact: true }), state).toBeVisible();
			await expect(watch.getByText(/^150 bpm$/), state).toBeVisible();
			if (context === viewer) expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);
			await watch.close();
		}
		for (const body of bodies) expect(body, state).not.toMatch(/\b1950\b|\b1\.95\b/);
	};
	await shows('live');
	const end = await page.request.post('/api/live/end', { headers: { origin }, data: { ride_id: rideId } });
	expect(end.status()).toBe(204);
	await shows('finished');

	const watch = await viewer.newPage();
	await stubTiles(watch);
	// No line, no distance.
	await watch.goto(path);
	await answers(watch, (view) => ({ ...view, track: [], snapshot: { ...(view.snapshot as object), distanceM: undefined } }));
	await expect(watch.getByText(SENTENCE)).toHaveCount(0, { timeout: 10_000 });
	await expect(watch.getByText('Distance', { exact: true })).toHaveCount(0);
	// The figures only: the whole distance, as before.
	await watch.goto(`/share?t=${figuresOnly}`);
	await expect(watch.getByText('1.95 km', { exact: true })).toBeVisible();
	await expect(watch.getByText(SENTENCE)).toHaveCount(0);

	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
	await noScript.close();
});

/** Rewrites what the page's own refresh is answered. */
const answers = (watch: Page, rewrite: (view: Record<string, unknown>) => Record<string, unknown>) =>
	watch.route(
		(url) => url.pathname === '/share',
		async (route) => {
			if (route.request().isNavigationRequest()) return route.fallback();
			const res = await route.fetch();
			return route.fulfill({ response: res, json: rewrite((await res.json()) as Record<string, unknown>) });
		}
	);

test('without a line to show, a page with location says why, and only for good once the ride is all there', async ({ browser, page }) => {
	test.setTimeout(90_000);
	await signIn(page, rider);
	const YET = 'No part of the track can be shown yet: its start and its end are hidden.';
	const NO_POSITION = 'No position yet. The track appears once the phone has one.';
	const HIDDEN = 'No part of the track can be shown: its start and its end are hidden.';
	const NONE = 'This ride has no track.';
	const viewer = await viewerContext(browser);
	const noScript = await viewerContext(browser, { javaScriptEnabled: false });
	for (const { name, ride, live, complete } of [
		{ name: 'shorter than the two distances', ride: { seconds: 10 }, live: YET, complete: HIDDEN },
		{ name: 'no position sent yet', ride: { fix: 'chunk' as const }, live: NO_POSITION, complete: undefined },
		{ name: 'no fix at all', ride: { fix: 'none' as const }, live: NO_POSITION, complete: NONE }
	]) {
		const { token, rideId } = await sharedRouteRide(page.request, true, ride);
		const says = async (when: string, sentence: string | undefined) => {
			for (const context of [viewer, noScript]) {
				const watch = await context.newPage();
				await stubTiles(watch);
				await watch.goto(`/share?t=${token}`);
				const track = watch.getByRole('region', { name: 'Track' });
				await expect(track, `${name}, ${when}`).toBeVisible();
				await expect.soft(track.getByText(/track/), `${name}, ${when}`).toHaveText(sentence ? [sentence] : []);
				await expect.soft(watch.getByText('The distance is that of the line shown.'), `${name}, ${when}`).toBeVisible({ visible: !sentence });
				if (context === viewer) expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);
				await watch.close();
			}
		};
		await says('live', live);
		expect((await page.request.post('/api/live/end', { headers: { origin }, data: { ride_id: rideId } })).status()).toBe(204);
		await says('finished, the last chunk not known to be there', live);
		await upload(page.request, [{ method: 'FinishRide', body: { ride_id: rideId, chunk_count: 1, ended_at: new Date().toISOString() } }]);
		await says('complete', complete);
	}
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
	await noScript.close();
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
	// Hydrated, so the 5 s refresh runs on this clock.
	await watch.waitForLoadState('networkidle');
	await expect(watch.getByText(/^Updated (just now|1\d seconds ago)$/)).toBeVisible();
	// Without location there is no track and no map.
	await expect(watch.getByRole('heading', { name: 'Track' })).toHaveCount(0);
	await expect(watch.getByText(/^No signal from the rider/)).toHaveCount(0);
	// 31 s pass on the server while the rider sends nothing: its answers go on, and the figures in them get old.
	await answers(watch, (view) => ({ ...view, renderedAt: (view.renderedAt as number) + 31_000 }));
	await watch.clock.fastForward(5_000);
	const since = watch.getByText(/^No signal from the rider since \d\d:\d\d$/);
	await expect(since).toBeVisible();
	// The snapshot's time, in the viewer's zone (UTC here); the server keeps it to the second.
	expect([hhmm(publishedAt - 2000), hhmm(publishedAt)]).toContain((await since.textContent())!.slice(-5));
	// Figures from then are not "Now".
	await expect(watch.getByRole('heading', { level: 2, name: 'Last figures', exact: true })).toBeVisible();
	await expect(watch.getByRole('heading', { name: 'Now', exact: true })).toHaveCount(0);
	await viewer.close();
});

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

test('a paused ride reads as paused, silent or not, and not as a rider without a signal', async ({ browser, page }) => {
	await signIn(page, rider);
	const { token, rideId, publishedAt } = await sharedRouteRide(page.request, false);
	const publishState = async (snapshot: Record<string, unknown>) => {
		const res = await page.request.post('/api/live', { headers: { origin }, data: { ride_id: rideId, snapshot: { ride_time_s: 100, distance_m: 2000, ...snapshot } } });
		expect(res.status()).toBe(204);
	};
	// What a phone goes on sending in a pause: t_ms stands still at the last second recorded, 70 s into the ride.
	await publishState({ t_ms: 70_000, state: 'SNAPSHOT_STATE_PAUSED' });

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await watch.goto(`/share?t=${token}`);
	const notice = watch.getByRole('status');
	// The ride of sharedRouteRide started 120 s before it was minted.
	const paused = hhmm(publishedAt - 50_000);
	const before = hhmm(publishedAt - 55_000);
	await expect(notice).toHaveText(new RegExp(`^Paused since (${paused}|${before})$`));
	await expect(watch.getByText(/^Times are in/)).toHaveCount(0);
	await expect(watch.getByRole('heading', { level: 2, name: 'Last figures', exact: true })).toBeVisible();
	await expect(watch.getByRole('heading', { name: 'Now', exact: true })).toHaveCount(0);
	await expect(watch.getByText('2.00 km', { exact: true })).toBeVisible();
	for (const label of ['Speed', 'Heart rate', 'Cadence', 'Power']) await expect(watch.getByText(label, { exact: true })).toHaveCount(0);
	expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);

	// A locked phone sends nothing more: it is still a pause.
	await answers(watch, (view) => ({ ...view, renderedAt: (view.renderedAt as number) + 31_000 }));
	await expect(notice).toHaveText(/^Paused since \d\d:\d\d\. Last heard from at \d\d:\d\d\.$/, { timeout: 10_000 });
	await expect(watch.getByText(/No signal/)).toHaveCount(0);
	await watch.unrouteAll();

	// Riding on clears it.
	await publishState({ t_ms: 110_000, speed: 8, state: 'SNAPSHOT_STATE_RECORDING' });
	await expect(watch.getByRole('heading', { level: 2, name: 'Now', exact: true })).toBeVisible({ timeout: 10_000 });
	await expect(notice).toHaveCount(0);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
});

test('without JavaScript one line says that the times of the page are in UTC, and only where there is one', async ({ browser, page }) => {
	await signIn(page, rider);
	const { token, rideId } = await sharedRouteRide(page.request, false);
	const viewer = await viewerContext(browser, { javaScriptEnabled: false });
	const watch = await viewer.newPage();
	const zoneLine = watch.getByText(/^Times are in/);
	await watch.goto(`/share?t=${token}`);
	await expect(watch.getByText(UPDATED)).toBeVisible();
	await expect(zoneLine).toHaveCount(0);
	const res = await page.request.post('/api/live', {
		headers: { origin },
		data: { ride_id: rideId, snapshot: { ride_time_s: 70, distance_m: 2000, t_ms: 70_000, state: 'SNAPSHOT_STATE_PAUSED' } }
	});
	expect(res.status()).toBe(204);
	await watch.goto(`/share?t=${token}`);
	await expect(watch.getByRole('status')).toHaveText(/^Paused since \d\d:\d\d$/);
	await expect(zoneLine).toHaveText(['Times are in UTC']);
	await expect(zoneLine).toBeVisible();
	expect((await page.request.post('/api/live/end', { headers: { origin }, data: { ride_id: rideId } })).status()).toBe(204);
	await watch.goto(`/share?t=${token}`);
	await expect(watch.getByText(/^Route ride, finished \d\d:\d\d$/)).toBeVisible();
	await expect(zoneLine).toHaveText(['Times are in UTC']);
	await viewer.close();
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
});

test('text at 200 %: the sheet with the link and the list of links is no wider than the phone', async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await fakeSensors(context, FAKES);
	const page = await context.newPage();
	await signIn(page, rider);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await shareButton(page).click();
	const WARNING = 'Someone who records this page during the whole ride can work out where you start and end. For a ride from or to home, choose Figures only.';
	const warning = sheet(page).getByText(WARNING, { exact: true });
	await expect(page.locator('[data-share-privacy]')).toBeVisible();
	await expect(warning).toHaveCount(0);
	await page.getByRole('radio', { name: 'Figures and the track on a map' }).check();
	await expect(warning).toBeVisible();
	await expect(page.locator('[data-share-privacy] + p')).toHaveText(WARNING);
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		expect.soft(await bigTextMisfits(page, '[role=dialog]'), `before the link, ${width} px`).toEqual([]);
	}
	await createLink(page).click();
	await expect(page.locator('[data-share-link]')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Revoke', exact: true })).toBeVisible();
	for (const width of [320, 360, 390]) {
		await page.setViewportSize({ width, height: 844 });
		expect.soft(await bigTextMisfits(page, '[role=dialog]'), `${width} px`).toEqual([]);
	}
	await page.getByRole('button', { name: 'Done', exact: true }).click();
	await finishRide(page);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await context.close();
});

test('a phone goes on sending in a pause, without what stands still', async ({ browser }) => {
	test.setTimeout(60_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	await fakeSensors(context, FAKES);
	const page = await context.newPage();
	await signIn(page, rider);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await shareButton(page).click();
	await expect(page.locator('[data-share-privacy]')).toContainText('They also see when the ride is paused.');
	await createLink(page).click();
	await page.getByRole('button', { name: 'Done', exact: true }).click();

	const sent = () =>
		page
			.waitForRequest((r) => new URL(r.url()).pathname === '/api/live', { timeout: 15_000 })
			.then((r) => (r.postDataJSON() as { snapshot: Record<string, unknown> }).snapshot);
	expect(await sent()).toMatchObject({ state: 'SNAPSHOT_STATE_RECORDING', hr: 140 });
	await page.getByRole('button', { name: 'Pause', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Paused' })).toBeVisible();
	const [first, second] = [await sent(), await sent()];
	for (const snapshot of [first, second]) {
		expect(snapshot.state).toBe('SNAPSHOT_STATE_PAUSED');
		for (const live of ['speed', 'hr', 'cadence', 'power']) expect(snapshot).not.toHaveProperty(live);
	}
	expect(second.t_ms).toBe(first.t_ms);
	await finishRide(page);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await context.close();
});

test("a viewer who loses the connection is told so, not that the rider went quiet", async ({ browser, page }) => {
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, false);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	await watch.clock.install();
	await watch.goto(`/share?t=${token}`);
	await watch.waitForLoadState('networkidle');
	await expect(watch.getByText(UPDATED)).toBeVisible();
	const quiet = watch.getByText(/^No signal from the rider/);
	const offline = watch.getByText(/^You are offline\. These figures are from \d\d:\d\d\.$/);
	const unreachable = watch.getByText(/^These figures are from \d\d:\d\d\. The page could not be refreshed and tries again\.$/);

	await viewer.setOffline(true);
	await expect(offline).toBeVisible();
	await watch.clock.fastForward(40_000);
	await expect(watch.getByText(/^Updated 4\d seconds ago$/)).toBeVisible();
	await expect(offline).toBeVisible();
	await expect(quiet).toHaveCount(0);
	await watch.clock.fastForward(60_000);
	await expect(watch.getByText('Updated 1 minute ago')).toBeVisible();
	await viewer.setOffline(false);
	await expect(offline).toHaveCount(0);
	// The refresh of coming back has landed: while one is under way the page skips its next.
	await expect(watch.getByText(/^Updated (just now|\d+ seconds ago)$/)).toBeVisible();

	// Online, and the server does not answer: said from the second time on, and it goes on trying.
	let refused = 0;
	const own = (url: URL) => url.pathname === '/share';
	await watch.route(own, (route) => {
		refused++;
		return route.abort('connectionrefused');
	});
	await watch.clock.runFor(5_000);
	await expect.poll(() => refused).toBe(1);
	await expect(unreachable).toHaveCount(0);
	await watch.clock.runFor(30_000);
	await expect(unreachable).toBeVisible();
	await expect(quiet).toHaveCount(0);
	expect((await new AxeBuilder({ page: watch }).analyze()).violations).toEqual([]);
	await watch.unroute(own);
	await watch.clock.runFor(5_000);
	await expect(unreachable).toHaveCount(0);
	await viewer.close();
});

test("a link that can't be shown right now has Try again; one that has ended has none", async ({ browser, page }) => {
	await signIn(page, rider);
	const { token } = await sharedRouteRide(page.request, false);
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });

	const viewer = await viewerContext(browser);
	const watch = await viewer.newPage();
	const tryAgain = watch.getByRole('link', { name: 'Try again', exact: true });
	await watch.goto('/share?t=short');
	await expect(watch.getByRole('heading', { level: 1, name: 'This link has ended' })).toBeVisible();
	await expect(tryAgain).toHaveCount(0);

	await watch.goto(`/share?t=${token}`);
	await expect(watch.getByText(UPDATED)).toBeVisible();
	// The refresh's 404 loads the page again, and that load fails as when the server cannot be reached.
	await watch.route(
		(url) => url.pathname.startsWith('/share'),
		async (route) => {
			if (route.request().isNavigationRequest()) return route.fallback();
			const url = new URL(route.request().url());
			if (!url.pathname.endsWith('__data.json')) return route.fulfill({ status: 404, json: { message: 'no' } });
			url.searchParams.set('t', 'short');
			const ended = await route.fetch({ url: url.href });
			return route.fulfill({ response: ended, body: (await ended.text()).replaceAll('404', '503') });
		}
	);
	await expect(watch.getByRole('heading', { level: 1, name: "The ride can’t be shown right now" })).toBeVisible({ timeout: 15_000 });
	expect(await attributes(watch)).not.toContain(token);
	await watch.unrouteAll();
	await tryAgain.click();
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}’s ride` })).toBeVisible();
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
	await expect(watch.getByRole('heading', { level: 1, name: `${rider.username}’s ride` })).toBeVisible();
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	await viewer.close();
});
