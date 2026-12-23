import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, onDevice, refuseCreateRide, status, workerActive } from './ride';

// Two tabs of one browser and one ride: only the tab that records it may finish it, until that tab lets go.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-tabs') });

const rider = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-tabs') });
	await makeRider(context, rider, true);
	await context.close();
});

const ELSEWHERE = 'This ride is being recorded in another tab.';
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const lockName = (page: Page) =>
	page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((l) => l.name!.includes(':ride:')).length);

async function openRide(page: Page) {
	await page.goto('/ride');
	await expect(heading(page, 'Ride')).toBeVisible();
}

async function offersNothing(page: Page) {
	await expect(page.getByText(ELSEWHERE)).toBeVisible();
	for (const name of ['Start', 'Resume', 'Finish it now']) await expect(button(page, name)).toHaveCount(0);
}

test('a second tab offers nothing while the first one records or pauses, and the card once it closes', async ({
	page,
	context
}) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await openRide(page);
	const second = await context.newPage();
	await openRide(second);
	await expect(button(second, 'Start')).toBeEnabled();

	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await offersNothing(second);
	await second.reload();
	await offersNothing(second);
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	await second.waitForTimeout(1500);
	await offersNothing(second);

	// On this phone, with a part the server refused.
	await context.setOffline(true);
	await button(page, 'Resume').click();
	await refuseCreateRide(page);
	await button(page, 'Pause').click();
	await context.setOffline(false);
	await second.goto('/rides');
	await expect(second.getByText('On this phone only · Paused')).toBeVisible();
	await expect(button(second, 'Delete from this phone')).toHaveCount(0);

	// The tab that records it closes: the ride is one left open now.
	await openRide(second);
	await offersNothing(second);
	await page.close();
	await expect(second.getByText('A ride on this phone was not finished')).toBeVisible();
	await expect(second.getByText(ELSEWHERE)).toHaveCount(0);
	await button(second, 'Resume').click();
	await expect(heading(second, 'Recording')).toBeVisible();

	// And the other way round, until it is finished: then a new ride may start in either tab.
	const third = await context.newPage();
	await openRide(third);
	await offersNothing(third);
	await button(second, 'Finish').click();
	await expect(heading(second, 'Ride')).toBeVisible();
	await expect(button(third, 'Start')).toBeEnabled();
	expect(await lockName(third)).toBe(0);
});

test('On this phone keeps Send again and Delete from the ride another tab records', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await openRide(page);
	await context.setOffline(true);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await refuseCreateRide(page);
	await context.setOffline(false);
	await expect(status(page, '1 not accepted')).toBeVisible({ timeout: 15_000 });

	const second = await context.newPage();
	await second.goto('/rides');
	await expect(second.getByText('Not uploaded · Recording')).toBeVisible();
	await expect(second.getByText(ELSEWHERE)).toBeVisible();
	for (const name of ['Send again', 'Delete from this phone']) await expect(button(second, name)).toHaveCount(0);

	// The tab crashes: nobody records the ride, and both are offered.
	const { rides } = await onDevice(second);
	await page.goto('chrome://crash').catch(() => undefined);
	await expect(button(second, 'Send again')).toBeVisible();
	await expect(second.getByText(ELSEWHERE)).toHaveCount(0);
	await openRide(second);
	await expect(second.getByText('A ride on this phone was not finished')).toBeVisible();
	await second.goto('/rides');
	await button(second, 'Delete from this phone').click();
	await second.getByRole('alertdialog').getByRole('button', { name: 'Delete from this phone' }).click();
	await expect(second.getByRole('alertdialog')).toHaveCount(0);
	const left = await onDevice(second);
	expect(left.rides.map((r) => r.id)).not.toContain(rides.find((r) => r.state === 'recording')!.id);
	expect(await lockName(second)).toBe(0);
});

test('a paused ride lets go once this tab\'s storage is lost', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await openRide(page);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	const second = await context.newPage();
	await second.goto('/offline/sync');
	expect(await lockName(second)).toBe(1);
	// Another tab with a newer schema: the browser closes this tab's connection.
	await second.evaluate(async () => {
		const known = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!;
		await new Promise<void>((resolve, reject) => {
			const open = indexedDB.open(known.name!, known.version! + 1);
			open.onsuccess = () => (open.result.close(), resolve());
			open.onerror = () => reject(open.error);
		});
	});
	await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'On this phone' }).first().click();
	await expect(page.getByText('This app was updated in another tab.')).toBeVisible();
	await expect.poll(() => lockName(second)).toBe(0);
});
