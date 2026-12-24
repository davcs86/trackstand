import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, makeRider, newerWorkerWaits, newRider, onDevice, SAVED, status, workerActive, type Rider } from './ride';

// A ride goes on through a new build of the app and through a store that refuses once: nothing reloads its page unasked.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-update') });

const riders = [newRider(), newRider(), newRider()];

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-update') });
	for (const r of riders) await makeRider(context, r, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const samples = async (page: Page) => (await onDevice(page)).samples.length;

async function ride(page: Page, who: Rider) {
	await signIn(page, who);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await page.evaluate(() => void ((window as { __same?: boolean }).__same = true));
}

const same = (page: Page) => page.evaluate(() => (window as { __same?: boolean }).__same === true);

test.beforeEach(async ({ context }) => fakeSensors(context, { wheelRevsPerS: 4 }));

test('an update waits until the ride is over, and the ride goes on under the sync sheet', async ({ page }) => {
	await ride(page, riders[0]);
	await newerWorkerWaits(page);
	await status(page, /^(Synced|\d+ waiting)$/).click();
	const sheet = page.getByRole('dialog', { name: 'Sync' });
	await expect(sheet.getByText('An update is ready. You can apply it after your ride.', { exact: true })).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Update ready' })).toHaveCount(0);
	const before = await samples(page);
	await expect.poll(() => samples(page)).toBeGreaterThan(before + 1);
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(sheet).toHaveCount(0);
	await expect(heading(page, 'Recording')).toBeVisible();

	// Back closes the sheet, not the ride.
	await page.waitForTimeout(600); // A second click at the same place within half a second is dropped.
	await status(page, /^(Synced|\d+ waiting)$/).click();
	await expect(sheet).toBeVisible();
	await page.goBack();
	await expect(sheet).toHaveCount(0);
	await expect(heading(page, 'Recording')).toBeVisible();
	expect(await same(page)).toBe(true);

	await finishRide(page);
	await status(page, /^(Synced|\d+ waiting)$/).click();
	const update = sheet.getByRole('button', { name: 'Update ready' });
	await expect(update).toBeVisible();
	await Promise.all([page.waitForEvent('load'), update.click()]);
	await expect(heading(page, 'Ride')).toBeVisible();
	expect((await onDevice(page)).rides.map((r) => r.state)).toEqual(['finished']);
});

test('an update applied in another tab leaves the recording one alone, and that ride is finished and sent', async ({ page, context }) => {
	await ride(page, riders[2]);
	const other = await context.newPage();
	await other.goto('/account');
	await newerWorkerWaits(other);
	await status(other, 'Synced').click();
	await Promise.all([other.waitForEvent('load'), button(other, 'Update ready').click()]);
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
		.toContain('?e2e=newer');
	const before = await samples(page);
	await expect.poll(() => samples(page)).toBeGreaterThan(before + 1);
	const nav = page.getByRole('navigation', { name: 'Primary' });
	for (const name of ['History', 'Settings']) {
		await nav.getByRole('link', { name, exact: true }).click();
		await expect(heading(page, name)).toBeVisible();
	}
	await nav.getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	expect(await same(page)).toBe(true);
	await finishRide(page);
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
	await other.close();
});

test('a store that refuses once and then writes again leaves the question before a reload in place', async ({ page }) => {
	await ride(page, riders[1]);
	// The next read of a collection fails as a browser's storage does now and then; the recorder writes on.
	await page.evaluate(() => {
		const all = IDBObjectStore.prototype.getAll;
		IDBObjectStore.prototype.getAll = function () {
			IDBObjectStore.prototype.getAll = all;
			(window as { __refused?: boolean }).__refused = true;
			throw new DOMException('Internal error.', 'UnknownError');
		};
	});
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'On this phone' }).first().click();
	await expect(heading(page, 'On this phone')).toBeVisible();
	await expect.poll(() => page.evaluate(() => (window as { __refused?: boolean }).__refused)).toBe(true);
	const before = await samples(page);
	await expect.poll(() => samples(page)).toBeGreaterThan(before + 1);
	// The kit's alert about a lost store has gone again.
	await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0);

	let asked = '';
	page.once('dialog', (d) => {
		asked = d.type();
		void d.dismiss();
	});
	await page.evaluate(() => location.reload()).catch(() => undefined);
	await expect.poll(() => asked).toBe('beforeunload');
	expect(await same(page)).toBe(true);
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
});

test('Edit dashboard holds an update back while it has edits that are not saved', async ({ page }) => {
	await signIn(page, riders[2]);
	await workerActive(page);
	await page.goto('/dashboard/edit?kind=route');
	await expect(button(page, 'Save')).toBeVisible();
	await newerWorkerWaits(page);
	const sheet = page.getByRole('dialog', { name: 'Sync' });
	const waits = sheet.getByText('An update is ready. You can apply it when you are done here.', { exact: true });
	const update = sheet.getByRole('button', { name: 'Update ready' });
	const look = async () => {
		await page.waitForTimeout(600); // A second click at the same place within half a second is dropped.
		await status(page, /^(Synced|\d+ waiting)$/).click();
		await expect(sheet).toBeVisible();
	};
	const close = async () => {
		await sheet.getByRole('button', { name: 'Done' }).click();
		await expect(sheet).toHaveCount(0);
	};
	await look();
	await expect(update).toBeVisible();
	await close();

	const second = page.getByRole('heading', { level: 2, name: 'Page 2', exact: true });
	await button(page, 'Add page').click();
	await expect(second).toBeVisible();
	await look();
	await expect(waits).toBeVisible();
	await expect(update).toHaveCount(0);
	await close();
	await expect(second).toBeVisible();

	// Back as it was stored, there is nothing to lose; saved neither.
	await button(page, 'Remove page 2').click();
	await look();
	await expect(update).toBeVisible();
	await close();
	await button(page, 'Add page').click();
	await button(page, 'Save').click();
	await expect(page.locator('[data-sonner-toast]').getByText(SAVED)).toBeVisible();
	await look();
	await expect(update).toBeVisible();
});
