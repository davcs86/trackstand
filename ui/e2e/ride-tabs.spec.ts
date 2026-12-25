import { expect, test, type Locator, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, freeStore, hearSpeech, holdStore, leftLongAgo, makeRider, newRider, onDevice, refuseCreateRide, said, status, workerActive } from './ride';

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
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });
const lockName = (page: Page) =>
	page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((l) => l.name!.includes(':ride:')).length);

async function openRide(page: Page) {
	await page.goto('/ride');
	await expect(heading(page, 'Ride')).toBeVisible();
}

/** In the same document: a ride recorded in it goes on. */
const goTo = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true }).click();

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

	// The tab that records it closes: the ride is one left open now.
	await page.close();
	await expect(second.getByText('A ride on this phone was not finished')).toBeVisible();
	await expect(second.getByText(ELSEWHERE)).toHaveCount(0);
	await button(second, 'Resume').click();
	await expect(heading(second, 'Recording')).toBeVisible();

	// And the other way round, until it is finished: then a new ride may start in either tab.
	const third = await context.newPage();
	await openRide(third);
	await offersNothing(third);
	await finishRide(second);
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
	await expect(button(page, 'Start')).toBeEnabled();
	await context.setOffline(true);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await refuseCreateRide(page);
	await context.setOffline(false);
	await expect(status(page, '1 not accepted')).toBeVisible({ timeout: 15_000 });

	const second = await context.newPage();
	await second.goto('/rides');
	const refused = async (state: string) => {
		await expect(second.getByText(`Not uploaded · ${state}`)).toBeVisible();
		await expect(second.getByText(ELSEWHERE)).toBeVisible();
		for (const name of ['Send again', 'Delete from this phone']) await expect(button(second, name)).toHaveCount(0);
	};
	await refused('Recording');
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	await second.reload();
	await refused('Paused');
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();

	// The tab crashes: nobody records the ride, and both are offered.
	const { rides } = await onDevice(second);
	await page.goto('chrome://crash').catch(() => undefined);
	await expect(button(second, 'Send again')).toBeVisible();
	await expect(second.getByText(ELSEWHERE)).toHaveCount(0);
	await leftLongAgo(second);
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

/** Another tab takes the ride lock, and `name` is tapped before this page has looked again. */
const tapTooLate = (page: Page, name: string) =>
	page.evaluate(async (name) => {
		const db = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const w = window as { __unlock?: () => void };
		await new Promise<void>((held) =>
			navigator.locks.request(`trackstand:ride:${db.slice('tk:trackstand:u:'.length)}`, () => {
				held();
				return new Promise<void>((free) => (w.__unlock = free));
			})
		);
		[...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!.click();
	}, name);
const unlock = (page: Page) => page.evaluate(() => (window as { __unlock?: () => void }).__unlock!());

test('Start and Resume refused: the screen says so, and the voice takes back what it said', async ({ page, context }) => {
	await hearSpeech(context);
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await openRide(page);
	await expect(button(page, 'Start')).toBeEnabled();
	await tapTooLate(page, 'Start');
	await expect(page.getByText('Ride not started.')).toBeVisible();
	await expect(page.getByText(ELSEWHERE)).toBeVisible();
	await expect.poll(() => said(page)).toEqual(['Ride started', 'Ride not started']);
	await unlock(page);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(page.getByText('Ride not started.')).toHaveCount(0);

	await leftLongAgo(page);
	await openRide(page);
	await expect(button(page, 'Resume')).toBeEnabled();
	await tapTooLate(page, 'Resume');
	await expect(page.getByText('Ride not resumed.')).toBeVisible();
	await expect.poll(() => said(page)).toEqual(['Ride resumed', 'Ride not resumed']);
	await unlock(page);
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await finishRide(page);
});

test('a ride resumed on the tab that is still sending it again keeps its lock', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await openRide(page);
	await expect(button(page, 'Start')).toBeEnabled();
	await context.setOffline(true);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await refuseCreateRide(page);
	await leftLongAgo(page);
	await page.goto('/rides');
	await context.setOffline(false);
	await expect(button(page, 'Send again')).toBeVisible({ timeout: 15_000 });
	await holdStore(page, '__outbox');
	await button(page, 'Send again').click();
	await expect.poll(() => lockName(page)).toBe(1);
	// Without the server's settings the ride screen opens without the outbox.
	await context.route('**/api/profile', (route) => route.abort());
	await goTo(page, 'Ride');
	await expect(heading(page, 'Ride')).toBeVisible();
	await offersNothing(page);
	// The page is the same one: it still sends.
	expect(await lockName(page)).toBe(1);
	await freeStore(page);
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	const second = await context.newPage();
	await openRide(second);
	await offersNothing(second);
	expect(await lockName(second)).toBe(1);
	await finishRide(page);
});

test('sending another ride again leaves the ride recorded in this tab to this tab', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await openRide(page);
	await expect(button(page, 'Start')).toBeEnabled();
	await context.setOffline(true);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await refuseCreateRide(page);
	await finishRide(page);
	await context.setOffline(false);
	await expect(page.getByText('Not uploaded.')).toBeVisible({ timeout: 15_000 });
	await button(page, 'Start a new ride').click();
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await goTo(page, 'On this phone');
	await button(page.getByRole('listitem').filter({ hasText: 'Not uploaded · Finished' }), 'Send again').click();
	await expect(page.getByText('Not uploaded · Finished')).toHaveCount(0, { timeout: 15_000 });
	await goTo(page, 'Ride');
	await expect(heading(page, 'Recording')).toBeVisible();
	await finishRide(page);
});
