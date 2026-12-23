import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, onDevice, seconds, status, workerActive } from './ride';

// Leaving the page during a ride stops its recording: the browser asks first, and a ride gone on with says what it misses.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-leave') });

const rider = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-leave') });
	await makeRider(context, rider, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function openRide(page: Page) {
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await expect(button(page, 'Start')).toBeEnabled();
}

/** Reloads the page, refusing the browser's question if it asks one. True when it asked. */
async function asksBeforeReload(page: Page): Promise<boolean> {
	let asked = false;
	const refuse = (d: { type(): string; dismiss(): Promise<void> }) => {
		asked = d.type() === 'beforeunload';
		void d.dismiss();
	};
	page.on('dialog', refuse);
	await page.evaluate(() => {
		(window as { __same?: boolean }).__same = true;
		location.reload();
	}).catch(() => undefined);
	await page.waitForTimeout(1000);
	page.off('dialog', refuse);
	const same = await page.evaluate(() => (window as { __same?: boolean }).__same === true);
	expect(same).toBe(asked);
	return asked;
}

test('a reload asks while a ride is recording or paused, on every page, and not before or after', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await openRide(page);
	expect(await asksBeforeReload(page)).toBe(false);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	expect(await asksBeforeReload(page)).toBe(true);
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true }).click();
	await expect(heading(page, 'Settings')).toBeVisible();
	expect(await asksBeforeReload(page)).toBe(true);
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ride', exact: true }).click();
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	expect(await asksBeforeReload(page)).toBe(true);

	// The storage alert's own Reload is the way on: nothing asks once the store is lost.
	await page.evaluate(async () => {
		const known = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!;
		await new Promise<void>((resolve, reject) => {
			const open = indexedDB.open(known.name!, known.version! + 1);
			open.onsuccess = () => (open.result.close(), resolve());
			open.onerror = () => reject(open.error);
		});
	});
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'On this phone' }).first().click();
	await expect(page.getByText('This app was updated in another tab.')).toBeVisible();
	expect(await asksBeforeReload(page)).toBe(false);
});

test('a ride gone on with says when nothing was recorded', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await page.clock.install({ time: new Date(2026, 11, 22, 10, 0, 30) });
	await openRide(page);
	await button(page, 'Start').click();
	await seconds(page, 100);
	const { samples } = await onDevice(page);
	expect(samples.length).toBeGreaterThan(90);
	await page.reload();
	await expect(page.getByText('A ride on this phone was not finished')).toBeVisible();
	await page.clock.fastForward(5 * 60_000);
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	const note = page.getByText(/^Not recorded from 10:0[2-3] to 10:0[7-9]\. The time counts, the distance does not\.$/);
	await expect(note).toBeVisible();
	await seconds(page, 5);
	await expect(note).toBeVisible();
});
