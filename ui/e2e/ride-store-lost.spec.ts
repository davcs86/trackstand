import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, onDevice, seconds, signOut, status, workerActive } from './ride';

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
