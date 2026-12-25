import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import {
	fakeSensors,
	finishedRides,
	finishRide,
	keepShare,
	makeRider,
	methodOf,
	newRider,
	onDevice,
	refuseCreateRide,
	signOut,
	SAVED,
	seconds,
	status,
	upload,
	workerActive
} from './ride';
import { viewport, WIDTHS } from './views';

// The ride screen and the rides on this phone (design § 3, § 6): recorded with the network gone, through a reload,
// uploaded once; Start refused without settings, a static ride's until the wheel size is confirmed; a refused upload
// sent again.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-offline') });

const rider = newRider();
const unconfirmed = newRider();
// 4 wheel revolutions a second on the riders' 2000 mm wheel (ride.ts WHEEL_MM): 8 m/s, 28.8 km/h.
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 };

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-offline') });
	await makeRider(context, rider, true);
	await makeRider(context, unconfirmed, false);
	await context.close();
});

test.afterEach(async ({ context }) => context.setOffline(false));

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const start = (page: Page) => page.getByRole('button', { name: 'Start', exact: true });

/** Signs in and opens /ride online once, so the worker is active and the profile is kept on this phone. */
async function openRide(page: Page, who = rider) {
	await signIn(page, who);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await expect(heading(page, 'Ride')).toBeVisible();
	await expect(start(page)).toBeVisible();
}

test('the production build leaves the test fakes out; the e2e build has them', async () => {
	test.setTimeout(120_000);
	const grep = (dir: string) =>
		readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
			(f) => /\.(js|html)$/.test(f) && readFileSync(join(dir, f), 'utf8').includes('__trackstandFakes')
		);
	// This run's build (pnpm test:e2e sets VITE_TRACKSTAND_E2E=1): the hook is there.
	expect(grep('build').length, 'run through pnpm test:e2e, which builds with VITE_TRACKSTAND_E2E=1').toBeGreaterThan(0);
	// The image's build, `pnpm build` with nothing set, from a copy of the sources.
	const copy = mkdtempSync(join(tmpdir(), 'trackstand-prod-'));
	try {
		for (const f of ['src', 'static', 'package.json', 'tsconfig.json', 'vite.config.ts'])
			cpSync(f, join(copy, f), { recursive: true });
		symlinkSync(join(process.cwd(), 'node_modules'), join(copy, 'node_modules'), 'dir');
		const env = { ...process.env };
		delete env.VITE_TRACKSTAND_E2E;
		execFileSync(join(copy, 'node_modules/.bin/vite'), ['build'], { cwd: copy, env, stdio: 'pipe' });
		expect(readdirSync(join(copy, 'build', 'client')).length).toBeGreaterThan(0);
		expect(grep(join(copy, 'build'))).toEqual([]);
	} finally {
		rmSync(copy, { recursive: true, force: true });
	}
});

test('Start is refused without settings fetched on this phone', async ({
	page,
	context
}) => {
	// Home is /ride, which fetches the settings: this sign-in leads elsewhere.
	await page.goto('/login?next=%2Faccount');
	await page.getByLabel('Username').fill(rider.username);
	await page.getByLabel('Password').fill(rider.password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await context.setOffline(true);
	const res = await page.goto('/ride');
	expect(res?.fromServiceWorker()).toBe(true);
	await expect(page.getByText('Connect once to load your settings.')).toBeVisible();
	await expect(start(page)).toBeDisabled();
	await context.setOffline(false);
	await page.reload();
	await expect(start(page)).toBeEnabled();
	await expect(page.getByText('Connect once to load your settings.')).toBeHidden();
	// No sensor is added yet in a build without the fakes' config.
	await expect(page.getByText('No sensors yet')).toBeVisible();
});

test('a new rider starts a route ride at once, on GPS alone', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await openRide(page, unconfirmed);
	const question = page.getByRole('heading', { name: 'Wheel 2105 mm (700×25C)', exact: true });
	await expect(question).toBeVisible();
	await expect(start(page)).toBeDisabled();

	await page.getByRole('radio', { name: /^Route/ }).check();
	await expect(question).toBeHidden();
	await expect(page.getByRole('link', { name: 'confirm your wheel size' })).toHaveAttribute('href', '/settings#wheel');
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(page.getByText('Speed and distance come from GPS on this ride: your wheel size was not confirmed when it started.')).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(3);
	const route = await onDevice(page);
	expect(route.rides[0].gpsOnly).toBe(true);
	// No GPS here, and a wheel that turns: nothing is better than a wrong distance.
	expect(route.samples.filter((s) => s.sample.distance !== undefined)).toEqual([]);
	await finishRide(page);
});

const profileOf = async (page: Page) =>
	(await (await page.request.get('/api/profile')).json()) as { wheel_mm: number; wheel_confirmed?: boolean; updated_at?: string };

