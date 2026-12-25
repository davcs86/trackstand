import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { dropEntries, fakeSensors, finishRide, freeStore, holdStore, leftLongAgo, makeRider, newRider, onDevice, status, workerActive, type Rider } from './ride';

// Sign out while a ride is not finished: it asks, and deletes no ride the rider can still finish.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-sign-out') });

const riders = [...Array(13)].map(newRider);

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-sign-out') });
	for (const r of riders) await makeRider(context, r, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true }).first();
const signOutButton = (page: Page) => page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Sign out' });
const ask = (page: Page) => page.getByRole('alertdialog');
const databases = (page: Page) =>
	page.evaluate(async () => (await indexedDB.databases()).filter((d) => d.name?.startsWith('tk:trackstand:u:')).length);

/** Sign out asks, since the store says nothing: Stay changes nothing, Sign out goes on. */
async function signOutUnread(page: Page) {
	await signOutButton(page).click();
	await expect(ask(page).getByRole('heading', { name: 'Sign out?', exact: true })).toBeVisible({ timeout: 10_000 });
	await expect(ask(page)).toContainText(
		'What is saved on this device can’t be read, so there may be changes that have not been sent to your account yet. They stay on this device.'
	);
	await button(page, 'Stay').click();
	await expect(ask(page)).toHaveCount(0);
	await expect(heading(page, 'Account')).toBeVisible();
	await signOutButton(page).click();
	await ask(page).getByRole('button', { name: 'Sign out', exact: true }).click({ timeout: 10_000 });
	await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
}

/** What stays after a sign-out opens for nobody without a connection. */
async function hidden(page: Page) {
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['recording']);
	await page.context().setOffline(true);
	await page.goto('/ride');
	await expect(heading(page, 'Sign in needs a connection')).toBeVisible();
	await expect(button(page, 'Resume')).toHaveCount(0);
	await page.context().setOffline(false);
}

async function ride(page: Page, who: Rider) {
	await signIn(page, who);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
}

test.beforeEach(async ({ context }) => fakeSensors(context, { wheelRevsPerS: 4 }));

test('a ride open on this page: Sign out asks to finish it first, and leads to it', async ({ page }) => {
	await ride(page, riders[0]);
	await nav(page, 'Settings').click();
	await expect(heading(page, 'Settings')).toBeVisible();
	await signOutButton(page).click();
	await expect(ask(page).getByRole('heading', { name: 'Finish your ride first' })).toBeVisible();
	await expect(ask(page).getByText('This ride is not finished yet. Finish it, then sign out.')).toBeVisible();
	await ask(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(ask(page)).toHaveCount(0);
	await expect(heading(page, 'Settings')).toBeVisible();
	await signOutButton(page).click();
	await ask(page).getByRole('link', { name: 'Go to the ride' }).click();
	await expect(ask(page)).toHaveCount(0);
	await expect(heading(page, 'Recording')).toBeVisible();
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['recording']);

	// Finished: signs out, and the phone's copy goes with it, as before.
	await finishRide(page);
	await expect(heading(page, 'Ride')).toBeVisible();
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await signOutButton(page).click();
	await expect(page).toHaveURL(/\/login/);
	expect(await databases(page)).toBe(0);
});

