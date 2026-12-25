import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, hearSpeech, leftLongAgo, makeRider, moveRide, newRider, onDevice, said, seconds, status, workerActive, yesterdayAt } from './ride';

// A page load ends the page that records a ride (design § 3 "Crash, reload, dead battery"): the ride goes on by itself
// while its last second is under five minutes old, in one tab only, and says so. Otherwise the ride screen asks.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-go-on') });

const rider = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-go-on') });
	await makeRider(context, rider, true);
	await context.close();
});

const GOES_ON = 'The page was loaded again. Your ride goes on.';
const ASKS = 'A ride on this phone was not finished';
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const told = (page: Page) => page.getByRole('region', { name: /^Notifications/ }).getByText(GOES_ON, { exact: true });

async function ride(page: Page, context: BrowserContext) {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);
}

const samplesOf = async (page: Page) => (await onDevice(page)).samples.sort((a, b) => a.i - b.i);
/** The ride is recorded on `page`: its samples grow, after one gap. The page that left may have kept a second more than `before`. */
async function goesOn(page: Page, before: number) {
	await expect.poll(async () => (await samplesOf(page)).length).toBeGreaterThan(before + 2);
	const samples = await samplesOf(page);
	expect(samples.map((s) => s.i)).toEqual(samples.map((_, i) => i));
	const gaps = samples.filter((s) => s.sample.gap).map((s) => s.i);
	expect(gaps).toHaveLength(1);
	expect([before, before + 1]).toContain(gaps[0]);
}

test('a reload on the ride screen: the ride goes on without a tap, with its figures, and says so', async ({ page, context }) => {
	await hearSpeech(context);
	await page.clock.install({ time: yesterdayAt(10, 0, 30) });
	await ride(page, context);
	await seconds(page, 60);
	const before = (await samplesOf(page)).length;
	// Away for four minutes: the clock runs while no page of the app is there.
	await page.goto('about:blank');
	await page.clock.fastForward(4 * 60_000);
	await page.goto('/ride');
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(told(page)).toBeVisible();
	await expect(page.getByText(ASKS)).toHaveCount(0);
	await expect(page.getByText(/^Not recorded from 10:0[1-2] to 10:0[5-6]\. The time counts, the distance does not\.$/)).toBeVisible();
	await seconds(page, 3);
	await goesOn(page, before);

	// No browser lets a page speak before a tap: the first one that leaves the ride recording says it.
	expect(await said(page)).toEqual([]);
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	expect(await said(page)).toEqual([]);
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	expect(await said(page)).toEqual(['Ride resumed']);
	await finishRide(page);
	expect(await said(page)).toEqual(['Ride resumed']);
});

test('a page loaded elsewhere in the app: the ride goes on there, and no second tab takes it', async ({ page, context }) => {
	await ride(page, context);
	const before = (await samplesOf(page)).length;
	await page.goto('/settings');
	await expect(told(page)).toBeVisible();
	await expect.poll(async () => (await samplesOf(page)).length).toBeGreaterThan(before + 1);

	const second = await context.newPage();
	await second.goto('/ride');
	await expect(second.getByText('This ride is being recorded in another tab.')).toBeVisible();
	await second.goto('/settings');
	await expect(status(second, 'Synced')).toBeVisible();
	await expect(told(second)).toHaveCount(0);
	// The tab that records it closes: one that was open all along does not take the ride by itself.
	await second.goto('/ride');
	await expect(second.getByText('This ride is being recorded in another tab.')).toBeVisible();
	await page.close();
	await expect(second.getByText(ASKS)).toBeVisible();
	await second.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Settings', exact: true }).click();
	await expect(heading(second, 'Settings')).toBeVisible();
	await second.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ride', exact: true }).click();
	await expect(second.getByText(ASKS)).toBeVisible();
	await expect(told(second)).toHaveCount(0);

	// Two tabs load at once: one has the ride.
	const third = await context.newPage();
	await Promise.all([second.reload(), third.goto('/ride')]);
	const recording = async () => (await Promise.all([second, third].map((p) => heading(p, 'Recording').count()))).reduce((a, b) => a + b);
	await expect.poll(recording).toBe(1);
	await expect(async () => {
		const elsewhere = await Promise.all([second, third].map((p) => p.getByText('This ride is being recorded in another tab.').count()));
		expect(elsewhere.reduce((a, b) => a + b)).toBe(1);
	}).toPass();
	expect(await recording()).toBe(1);
	await finishRide((await heading(second, 'Recording').count()) === 1 ? second : third);
});

