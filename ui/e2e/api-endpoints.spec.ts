import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { origin, ownAddress, person, signIn } from './env';

// One rider, made by the administrator (the e2e person holds no ride permission): the endpoints need ride:read,
// ride:write, profile:write and share:write.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('api-endpoints') });

const rider = { username: `e2e-${randomBytes(4).toString('hex')}`, password: randomBytes(16).toString('hex') };
const id = () => randomBytes(16).toString('base64url');
const post = (request: APIRequestContext, path: string, data: unknown, headers: Record<string, string> = { origin }) =>
	request.post(path, { headers, data });

const ride = () => ({
	id: id(),
	kind: 'RIDE_KIND_ROUTE',
	started_at: new Date().toISOString(),
	settings: { wheel_mm: 2105, zone_floors: [95, 114, 133, 152, 171] }
});

type Upload = { method: string; body: unknown };

/** Replays RPCs through the kit's outbox route with the signed-in rider's session; answers each result. */
async function upload(request: APIRequestContext, entries: Upload[]) {
	const { userId } = (await (await request.get('/offline/identity')).json()) as { userId: string };
	const res = await request.post('/offline/outbox', {
		headers: { origin },
		data: {
			v: 1,
			entries: entries.map((e) => ({
				id: id(),
				userId,
				method: `/trackstand.v1.TrackstandService/${e.method}`,
				body: e.body,
				createdAt: new Date().toISOString()
			}))
		}
	});
	expect(res.status()).toBe(200);
	const { results } = (await res.json()) as { results: { result: string; response?: Record<string, string> }[] };
	for (const r of results) expect(r.result).toBe('applied');
	return results.map((r) => r.response ?? {});
}

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('api-endpoints') });
	await makeRider(await context.newPage());
	await context.close();
});

async function makeRider(page: Page) {
	await signIn(page, person);
	await page.goto('/admin/users');
	await page.getByRole('link', { name: 'Add user' }).click();
	const add = page.getByRole('dialog', { name: 'Add user' });
	await add.getByLabel('Username').fill(rider.username);
	await add.getByLabel('Password', { exact: true }).fill(rider.password);
	await add.getByLabel('Repeat the password').fill(rider.password);
	await add.getByRole('checkbox', { name: 'rider', exact: true }).check();
	await add.getByRole('button', { name: 'Add user', exact: true }).click();
	await expect(add).toBeHidden();
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
}

test('signed out, every endpoint answers 401', async ({ request }) => {
	expect((await request.get('/api/profile')).status()).toBe(401);
	expect((await request.get('/api/rides/recent')).status()).toBe(401);
	expect((await request.get(`/api/shares?ride=${id()}`)).status()).toBe(401);
	for (const path of ['/api/shares', '/api/live', '/api/live/end']) {
		expect((await post(request, path, {})).status(), path).toBe(401);
	}
});

test('the administrator holds no ride permission: 403, never the data', async ({ page }) => {
	await signIn(page, person);
	for (const path of ['/api/profile', '/api/rides/recent', `/api/shares?ride=${id()}`]) {
		const res = await page.request.get(path);
		expect(res.status(), path).toBe(403);
		expect(res.headers()['cache-control']).toBe('no-store');
	}
	await page.request.post('/logout', { headers: { origin }, maxRedirects: 0 });
});