test('a static ride asks for the wheel size, offline too', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await openRide(page, unconfirmed);
	await page.getByRole('radio', { name: /^Static/ }).check();
	await expect(start(page)).toBeDisabled();
	await context.setOffline(true);
	await page.getByRole('button', { name: 'Change', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'Wheel size' });
	const size = sheet.getByLabel('Wheel size (mm)');
	await expect(size).toHaveValue('2105');
	await sheet.getByLabel('Tyre').selectOption('Another size');
	await expect(size).toHaveValue('');
	await size.fill('999');
	await sheet.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(sheet.getByText('Enter a whole number from 1000 to 3000')).toBeVisible();
	await sheet.getByLabel('Tyre').selectOption('700×28C, 2136 mm');
	await expect(size).toHaveValue('2136');
	await sheet.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(sheet).toBeHidden();
	await expect(start(page)).toBeFocused();
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.filter((s) => (s.sample.distance ?? 0) > 0).length).toBeGreaterThan(1);
	await finishRide(page);
	await context.setOffline(false);
	await expect.poll(async () => (await profileOf(page)).wheel_mm).toBe(2136);
});

test('the wheel size that is there is confirmed with one tap', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await openRide(page, unconfirmed);
	const { updated_at, ...profile } = await profileOf(page);
	await upload(page.request, [{ method: 'SaveProfile', body: { profile: { ...profile, wheel_confirmed: false }, base_updated_at: updated_at } }]);
	await page.reload();
	await page.getByRole('button', { name: 'Use this', exact: true }).click();
	await expect(start(page)).toBeFocused();
	await expect.poll(async () => (await profileOf(page)).wheel_confirmed).toBe(true);
	expect((await profileOf(page)).wheel_mm).toBe(2136);
});

test('a ride recorded offline goes on after a reload, and reaches the server exactly once', async ({
	page,
	context
}) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await expect(page.getByText('Fake speed and cadence: Connected')).toBeVisible();
	await context.setOffline(true);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await seconds(page, 65);
	const before = await onDevice(page);
	expect(before.rides).toHaveLength(1);
	expect(before.rides[0].state).toBe('recording');
	expect(before.entries.map(methodOf)).toEqual(['CreateRide', 'AppendRideChunk']);
	expect(before.samples.length).toBeGreaterThanOrEqual(64);
	for (const figure of ['28.8', '140', '90', '200']) await expect(page.getByText(figure, { exact: true })).toBeVisible();

	// The page loads again from the worker with the network gone: the ride goes on by itself.
	const res = await page.reload();
	expect(res?.fromServiceWorker()).toBe(true);
	await expect(heading(page, 'Recording')).toBeVisible();
	await seconds(page, 30);
	await finishRide(page);
	await expect(page.getByText(SAVED)).toBeVisible();

	const held = await onDevice(page);
	const ride = held.rides[0];
	expect(ride.state).toBe('finished');
	expect(ride.chunkCount).toBe(2);
	expect(held.entries.map(methodOf)).toEqual(['CreateRide', 'AppendRideChunk', 'AppendRideChunk', 'FinishRide']);
	// Every sample before the reload is kept, then one gap, then the rest.
	const samples = held.samples.sort((a, b) => a.i - b.i);
	expect(samples.map((s) => s.i)).toEqual(samples.map((_, i) => i));
	expect(samples.slice(0, before.samples.length)).toEqual(
		expect.arrayContaining(before.samples.map((s) => expect.objectContaining({ i: s.i, sample: s.sample })))
	);
	expect(samples.filter((s) => s.sample.gap)).toHaveLength(1);
	const times = samples.map((s) => s.sample.tMs ?? 0);
	expect(times.every((t, i) => i === 0 || t > times[i - 1]), `sample times ${times.join()}`).toBe(true);
	expect(samples.length).toBeGreaterThanOrEqual(94);
	await expect(status(page, 'Offline · 1 waiting')).toBeVisible();

	await context.setOffline(false);
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	const recent = (await (await page.request.get('/api/rides/recent')).json()) as {
		rides: { id: string; summary: { distance_m: number; elapsed_s: number } }[];
	};
	const listed = recent.rides.filter((r) => r.id === ride.id);
	expect(listed).toHaveLength(1);
	// The server's summary from the uploaded chunks is the one the phone computed.
	expect(listed[0].summary.distance_m).toBeCloseTo(ride.summary!.distanceM!, 3);
	expect(listed[0].summary.elapsed_s).toBe(ride.summary!.elapsedS);
	expect(ride.summary!.distanceM!).toBeGreaterThan(90 * 8 - 3 * 8);
	// Applied: the samples are gone, the summary stays and is listed once.
	await expect.poll(async () => (await onDevice(page)).samples).toEqual([]);
	await page.goto('/rides');
	await expect(page.getByText('Every ride on this phone is uploaded.')).toBeVisible();
	await expect(page.getByRole('heading', { level: 3, name: /^Static ride/ })).toHaveCount(1);
});

