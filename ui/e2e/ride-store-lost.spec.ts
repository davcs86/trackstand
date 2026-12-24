import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, freeStore, holdStore, makeRider, newRider, onDevice, seconds, signOut, status, workerActive } from './ride';

// Review Focus 1: the local store dies mid-ride. A second person signs in in another tab of the same browser while the
// first tab, which cannot reach /offline/identity, is recording; its next upload is refused as another person's.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-store-lost') });

const first = newRider();
const second = newRider();
const third = newRider();
const fourth = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-store-lost') });
	await makeRider(context, first, true);
	await makeRider(context, second, true);
	await makeRider(context, third, true);
	await makeRider(context, fourth, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });

test('a ride whose upload is refused as another person\'s stops, and is offered back to its rider', async ({
	page,
	context
}) => {
	await fakeSensors(context, { wheelRevsPerS: 4, hr: 130 });
	await page.clock.install();
	await signIn(page, first);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible();
	const { userId: firstId } = (await (await page.request.get('/offline/identity')).json()) as { userId: string };
	// The kit's limit: a tab that cannot ask who is signed in keeps writing as the person it knew.
	await page.route('**/offline/identity', (route) => route.abort('failed'));
	await seconds(page, 10);

	const other = await context.newPage();
	await signOut(other.request);
	await signIn(other, second);
	await expect(status(other, 'Synced')).toBeVisible();
	const { userId: secondId } = (await (await other.request.get('/offline/identity')).json()) as { userId: string };

	// The first chunk is sealed at 60 samples and uploaded under the second person's session: refused (wrong_user).
	const refused = page.waitForResponse((r) => r.url().endsWith('/offline/outbox') && r.status() === 409);
	await seconds(page, 55);
	await refused;
	const kept = (await onDevice(page, firstId)).samples.length;
	expect(kept).toBeGreaterThanOrEqual(60);

	// Never a screen that looks like recording, and nothing written after the refusal. The kit's (offline) layout
	// leaves the first person's store and, with no identity it may use, draws its own page in place of the ride
	// screen: its "Someone else is signed in on this device." alert is not shown in the (offline) group (kit v1.5.0).
	await seconds(page, 3);
	await expect(heading(page, 'Recording')).toBeHidden();
	await expect(heading(page, 'Sign in needs a connection')).toBeVisible();
	expect((await onDevice(page, firstId)).samples.length).toBe(kept);
	// Nothing of the first rider's ride reached the second person's database.
	const theirs = await onDevice(other, secondId);
	expect(theirs.rides).toEqual([]);
	expect(theirs.samples).toEqual([]);

	// The first rider signs in again: the ride is offered back with every sample written before.
	await page.unroute('**/offline/identity');
	await signOut(other.request);
	await other.close();
	await signIn(page, first);
	await page.goto('/ride');
	await expect(page.getByText('A ride on this phone was not finished')).toBeVisible();
	const held = await onDevice(page, firstId);
	expect(held.samples.map((s) => s.i).sort((a, b) => a - b)).toEqual([...Array(kept).keys()]);
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
});

type Held = { watching: number; cleared: number; locks: number; released: number };

/** A geolocation and a wake lock that count what the page holds, every page of context. */
async function countHeld(context: BrowserContext) {
	await context.addInitScript(() => {
		const held = { watching: 0, cleared: 0, locks: 0, released: 0 };
		(window as { __held?: unknown }).__held = held;
		Object.defineProperty(navigator, 'geolocation', {
			value: {
				watchPosition: () => ++held.watching,
				clearWatch: () => void held.cleared++,
				getCurrentPosition: () => undefined
			}
		});
		Object.defineProperty(navigator, 'wakeLock', {
			value: {
				request: async () => {
					held.locks++;
					const sentinel = {
						released: false,
						release: async () => {
							sentinel.released = true;
							held.released++;
						},
						addEventListener: () => undefined,
						removeEventListener: () => undefined
					};
					return sentinel;
				}
			}
		});
	});
}

const held = (page: Page) => page.evaluate(() => (window as unknown as { __held: Held }).__held);