test('a ride left on this phone: Sign out asks too, and with it in another tab says so', async ({ page, context }) => {
	await ride(page, riders[1]);
	await leftLongAgo(page);
	await page.goto('/account');
	await expect(status(page, 'Synced')).toBeVisible();
	await signOutButton(page).click();
	await expect(ask(page).getByRole('heading', { name: 'Finish your ride first' })).toBeVisible();
	await expect(ask(page).getByText('A ride on this phone was not finished. Finish it, then sign out.')).toBeVisible();
	await ask(page).getByRole('link', { name: 'Go to the ride' }).click();
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();

	const second = await context.newPage();
	await second.goto('/account');
	await expect(status(second, 'Synced')).toBeVisible();
	await signOutButton(second).click();
	await expect(ask(second).getByText('This ride is being recorded in another tab.')).toBeVisible();
	await expect(ask(second).getByRole('button')).toHaveText(['Cancel']);
	await expect(ask(second).getByRole('link')).toHaveCount(0);
	await ask(second).getByRole('button', { name: 'Cancel' }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	expect((await onDevice(second)).rides.map((r) => r.state)).toEqual(['recording']);
});

test('a ride that cannot be read: Sign out says what is deleted, and deletes it when asked to', async ({ page }) => {
	await ride(page, riders[2]);
	await leftLongAgo(page);
	await page.goto('/account');
	await page.evaluate(async () => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('rides', 'readwrite');
			const all = tx.objectStore('rides').getAll();
			all.onsuccess = () => all.result.forEach((r) => tx.objectStore('rides').put({ ...r, settings: { wheelMm: 'wide' } }));
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});
	await expect(status(page, 'Synced')).toBeVisible();
	await signOutButton(page).click();
	await expect(ask(page)).toContainText('This ride can’t be finished.');
	await expect(ask(page)).toContainText('If you sign out, it is deleted from this phone.');
	await ask(page).getByRole('button', { name: 'Cancel' }).click();
	expect((await onDevice(page)).rides).toHaveLength(1);
	await signOutButton(page).click();
	await ask(page).getByRole('button', { name: 'Delete it and sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	expect(await databases(page)).toBe(0);
});

test('a store that refuses to answer: Sign out asks, then keeps what is on the phone and hides it', async ({ page, context }) => {
	await ride(page, riders[3]);
	await leftLongAgo(page);
	await page.goto('/account');
	await expect(status(page, 'Synced')).toBeVisible();
	const second = await context.newPage();
	await second.goto('/offline/sync');
	// A newer schema in another tab closes this tab's connection.
	await second.evaluate(async () => {
		const known = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!;
		await new Promise<void>((resolve, reject) => {
			const open = indexedDB.open(known.name!, known.version! + 1);
			open.onsuccess = () => (open.result.close(), resolve());
			open.onerror = () => reject(open.error);
		});
	});
	await signOutUnread(page);
	await hidden(page);
});

test('a ride whose samples are slow to read: Sign out asks about it all the same', async ({ page }) => {
	await ride(page, riders[4]);
	await leftLongAgo(page);
	await page.goto('/account');
	await expect(status(page, 'Synced')).toBeVisible();
	await holdStore(page, 'samples');
	await signOutButton(page).click();
	await expect(ask(page).getByText('A ride on this phone was not finished. Finish it, then sign out.')).toBeVisible({ timeout: 10_000 });
	await freeStore(page);
	await ask(page).getByRole('link', { name: 'Go to the ride' }).click();
	await expect(button(page, 'Resume')).toBeVisible();
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['recording']);
});

test('a store that never says whether a ride is open: Sign out asks, then deletes nothing and hides it', async ({ page }) => {
	await ride(page, riders[5]);
	await leftLongAgo(page);
	await page.goto('/account');
	await expect(status(page, 'Synced')).toBeVisible();
	await holdStore(page, 'rides');
	await signOutUnread(page);
	await hidden(page);
	await signIn(page, riders[5]);
	await page.goto('/ride');
	await expect(button(page, 'Resume')).toBeVisible();
});

test('a store in which nothing answers: Sign out asks all the same', async ({ page }) => {
	await ride(page, riders[7]);
	await leftLongAgo(page);
	await page.goto('/account');
	await expect(status(page, 'Synced')).toBeVisible();
	await holdStore(page, 'rides', 'samples', '__outbox');
	await signOutUnread(page);
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['recording']);
});

test('a ride open on this page, and a store that has not answered since: Sign out asks all the same', async ({ page }) => {
	await ride(page, riders[8]);
	await holdStore(page, 'rides', 'samples');
	await nav(page, 'Settings').click();
	await expect(heading(page, 'Settings')).toBeVisible();
	await signOutButton(page).click();
	await expect(ask(page).getByRole('heading', { name: 'Finish your ride first' })).toBeVisible();
	await expect(ask(page).getByText('This ride is not finished yet. Finish it, then sign out.')).toBeVisible();
	await freeStore(page);
});