test('a rider reads the profile and recent rides, mints a link once, publishes and ends', async ({ page }) => {
	await signIn(page, rider);
	const { request } = page;

	const profile = await request.get('/api/profile');
	expect(profile.status()).toBe(200);
	expect(profile.headers()['cache-control']).toBe('no-store');
	const body = await profile.json();
	expect(body.wheel_mm).toBe(2105);
	expect('updated_at' in body).toBe(false); // never saved: unset, as the API answers it

	const [saved] = await upload(request, [{ method: 'SaveProfile', body: { profile: { ...body, wheel_mm: 2200, wheel_confirmed: true } } }]);
	const after = await (await request.get('/api/profile')).json();
	expect(after.wheel_mm).toBe(2200);
	expect(Date.parse(after.updated_at)).toBe(Date.parse(saved.updatedAt));

	const recent = await request.get('/api/rides/recent');
	expect(recent.status()).toBe(200);
	expect(recent.headers()['cache-control']).toBe('no-store');
	expect(await recent.json()).toEqual({});

	// Summaries only: a ride still recording is left out, a finished one is in.
	const recording = ride();
	const finished = ride();
	await upload(request, [
		{ method: 'CreateRide', body: recording },
		{ method: 'CreateRide', body: finished },
		{ method: 'FinishRide', body: { ride_id: finished.id, chunk_count: 0, ended_at: new Date().toISOString() } }
	]);
	const listed = ((await (await request.get('/api/rides/recent')).json()) as { rides: { id: string }[] }).rides;
	expect(listed.map((r) => r.id)).toEqual([finished.id]);

	const minted = ride();
	const mint = await post(request, '/api/shares', { ride: minted, with_location: true });
	expect(mint.status()).toBe(200);
	expect(mint.headers()['cache-control']).toBe('no-store');
	const share = (await mint.json()) as { share_id: string; token: string; expires_at: string };
	expect(Object.keys(share).sort()).toEqual(['expires_at', 'share_id', 'token']);
	expect(share.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
	expect(Date.parse(share.expires_at)).toBeGreaterThan(Date.now());

	// A second mint is a second link: the token is not repeated.
	const again = await post(request, '/api/shares', { ride: minted, with_location: true });
	expect(again.status()).toBe(200);
	const second = (await again.json()) as { share_id: string; token: string };
	expect(second.token).not.toBe(share.token);

	// The ride's links, and nothing that opens one.
	const links = await request.get(`/api/shares?ride=${minted.id}`);
	expect(links.status()).toBe(200);
	expect(links.headers()['cache-control']).toBe('no-store');
	const { shares } = (await links.json()) as { shares: Record<string, unknown>[] };
	expect(shares.map((s) => s.share_id).sort()).toEqual([share.share_id, second.share_id].sort());
	for (const s of shares) expect(Object.keys(s).sort()).toEqual(['created_at', 'expires_at', 'share_id', 'with_location']);
	expect((await request.get('/api/shares?ride=short')).status()).toBe(404);

	const live = await post(request, '/api/live', {
		ride_id: minted.id,
		snapshot: { ride_time_s: 12, distance_m: 80, speed: 6.5, hr: 120, t_ms: 12000, accuracy: 5 }
	});
	expect(live.status()).toBe(204);
	expect(live.headers()['cache-control']).toBe('no-store');
	const end = await post(request, '/api/live/end', { ride_id: minted.id });
	expect(end.status()).toBe(204);

	// Ending the session on the server (the cookie is re-set by a sliding session, so clearing it proves nothing).
	await request.post('/logout', { headers: { origin }, maxRedirects: 0 });
	expect((await request.get('/api/profile')).status()).toBe(401);
});

test('a body the schema does not describe is 400, and an error answer is not cached', async ({ page }) => {
	await signIn(page, rider);
	const { request } = page;
	const unknown = await post(request, '/api/live/end', { ride_id: id(), extra: 1 });
	expect(unknown.status()).toBe(400);
	expect(unknown.headers()['cache-control']).toBe('no-store');
	expect((await post(request, '/api/live/end', 'not json{')).status()).toBe(400);
	expect((await post(request, '/api/live/end', { ride_id: 'short' })).status()).toBe(400);
	const unknownRide = await post(request, '/api/live/end', { ride_id: id() });
	expect(unknownRide.status()).toBe(404);
	// The token is not in an error answer.
	const bad = await post(request, '/api/shares', { ride: { id: 'short' } });
	expect(bad.status()).toBe(400);
	expect(await bad.json()).toEqual({ message: 'The request is not valid' });
});

test('a POST from another origin is refused', async ({ page }) => {
	await signIn(page, rider);
	const res = await post(page.request, '/api/live/end', { ride_id: id() }, { origin: 'https://evil.example' });
	expect(res.status()).toBe(400);
	expect(await res.text()).toBe('Bad origin');
	const noOrigin = await post(page.request, '/api/live/end', { ride_id: id() }, {});
	expect(noOrigin.status()).toBe(400);
});
