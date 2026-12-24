import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ownAddress, signIn } from './env';
import { leftLongAgo, makeRider, newRider, openForm, seconds, workerActive, status, type Rider, finishRide } from './ride';

// The cue settings (design § 3, § 5) and the ride screen's spoken cues: "Ride started" on the Start tap, a cue while
// riding, the mute switch, and the cues ending with the ride.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('cues') });

const rider = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: process.env.E2E_ORIGIN, extraHTTPHeaders: ownAddress('cues') });
	await makeRider(context, rider, true);
	await context.close();
});

/** Replaces window.speechSynthesis with one that records what it is asked to say and ends each utterance at once. */
async function stubSpeech(context: BrowserContext) {
	await context.addInitScript(() => {
		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		const synth = {
			speak(u: SpeechSynthesisUtterance) {
				spoken.push(u.text);
				queueMicrotask(() => u.onend?.(new Event('end') as SpeechSynthesisEvent));
			},
			cancel() {}
		};
		Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
	});
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const save = (page: Page) => page.locator('form[action="?/cues"]').getByRole('button', { name: 'Save', exact: true }).click();

/** Signs in and saves cues: the time rule every `minutes`, nothing else. */
async function saveTimeCue(page: Page, who: Rider, minutes: number) {
	await signIn(page, who);
	await openForm(page, '/settings');
	await box(page, 'Time').check();
	await page.getByLabel('Time: every (minutes)').fill(String(minutes));
	await save(page);
	await expect(page.getByText('Spoken cues saved')).toBeVisible();
	await expect(box(page, 'Time')).toBeChecked();
	await expect(page.getByLabel('Time: every (minutes)')).toHaveValue(String(minutes));
}

test('the cue settings save, show what is stored, and refuse a bad interval in words', async ({ page }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
	// A rider who never saved cues has them all off, with the default intervals.
	await expect(box(page, 'Distance')).not.toBeChecked();
	await expect(page.getByLabel('Distance: every (kilometres)')).toHaveValue('5');

	await box(page, 'Distance').check();
	await page.getByLabel('Distance: every (kilometres)').fill('0');
	await box(page, 'Speak my figures').check();
	await save(page);
	const summary = page.getByRole('alert').filter({ hasText: 'Check the fields with a message.' });
	await expect(summary).toBeVisible();
	// The field's own message, and the summary's line with the field's name.
	await expect(page.getByText('Enter a whole number from 1 to 100')).toHaveCount(1);
	await expect(page.getByText('Choose at least one value to read out', { exact: true })).toHaveCount(1);
	await expect(summary.getByRole('link')).toHaveText(['Distance: a whole number from 1 to 100', 'My figures: choose at least one value to read out']);
	// What was typed is still there, and nothing was stored.
	await expect(page.getByLabel('Distance: every (kilometres)')).toHaveValue('0');
	await expect(box(page, 'Speak my figures')).toBeChecked();
	await openForm(page, '/settings');
	await expect(box(page, 'Distance')).not.toBeChecked();

	await box(page, 'Distance').check();
	await page.getByLabel('Distance: every (kilometres)').fill('10');
	await box(page, 'Heart-rate zone changes').check();
	await box(page, 'Speak my figures').check();
	await box(page, 'Heart rate').check();
	await box(page, 'Power').check();
	await save(page);
	await expect(page.getByText('Spoken cues saved')).toBeVisible();
	await openForm(page, '/settings');
	await expect(box(page, 'Distance')).toBeChecked();
	await expect(page.getByLabel('Distance: every (kilometres)')).toHaveValue('10');
	await expect(box(page, 'Heart-rate zone changes')).toBeChecked();
	await expect(box(page, 'Heart rate')).toBeChecked();
	await expect(box(page, 'Power')).toBeChecked();
	await expect(box(page, 'Speed')).not.toBeChecked();
	// The saved cues reach the phone's copy of the profile through the profile endpoint.
	const profile = (await (await page.request.get('/api/profile')).json()) as { cues: { distance_on: boolean; distance_every: number; readout_metrics: string[] } };
	expect(profile.cues).toMatchObject({ distance_on: true, distance_every: 10, readout_metrics: ['READOUT_METRIC_HEART_RATE', 'READOUT_METRIC_POWER'] });
});

for (const javaScriptEnabled of [true, false])
	test(`an interval stands on its cue's line while the cue is on, ${javaScriptEnabled ? 'with' : 'without'} JavaScript`, async ({ browser }) => {
		const context = await browser.newContext({ baseURL: process.env.E2E_ORIGIN, extraHTTPHeaders: ownAddress('cues'), javaScriptEnabled });
		const page = await context.newPage();
		await signIn(page, rider);
		await page.goto('/settings');
		if (javaScriptEnabled) await page.waitForLoadState('networkidle');
		for (const [cue, label] of [
			['Distance', 'Distance: every (kilometres)'],
			['Time', 'Time: every (minutes)'],
			['Speak my figures', 'Speak my figures: every (minutes)']
		]) {
			const every = page.getByLabel(label);
			await box(page, cue).uncheck();
			await expect(every).toBeHidden();
			await box(page, cue).check();
			await expect(every).toBeVisible();
			for (const width of [360, 390, 1280]) {
				await page.setViewportSize({ width, height: 844 });
				const [a, b] = [(await box(page, cue).boundingBox())!, (await every.boundingBox())!];
				expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)), `${cue} and its interval at ${width}`).toBeLessThan(2);
			}
		}
		// A refused interval stays in sight with its message, even when its cue is off.
		await page.getByLabel('Time: every (minutes)').fill('0');
		await box(page, 'Time').uncheck();
		await save(page);
		await expect(page.locator('#time_every_min-error')).toHaveText('Enter a whole number from 1 to 120');
		await expect(page.locator('#time_every_min-error')).toBeVisible();
		await expect(page.getByLabel('Time: every (minutes)')).toBeVisible();
		await context.close();
	});