/** Opens Account while another tab keeps these collections busy, so that the page's store has said nothing yet. */
async function accountHeld(page: Page, context: BrowserContext, ...collections: [string, ...string[]]) {
	const second = await context.newPage();
	await second.goto('/offline/sync');
	await expect(second.getByRole('dialog', { name: 'Sync', exact: true })).toBeVisible();
	await holdStore(second, ...collections);
	await page.goto('/account');
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('link', { name: /Synced|waiting|not sent/ })).toHaveCount(0);
	return second;
}

test('a page whose store has not answered yet: Sign out asks, then deletes nothing and hides it', async ({ page, context }) => {
	await ride(page, riders[9]);
	await leftLongAgo(page);
	const second = await accountHeld(page, context, 'rides', 'samples', '__outbox');
	await signOutUnread(page);
	await second.close();
	await hidden(page);
});

test('a page whose store does not open: Sign out asks, then deletes nothing and hides it', async ({ page }) => {
	await ride(page, riders[10]);
	await leftLongAgo(page);
	await page.addInitScript(() => {
		const open = indexedDB.open.bind(indexedDB);
		indexedDB.open = (name, version) => {
			if (name.startsWith('tk:trackstand:u:') && location.pathname === '/account') throw new DOMException('blocked', 'SecurityError');
			return open(name, version);
		};
	});
	await page.goto('/account');
	await page.waitForLoadState('networkidle');
	await signOutUnread(page);
	await hidden(page);
});

test('a finished ride that waits to be sent, on a page whose sync status is not there yet: Sign out asks', async ({ page, context }) => {
	await ride(page, riders[11]);
	await context.setOffline(true);
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);
	await finishRide(page);
	await context.route('**/offline/outbox', (route) => route.abort('failed'));
	await context.setOffline(false);
	const second = await accountHeld(page, context, 'samples', '__outbox');
	await signOutButton(page).click();
	await second.waitForTimeout(500);
	await freeStore(second);
	await expect(ask(page).getByRole('heading', { name: 'Sign out with unsent changes?', exact: true })).toBeVisible({ timeout: 15_000 });
	await button(page, 'Stay').click();
	await expect(heading(page, 'Account')).toBeVisible();
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['finished']);
});

test('nothing to ask about, on a page whose store answers late: Sign out waits, and nothing stays on this phone', async ({ page, context }) => {
	await signIn(page, riders[12]);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	const second = await accountHeld(page, context, 'rides', 'samples');
	await signOutButton(page).click();
	await second.close();
	await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
	expect(await databases(page)).toBe(0);
});

test('a finished ride that nothing would send: On this phone sends it again, and Sign out asks first', async ({ page, context }) => {
	await ride(page, riders[6]);
	await context.setOffline(true);
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);
	await finishRide(page);
	await dropEntries(page);
	await context.setOffline(false);
	await page.goto('/account');
	await expect(status(page, '1 not sent')).toBeVisible();
	await status(page, '1 not sent').click();
	const sync = page.getByRole('dialog', { name: 'Sync' });
	await expect(sync.getByText('A ride on this phone was not uploaded. Send it again or delete it.', { exact: true })).toBeVisible();
	await sync.getByRole('link', { name: 'Go to the ride', exact: true }).click();
	await expect(heading(page, 'On this phone')).toBeVisible();
	await signOutButton(page).click();
	await expect(ask(page).getByRole('heading', { name: 'Send your ride first' })).toBeVisible();
	await expect(ask(page).getByText('A ride on this phone was not uploaded. Send it again or delete it, then sign out.')).toBeVisible();
	await ask(page).getByRole('link', { name: 'Go to the ride' }).click();
	await expect(heading(page, 'On this phone')).toBeVisible();
	await expect(page.getByText(/^Not uploaded · Finished/)).toBeVisible();
	await expect(button(page, 'Delete from this phone')).toBeVisible();
	await button(page, 'Send again').click();
	await expect(page.getByText('Every ride on this phone is uploaded.')).toBeVisible({ timeout: 15_000 });
	await expect(status(page, 'Synced')).toBeVisible();
	const recent = (await (await page.request.get('/api/rides/recent')).json()) as { rides: { id: string }[] };
	expect(recent.rides.map((r) => r.id)).toEqual((await onDevice(page)).rides.map((r) => r.id));
	await signOutButton(page).click();
	await expect(page).toHaveURL(/\/login/);
	expect(await databases(page)).toBe(0);
});