test('a last second of five minutes or more, or a pause by hand: the ride screen asks as before', async ({ page, context }) => {
	await ride(page, context);
	await leftLongAgo(page);
	await page.reload();
	await expect(page.getByText(ASKS)).toBeVisible();
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	const before = (await samplesOf(page)).length;
	await expect.poll(async () => (await samplesOf(page)).length).toBeGreaterThan(before + 1);
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	const kept = (await samplesOf(page)).length;
	await page.reload();
	await expect(page.getByText(ASKS)).toBeVisible();
	await expect(told(page)).toHaveCount(0);
	expect((await samplesOf(page)).length).toBe(kept);
	await button(page, 'Finish it now').click();
	await expect(button(page, 'Start a new ride')).toBeVisible();
});

test('a clock set back by less than five minutes: the ride goes on, and so does its time; by more, the ride screen asks', async ({ page, context }) => {
	await page.clock.install({ time: yesterdayAt(10, 0, 30) });
	await ride(page, context);
	await seconds(page, 20);
	await moveRide(page, 180_000);
	await page.reload();
	await expect(told(page)).toBeVisible();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(page.getByText(/^Not recorded from/)).toHaveCount(0);
	const live = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/live');
	await button(page, 'Share this ride').click();
	await button(page, 'Create link').click();
	await button(page, 'Done').click();
	await seconds(page, 6);
	await expect(page.getByText(/^Ride time 0:00:(2[6-9]|[345]\d)$/)).toBeVisible();
	const { snapshot } = (await live).postDataJSON() as { snapshot: { ride_time_s: number; t_ms: number } };
	expect(snapshot.ride_time_s).toBeGreaterThanOrEqual(20);
	expect(snapshot.ride_time_s).toBe(Math.floor(snapshot.t_ms / 1000));
	await moveRide(page, 180_000);
	await page.reload();
	await expect(page.getByText(ASKS)).toBeVisible();
	await expect(told(page)).toHaveCount(0);
	await button(page, 'Finish it now').click();
	await expect(button(page, 'Start a new ride')).toBeVisible();
});

test('an automatic pause goes on after a page load', async ({ page, context }) => {
	await page.clock.install({ time: yesterdayAt(10, 0, 30) });
	// 0.2 m/s on the wheel.
	await fakeSensors(context, { wheelRevsPerS: 0.1 });
	await signIn(page, rider);
	await workerActive(page);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Route/ }).check();
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await seconds(page, 10);
	await expect(page.getByText('Paused. Goes on when you move.')).toBeVisible();
	const before = (await samplesOf(page)).length;
	await page.reload();
	await expect(told(page)).toBeVisible();
	await expect(page.getByText(ASKS)).toHaveCount(0);
	await seconds(page, 2);
	await expect.poll(async () => (await samplesOf(page)).length).toBeGreaterThan(before);
	await finishRide(page);
});

test('a ride whose first tap after a page load is Finish does not say that it was resumed', async ({ page, context }) => {
	await hearSpeech(context);
	await ride(page, context);
	await page.reload();
	await expect(heading(page, 'Recording')).toBeVisible();
	await button(page, 'Finish').click();
	const ask = page.getByRole('alertdialog', { name: 'Finish this ride?' });
	await ask.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(button(page, 'Start a new ride')).toBeVisible();
	expect(await said(page)).toEqual([]);

	// "Keep riding" is a tap that leaves the ride recording.
	await button(page, 'Start a new ride').click();
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(1);
	await page.reload();
	await expect(heading(page, 'Recording')).toBeVisible();
	await button(page, 'Finish').click();
	expect(await said(page)).toEqual([]);
	await ask.getByRole('button', { name: 'Keep riding', exact: true }).click();
	// Until it is gone there are two buttons "Finish".
	await expect(ask).toHaveCount(0);
	await expect.poll(() => said(page)).toEqual(['Ride resumed']);
	await finishRide(page);
});

test('a browser that cannot keep a second tab off the ride asks', async ({ page, context }) => {
	await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { value: undefined }));
	await ride(page, context);
	await page.reload();
	await expect(page.getByText(ASKS)).toBeVisible();
	await expect(told(page)).toHaveCount(0);
	await button(page, 'Finish it now').click();
	await expect(button(page, 'Start a new ride')).toBeVisible();
});