test('Set from maximum heart rate stands directly under its field', async ({ page }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	const y = async (name: string) => (await page.getByLabel(name).boundingBox())!.y;
	const fill = (await page.getByRole('button', { name: 'Set from maximum heart rate' }).boundingBox())!.y;
	expect(fill).toBeGreaterThan(await y('Maximum heart rate (bpm)'));
	expect(fill).toBeLessThan(await y('Zone 1 starts at (bpm)'));
});

test('a save from an older copy is refused, and the settings changed elsewhere are shown', async ({ page, context }) => {
	await signIn(page, rider);
	await openForm(page, '/settings');
	const other = await context.newPage();
	await openForm(other, '/settings');
	// The other device saves first: the sensor rule on.
	await box(other, 'A sensor lost or back').check();
	await save(other);
	await expect(other.getByText('Spoken cues saved')).toBeVisible();
	// This page still holds the copy from before: it turns the zone rule off and saves.
	await box(page, 'Heart-rate zone changes').uncheck();
	await save(page);
	await expect(page.getByText('Your settings were changed on another device. Check this card and save again.')).toBeVisible();
	await expect(box(page, 'A sensor lost or back')).toBeChecked();
	// Not changed there: what this page chose stays, and the next Save applies it.
	await expect(box(page, 'Heart-rate zone changes')).not.toBeChecked();
});

test('Start speaks "Ride started"; a cue is spoken while riding; mute silences them and unmuting dumps nothing; finishing ends them', async ({
	page,
	context
}) => {
	await stubSpeech(context);
	await page.clock.install();
	await saveTimeCue(page, rider, 1);
	await page.goto('/ride');
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
	const mute = page.getByRole('button', { name: 'Mute cues', exact: true });
	await expect(mute).toHaveAttribute('aria-pressed', 'false');

	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	expect(await spoken(page)).toEqual(['Ride started']);

	await seconds(page, 61);
	expect(await spoken(page)).toEqual(['Ride started', '1 minute.']);

	await mute.click();
	await expect(mute).toHaveAttribute('aria-pressed', 'true');
	await seconds(page, 61); // 2 minutes pass in silence
	expect(await spoken(page)).toEqual(['Ride started', '1 minute.']);
	await mute.click();
	await expect(mute).toHaveAttribute('aria-pressed', 'false');
	await seconds(page, 60);
	// The minute missed while muted is not said afterwards; the next one is.
	expect(await spoken(page)).toEqual(['Ride started', '1 minute.', '3 minutes.']);

	await finishRide(page);
	await seconds(page, 70);
	expect(await spoken(page)).toHaveLength(3);
});

test('after a reload, Resume speaks "Ride resumed" inside the tap and the cues go on', async ({ page, context }) => {
	await stubSpeech(context);
	await page.clock.install();
	await signIn(page, rider);
	await page.goto('/ride');
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.reload();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await seconds(page, 5);
	await leftLongAgo(page);
	await page.reload();
	await expect(page.getByText('A ride on this phone was not finished')).toBeVisible();
	expect(await spoken(page)).toEqual([]);
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	expect(await spoken(page)).toEqual(['Ride resumed']);
	await finishRide(page);
});