test('a paused ride whose store is left lets go of GPS and the wake lock', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4, hr: 130 });
	await countHeld(context);
	await page.clock.install();
	await signIn(page, third);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible();
	await page.route('**/offline/identity', (route) => route.abort('failed'));
	await seconds(page, 10);
	expect(await held(page)).toMatchObject({ watching: 1, cleared: 0, locks: 1, released: 0 });

	const other = await context.newPage();
	await signOut(other.request);
	await signIn(other, fourth);
	await expect(status(other, 'Synced')).toBeVisible();

	// Pausing seals a chunk; its upload goes under the fourth person's session and is refused, and the kit leaves the
	// store. A paused recorder writes nothing more, so only the store being left can tell it.
	const refused = page.waitForResponse((r) => r.url().endsWith('/offline/outbox') && r.status() === 409);
	await page.getByRole('button', { name: 'Pause', exact: true }).click();
	await refused;
	await expect(heading(page, 'Sign in needs a connection')).toBeVisible();
	await expect.poll(() => held(page)).toMatchObject({ cleared: 1, released: 1 });
	await signOut(other.request);
	await other.close();
});

/** The next read of the profile kept on this phone fails, as a browser's storage does now and then. */
const refuseProfileOnce = (page: Page) =>
	page.evaluate(() => {
		const get = IDBObjectStore.prototype.get;
		IDBObjectStore.prototype.get = function (...args: Parameters<typeof get>) {
			if (this.name !== 'profile') return get.apply(this, args);
			IDBObjectStore.prototype.get = get;
			throw new DOMException('Internal error.', 'UnknownError');
		};
	});

test('settings that cannot be read are called that, and the ride goes on', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, first);
	await workerActive(page);
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
	await nav.getByRole('link', { name: 'History', exact: true }).click();
	await expect(heading(page, 'History')).toBeVisible();
	await page.route('**/api/profile', (route) => route.abort('failed'));
	await refuseProfileOnce(page);
	await nav.getByRole('link', { name: 'Ride', exact: true }).click();
	const alert = page.getByRole('main').getByRole('alert');
	await expect(alert.getByText('Couldn’t load your settings.', { exact: true })).toBeVisible();
	await expect(page.getByText('Couldn’t save.')).toHaveCount(0);
	const before = (await onDevice(page)).samples.length;
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(before + 1);
	await finishRide(page);

	// The same on Edit dashboard.
	await refuseProfileOnce(page);
	await page.getByRole('button', { name: 'Start a new ride' }).click();
	await page.getByRole('link', { name: 'Edit dashboard' }).click();
	await expect(heading(page, 'Edit dashboard')).toBeVisible();
	await expect(alert.getByText('Couldn’t load your settings.', { exact: true })).toBeVisible();
	await expect(page.getByText(/Couldn’t save\.|Connect once/)).toHaveCount(0);
	await page.unroute('**/api/profile');

	// On this phone reads its rides.
	await nav.getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
	await page.evaluate(() => {
		const all = IDBObjectStore.prototype.getAll;
		IDBObjectStore.prototype.getAll = function (...args: Parameters<typeof all>) {
			if (this.name !== 'rides' || location.pathname !== '/rides') return all.apply(this, args);
			throw new DOMException('Internal error.', 'UnknownError');
		};
	});
	await nav.getByRole('link', { name: 'On this phone', exact: true }).click();
	await expect(alert.getByText('Couldn’t read the rides on this phone.', { exact: true })).toBeVisible();
	await expect(page.getByText('Couldn’t save.')).toHaveCount(0);
});

test('on a phone the alert that its storage failed stands on the ride, with Reload, while the store does not answer', async ({ page, context }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, second);
	await workerActive(page);
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Settings', exact: true }).click();
	await expect(heading(page, 'Settings')).toBeVisible();
	// One read is refused, and the write with which the recorder then asks its store never ends.
	await page.route('**/api/profile', (route) => route.abort('failed'));
	await refuseProfileOnce(page);
	await holdStore(page, 'rides');
	await page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true }).getByRole('link', { name: 'Ride', exact: true }).click();
	// The ride has the whole window again, over the shell's own alert; it takes no tap at first, and one would fall through.
	await page.getByRole('button', { name: 'Menu', exact: true }).click({ trial: true });
	const why = page.getByText("This device's storage is not available to this app.", { exact: true }).filter({ visible: true });
	const reload = page.getByRole('button', { name: 'Reload', exact: true });
	const onTop = (l: typeof why) =>
		l.evaluateAll((all) =>
			all.some((el) => {
				const box = el.getBoundingClientRect();
				return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
			})
		);
	await expect.poll(() => onTop(why)).toBe(true);
	await expect.poll(() => onTop(reload)).toBe(true);
	for (const name of ['Pause', 'Finish', 'Menu']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });

	// The store answers again: the alert goes, and nothing of the ride is missing.
	await freeStore(page);
	await expect.poll(() => onTop(why)).toBe(false);
	const kept = (await onDevice(page)).samples.map((s) => s.i).sort((a, b) => a - b);
	expect(kept).toEqual([...kept.keys()]);
	await finishRide(page);
});