test('a refused FinishRide shows "Not uploaded", and "Send again" uploads the ride', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await context.setOffline(true);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await seconds(page, 65);
	await finishRide(page);
	await expect(page.getByText(SAVED)).toBeVisible();
	// The first chunk's entry is lost (discarded on another screen, say): FinishRide names a chunk the server lacks.
	await page.evaluate(async () => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('__outbox', 'readwrite');
			const cursor = tx.objectStore('__outbox').openCursor();
			let done = false;
			cursor.onsuccess = () => {
				const c = cursor.result;
				if (!c || done) return;
				if ((c.value as { method: string }).method.endsWith('/AppendRideChunk')) {
					c.delete();
					done = true;
				} else c.continue();
			};
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});
	await context.setOffline(false);
	await expect(status(page, '1 not accepted')).toBeVisible({ timeout: 15_000 });
	await status(page, '1 not accepted').click();
	await expect(page.getByRole('dialog', { name: 'Sync' })).toContainText(
		'This couldn’t be saved to your account: A part of this ride has not arrived. It’s kept here until you discard it.'
	);

	await page.goto('/rides');
	await expect(page.getByText(/^Not uploaded ·/)).toBeVisible();
	await page.getByRole('button', { name: 'Send again' }).click();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByText('Every ride on this phone is uploaded.')).toBeVisible();
	const { rides } = await onDevice(page);
	const recent = (await (await page.request.get('/api/rides/recent')).json()) as { rides: { id: string }[] };
	expect(recent.rides.filter((r) => r.id === rides[0].id)).toHaveLength(1);
});

test('"Delete from this phone" asks first, then removes the ride, its entries and its links', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await context.setOffline(true);
	await start(page).click();
	await seconds(page, 3);
	await finishRide(page);
	await expect(page.getByText(SAVED)).toBeVisible();
	const rideId = (await onDevice(page)).rides.find((r) => r.state === 'finished')!.id;
	await keepShare(page, { id: 'share-of-deleted', rideId, withLocation: true, expiresAt: Date.now() + 3600_000 });
	await keepShare(page, { id: 'share-of-other', rideId: 'other-ride', withLocation: false, expiresAt: Date.now() + 3600_000 });
	await refuseCreateRide(page);
	await context.setOffline(false);
	await expect(status(page, /not accepted$/)).toBeVisible({ timeout: 15_000 });
	await status(page, /not accepted$/).click();
	await expect(page.getByRole('dialog', { name: 'Sync' })).toContainText('This couldn’t be saved to your account: Something in it is not allowed.');
	await page.goto('/rides');
	await page.getByRole('button', { name: 'Delete from this phone' }).click();
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride from this phone?' });
	await ask.getByRole('button', { name: 'Delete from this phone' }).click();
	await expect(ask).toBeHidden();
	await expect(page.getByText('Every ride on this phone is uploaded.')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible();
	const held = await onDevice(page);
	// The rides listed are the server's summaries of this rider's earlier rides; the deleted one is not among them.
	expect(held.rides.map((r) => r.id)).not.toContain(rideId);
	expect(held.samples).toEqual([]);
	expect(held.entries).toEqual([]);
	expect(held.shares.map((r) => r.id)).toEqual(['share-of-other']);
});

test('the phone keeps the 20 newest summaries the server lists', async ({ page }) => {
	await openRide(page);
	await finishedRides(page.request, 20);
	const finished = async () => (await onDevice(page)).rides.filter((r) => r.state === 'finished').length;
	await page.goto('/rides');
	await expect(page.getByRole('heading', { level: 3, name: /^Static ride/ })).toHaveCount(20);
	await expect.poll(finished).toBe(20);
	// Five newer rides: the phone adds them and lets the five oldest summaries go.
	await finishedRides(page.request, 5);
	await page.reload();
	await expect(page.getByRole('heading', { level: 3, name: /^Static ride/ })).toHaveCount(20);
	await expect.poll(finished).toBe(20);
});

test('the ride being recorded offers neither "Send again" nor "Delete from this phone"', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await context.setOffline(true);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await refuseCreateRide(page);
	await context.setOffline(false);
	await expect(status(page, '1 not accepted')).toBeVisible({ timeout: 15_000 });
	// In-app navigation: the recorder goes on while the list is shown.
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'On this phone' }).click();
	await expect(heading(page, 'On this phone')).toBeVisible();
	await expect(page.getByText(/^Not uploaded ·/)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Finish this ride first' })).toHaveAttribute('href', '/ride');
	await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Delete from this phone' })).toHaveCount(0);
});

test('"Delete from this phone" drawn before a ride went on by itself leaves the ride alone', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await openRide(page);
	await context.setOffline(true);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);
	await refuseCreateRide(page);
	await context.setOffline(false);
	await expect(status(page, '1 not accepted')).toBeVisible({ timeout: 15_000 });
	// The list is drawn once before the server's rides are asked for, and that answer does not come.
	await page.route('**/api/rides/recent*', () => new Promise(() => undefined));
	await page.goto('/rides');
	await expect(page.getByText('The page was loaded again. Your ride goes on.')).toBeVisible();
	const before = await onDevice(page);
	await page.getByRole('button', { name: 'Delete from this phone' }).click();
	const ask = page.getByRole('alertdialog', { name: 'Delete this ride from this phone?' });
	await ask.getByRole('button', { name: 'Delete from this phone' }).click();
	await expect(ask).toBeHidden();
	const after = await onDevice(page);
	expect(after.rides.map((r) => [r.id, r.state])).toEqual(before.rides.map((r) => [r.id, r.state]));
	expect(after.samples.length).toBeGreaterThanOrEqual(before.samples.length);
	await expect(page.getByRole('link', { name: 'Finish this ride first' })).toBeVisible();
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a session that ends mid-ride defers the sign-in, and the ride goes on recording', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible();
	// A 401 ends the sync: that of the first chunk at 60 s, or that of a question who is signed in, still on its way here.
	const refused = page.waitForResponse((r) => /\/offline\/(outbox|identity)$/.test(r.url()) && r.status() === 401);
	await signOut(page.request);
	await seconds(page, 61);
	await refused;
	// The status is a button: it says so in the sheet, which leads nowhere.
	await page.getByRole('button', { name: 'Sign in to sync' }).click();
	const sheet = page.getByRole('dialog', { name: 'Sync' });
	await expect(sheet.getByText('Sign in after your ride. It’s saved on this phone.', { exact: true })).toBeVisible();
	await expect(page.locator('a[href^="/login"]')).toHaveCount(0);
	const { samples } = await onDevice(page);
	await seconds(page, 2);
	expect((await onDevice(page)).samples.length).toBeGreaterThan(samples.length);
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
});

test('a ride finished once the session has ended, online: its card asks to sign in, not to wait for the signal', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await page.clock.install();
	await openRide(page);
	await start(page).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible();
	await seconds(page, 3);
	await signOut(page.request);
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Finish', exact: true }).click();
	const saved = page.locator('p').filter({ hasText: 'Saved on this phone.' });
	const signInLink = saved.getByRole('link', { name: 'Sign in to sync' });
	await expect(signInLink).toHaveAttribute('href', '/login?next=%2Frides');
	await expect(page.getByText(SAVED)).toHaveCount(0);
	await signInLink.click();
	await page.getByLabel('Username').fill(rider.username);
	await page.getByLabel('Password').fill(rider.password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(heading(page, 'On this phone')).toBeVisible();
	await expect(page.getByText('Every ride on this phone is uploaded.')).toBeVisible({ timeout: 15_000 });
});

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });
		test.beforeEach(async ({ context }) => {
			await context.addCookies([{ name: 'tenantkit_theme', value: theme, url: origin }]);
		});

		for (const width of WIDTHS)
			test(`Ride (start, recording, finished) and On this phone pass axe at ${width} px`, async ({ page, context }) => {
				await fakeSensors(context, FAKES);
				await openRide(page);
				const axe = async (where: string) => {
					await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
					const { violations } = await new AxeBuilder({ page }).analyze();
					expect.soft(violations, where).toEqual([]);
				};
				await page.setViewportSize(viewport(width));
				await page.goto('/ride');
				await expect(start(page)).toBeEnabled();
				await axe('Ride');
				await start(page).click();
				await expect(heading(page, 'Recording')).toBeVisible();
				await expect(page.getByText(/^\d+\.\d$/).first()).toBeVisible();
				await axe('Ride, recording');
				await finishRide(page);
				await axe('Ride, finished');
				await page.goto('/rides');
				await expect(heading(page, 'On this phone')).toBeVisible();
				await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
				await axe('On this phone');
			});
	});
}

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	for (const path of ['/ride', '/rides'])
		test(`${path} says it needs JavaScript, and nothing else`, async ({ page }) => {
			await signIn(page, rider);
			await page.goto(path);
			const notice = page.locator('noscript > p');
			await expect(notice).toBeVisible();
			await expect(notice).toHaveText('This screen needs JavaScript');
			await expect(page.getByRole('heading')).toHaveCount(0);
		});
});
