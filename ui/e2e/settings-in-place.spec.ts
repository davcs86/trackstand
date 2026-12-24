import { expect, test, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, holdAnswer, makeRider, newRider, onDevice, openForm, signOut, status, workerActive, type Rider } from './ride';

// Every settings card is sent in place: what was typed in the others stays, each keeps its own answer, and a ride
// recorded on the page goes on.
test.describe.configure({ mode: 'serial' });
const HEADERS = ownAddress('settings-in-place');
test.use({ extraHTTPHeaders: HEADERS });

const rider = newRider();
const recording = newRider();
const leaving = newRider();
const typing = newRider();

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS });
	for (const r of [rider, recording, leaving, typing]) await makeRider(context, r, true);
	await context.close();
});

const card = (page: Page, section: string) => page.locator(`form[action="?/${section}"]`);
const saveIn = (page: Page, section: string) => card(page, section).getByRole('button', { name: 'Save', exact: true }).click();
const toast = (page: Page, words: string) => page.getByRole('region', { name: /^Notifications/ }).getByText(words, { exact: true });
const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
/** Marks the document, so that a page load shows. */
const mark = (page: Page) => page.evaluate(() => void ((window as { __same?: boolean }).__same = true));
const same = (page: Page) => page.evaluate(() => (window as { __same?: boolean }).__same === true);
const STALE = 'Your settings were changed on another device. Check this card and save again.';

async function open(page: Page, who: Rider, path = '/settings') {
	await signIn(page, who);
	await openForm(page, path);
	await mark(page);
}

test('a save keeps what is typed in the other cards, and a toast names the card', async ({ page }) => {
	await open(page, rider);
	await page.getByLabel('Wheel size (mm)').fill('2200');
	await box(page, 'A sensor lost or back').check();
	await page.getByRole('radio', { name: 'Imperial' }).check();
	await box(page, 'Pause automatically when stopped').uncheck();
	await saveIn(page, 'autopause');
	await expect(toast(page, 'Auto-pause saved')).toBeVisible();
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2200');
	await expect(box(page, 'A sensor lost or back')).toBeChecked();
	await expect(page.getByRole('radio', { name: 'Imperial' })).toBeChecked();
	await expect(box(page, 'Pause automatically when stopped')).not.toBeChecked();
	const profile = (await (await page.request.get('/api/profile')).json()) as { wheel_mm: number };
	expect(profile.wheel_mm).toBe(2000);

	// The next saves start from the version the last one made.
	await page.getByRole('radio', { name: 'Metric' }).check();
	await saveIn(page, 'wheel');
	await expect(toast(page, 'Wheel saved')).toBeVisible();
	await expect(toast(page, 'Auto-pause saved')).toHaveCount(0);
	await saveIn(page, 'cues');
	await expect(toast(page, 'Spoken cues saved')).toBeVisible();
	await saveIn(page, 'heart');
	await expect(toast(page, 'Heart rate saved')).toBeVisible();
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2200');
	await expect(page.getByText(STALE)).toHaveCount(0);
	expect(await same(page)).toBe(true);
});

test('a refusal stands in its own card and names the field; another card’s save leaves it there', async ({ page }) => {
	await open(page, rider);
	await page.getByLabel('Maximum heart rate (bpm)').fill('99');
	await page.getByLabel('Zone 3 starts at (bpm)').fill('50');
	await saveIn(page, 'heart');
	const summary = card(page, 'heart').getByRole('alert').filter({ hasText: 'Check the fields with a message.' });
	await expect(summary).toBeVisible();
	await expect(page.getByLabel('Maximum heart rate (bpm)')).toBeFocused();
	await expect(summary.getByRole('link')).toHaveText([
		'Maximum heart rate: a whole number from 100 to 230',
		'Zone 3: each zone must start above the one before'
	]);
	await expect(page.locator('#max_hr-error')).toHaveText('Enter a whole number from 100 to 230');
	await saveIn(page, 'autopause');
	await expect(toast(page, 'Auto-pause saved')).toBeVisible();
	await expect(summary).toBeVisible();
	await expect(page.getByLabel('Maximum heart rate (bpm)')).toHaveValue('99');

	// Set from maximum heart rate fills the fields in place, saves nothing and says nothing.
	await page.getByLabel('Maximum heart rate (bpm)').fill('200');
	await page.getByRole('button', { name: 'Set from maximum heart rate' }).click();
	for (const [z, bpm] of [100, 120, 140, 160, 180].entries())
		await expect(page.getByLabel(`Zone ${z + 1} starts at (bpm)`)).toHaveValue(String(bpm));
	await expect(summary).toHaveCount(0);
	await saveIn(page, 'heart');
	await expect(toast(page, 'Heart rate saved')).toBeVisible();
	await openForm(page, '/settings');
	await expect(page.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('180');
});

test('a stale save shows what changed there, keeps the rest as typed, and the next Save goes through', async ({ page, context }) => {
	await open(page, rider);
	const other = await context.newPage();
	await openForm(other, '/settings');
	await other.getByLabel('Maximum heart rate (bpm)').fill('201');
	await saveIn(other, 'heart');
	await expect(toast(other, 'Heart rate saved')).toBeVisible();

	await page.getByLabel('Maximum heart rate (bpm)').fill('195');
	await page.getByLabel('Zone 5 starts at (bpm)').fill('182');
	await page.getByLabel('Wheel size (mm)').fill('2222');
	await saveIn(page, 'heart');
	await expect(card(page, 'heart').getByText(STALE)).toBeVisible();
	await expect(page.getByLabel('Maximum heart rate (bpm)')).toHaveValue('201');
	await expect(page.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('182');
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2222');
	await saveIn(page, 'heart');
	await expect(toast(page, 'Heart rate saved')).toBeVisible();
	await expect(page.getByText(STALE)).toHaveCount(0);
	await openForm(other, '/settings');
	await expect(other.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('182');
	expect(await same(page)).toBe(true);
});

test('changing units converts the distance cue, unless its field holds something not saved', async ({ page }) => {
	await open(page, rider);
	await box(page, 'Distance').check();
	const every = page.locator('#distance_every');
	await every.fill('10');
	await saveIn(page, 'cues');
	await expect(toast(page, 'Spoken cues saved')).toBeVisible();
	await page.getByRole('radio', { name: 'Imperial' }).check();
	await saveIn(page, 'units');
	await expect(toast(page, 'Units saved')).toBeVisible();
	await expect(every).toHaveValue('6');
	await every.fill('7');
	await page.getByRole('radio', { name: 'Metric' }).check();
	await saveIn(page, 'units');
	await expect(page.getByLabel('Distance: every (kilometres)')).toHaveValue('7');
	expect(await same(page)).toBe(true);
});

for (const javaScriptEnabled of [true, false])
	test(`Enter in a heart-rate field saves what is typed, ${javaScriptEnabled ? 'with' : 'without'} JavaScript`, async ({ browser }) => {
		const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: HEADERS, javaScriptEnabled });
		const page = await context.newPage();
		await signIn(page, rider);
		if (javaScriptEnabled) await openForm(page, '/settings');
		else await page.goto('/settings');
		const zone3 = page.getByLabel('Zone 3 starts at (bpm)');
		const typed = javaScriptEnabled ? '141' : '142';
		await zone3.fill(typed);
		await zone3.press('Enter');
		if (javaScriptEnabled) await expect(toast(page, 'Heart rate saved')).toBeVisible();
		else await expect(card(page, 'heart').getByText('Saved.')).toBeVisible();
		await expect(zone3).toHaveValue(typed);
		await page.goto('/settings');
		await expect(zone3).toHaveValue(typed);
		await context.close();
	});

test('Sharing privacy is sent in place too, with its answers in the card', async ({ page, context }) => {
	await open(page, rider, '/account');
	await page.getByLabel('A new link lasts (hours)').fill('25');
	await saveIn(page, 'privacy.save');
	const summary = card(page, 'privacy.save').getByRole('alert');
	await expect(summary.getByRole('link')).toHaveText(['A new link lasts: a whole number of hours from 1 to 24']);
	await page.getByLabel('A new link lasts (hours)').fill('5');
	await saveIn(page, 'privacy.save');
	await expect(toast(page, 'Sharing privacy saved')).toBeVisible();
	await expect(summary).toHaveCount(0);

	const other = await context.newPage();
	await openForm(other, '/account');
	await other.getByLabel('A new link lasts (hours)').fill('3');
	await saveIn(other, 'privacy.save');
	await expect(toast(other, 'Sharing privacy saved')).toBeVisible();
	await page.getByLabel('Hide from the start (m)').fill('700');
	await saveIn(page, 'privacy.save');
	await expect(card(page, 'privacy.save').getByText(STALE)).toBeVisible();
	await expect(page.getByLabel('A new link lasts (hours)')).toHaveValue('3');
	await expect(page.getByLabel('Hide from the start (m)')).toHaveValue('700');
	await saveIn(page, 'privacy.save');
	await expect(page.getByText(STALE)).toHaveCount(0);
	expect(await same(page)).toBe(true);
});

for (const [path, section, field, name] of [
	['/settings', 'wheel', 'Wheel size (mm)', 'Wheel'],
	['/account', 'privacy.save', 'Hide from the start (m)', 'Sharing privacy']
])
	test(`${name}: a save that fails keeps the page and what was typed, and says beside its button what happened`, async ({ page, context }) => {
		await open(page, rider, path);
		const alert = card(page, section).getByRole('alert');
		const post = `**${path}?/${section}*`;
		await page.getByLabel(field).fill('2300');

		await context.setOffline(true);
		await saveIn(page, section);
		await expect(alert).toHaveText("Couldn't save. No connection, so this wasn't saved. Try again when you're back online.");
		await context.setOffline(false);

		await page.route(post, (route) => route.fulfill({ status: 503, body: '' }));
		await saveIn(page, section);
		await expect(alert).toHaveText("Couldn't save. Something went wrong on our side and this wasn't saved. Try again in a moment.");
		await page.unroute(post);

		// The save is made, and its answer is lost: the next Save starts from the version that is stored now.
		await page.route(post, async (route) => {
			await route.fetch({ maxRedirects: 0 });
			await route.abort('failed');
		});
		await saveIn(page, section);
		await expect(alert).toHaveText('No answer. This may not be saved. Save again.');
		await page.unroute(post);
		await expect(page.getByLabel(field)).toHaveValue('2300');
		await expect(toast(page, `${name} saved`)).toHaveCount(0);
		await page.waitForLoadState('networkidle');
		await saveIn(page, section);
		await expect(toast(page, `${name} saved`)).toBeVisible();
		await expect(alert).toHaveCount(0);
		expect(await same(page)).toBe(true);
	});

test('a save after the session has ended keeps the page and offers to sign in', async ({ page }) => {
	await open(page, rider);
	await page.getByLabel('Wheel size (mm)').fill('2310');
	await signOut(page.request);
	await saveIn(page, 'wheel');
	const alert = card(page, 'wheel').getByRole('alert');
	await expect(alert).toContainText("Couldn't save. You've been signed out, so this wasn't saved. Sign in, then save again.");
	await expect(alert.getByRole('link', { name: 'Sign in' })).toHaveAttribute('target', '_blank');
	await expect(page.getByLabel('Wheel size (mm)')).toHaveValue('2310');
	expect(await same(page)).toBe(true);
});

test('a ride goes on while Settings and Sharing privacy are saved', async ({ page, context }) => {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, recording);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
	await mark(page);
	const link = (name: string) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true });
	await link('Settings').click();
	const names = { units: 'Units', wheel: 'Wheel', heart: 'Heart rate', autopause: 'Auto-pause', cues: 'Spoken cues' };
	for (const [section, name] of Object.entries(names)) {
		await saveIn(page, section);
		await expect(toast(page, `${name} saved`)).toBeVisible();
	}
	await page.getByRole('button', { name: 'Set from maximum heart rate' }).click();
	await link('Account').click();
	await saveIn(page, 'privacy.save');
	await expect(toast(page, 'Sharing privacy saved')).toBeVisible();
	expect(await same(page)).toBe(true);
	const before = (await onDevice(page)).samples.length;
	await expect.poll(async () => (await onDevice(page)).samples.length).toBeGreaterThan(before + 1);
	await link('Ride').click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
});

test('an answer that comes once the rider is back at the ride leaves the ride there, and a toast tells it', async ({ page, context }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, leaving);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	const recordingHere = async () => {
		await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
		await expect(page).toHaveURL('/ride');
	};
	await recordingHere();
	const link = (name: string) => page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true });
	const late = async (section: string, save: () => Promise<void>, words: string) => {
		await link('Settings').click();
		await expect(card(page, section)).toBeVisible();
		const answer = await holdAnswer(page, `**/settings?/${section}*`);
		await save();
		await link('Ride').click();
		await recordingHere();
		answer();
		await expect(toast(page, words)).toBeVisible();
		await recordingHere();
	};
	await late('wheel', () => saveIn(page, 'wheel'), 'Wheel saved');
	await late('units', () => saveIn(page, 'units'), 'Units saved');
	await late(
		'heart',
		async () => {
			await page.getByLabel('Maximum heart rate (bpm)').fill('99');
			await saveIn(page, 'heart');
		},
		'Heart rate not saved. Enter a whole number from 100 to 230'
	);
	await link('Settings').click();
	await expect(card(page, 'cues')).toBeVisible();
	await signOut(page.request);
	const answer = await holdAnswer(page, '**/settings?/cues*');
	await saveIn(page, 'cues');
	await link('Ride').click();
	await recordingHere();
	answer();
	await expect(toast(page, "Couldn't save. You've been signed out, so this wasn't saved. Sign in, then save again.")).toBeVisible();
	await recordingHere();
	expect(errors).toEqual([]);
});

test('what is changed while its card is being saved stays, and the next Save keeps it', async ({ page }) => {
	await open(page, typing);
	const wheel = page.getByLabel('Wheel size (mm)');
	const zone3 = page.getByLabel('Zone 3 starts at (bpm)');
	const imperial = page.getByRole('radio', { name: 'Imperial' });
	const metric = page.getByRole('radio', { name: 'Metric' });
	const time = box(page, 'Time');

	await wheel.fill('2200');
	let answer = await holdAnswer(page, '**/settings?/wheel*');
	await saveIn(page, 'wheel');
	await wheel.fill('2210');
	answer();
	await expect(toast(page, 'Wheel saved')).toBeVisible();
	await expect(wheel).toHaveValue('2210');

	await imperial.check();
	answer = await holdAnswer(page, '**/settings?/units*');
	await saveIn(page, 'units');
	await metric.check();
	answer();
	await expect(toast(page, 'Units saved')).toBeVisible();
	await expect(metric).toBeChecked();

	await time.check();
	await page.locator('#time_every_min').fill('12');
	answer = await holdAnswer(page, '**/settings?/cues*');
	await saveIn(page, 'cues');
	await time.uncheck();
	answer();
	await expect(toast(page, 'Spoken cues saved')).toBeVisible();
	await expect(time).not.toBeChecked();

	await page.getByLabel('Maximum heart rate (bpm)').fill('200');
	answer = await holdAnswer(page, '**/settings?/heart*');
	await page.getByRole('button', { name: 'Set from maximum heart rate' }).click();
	await zone3.fill('141');
	answer();
	await expect(page.getByLabel('Zone 5 starts at (bpm)')).toHaveValue('180');
	await expect(zone3).toHaveValue('141');

	for (const [section, name] of Object.entries({ wheel: 'Wheel', units: 'Units', heart: 'Heart rate' })) {
		await saveIn(page, section);
		await expect(toast(page, `${name} saved`)).toBeVisible();
	}
	await openForm(page, '/settings');
	await expect(wheel).toHaveValue('2210');
	await expect(metric).toBeChecked();
	await expect(zone3).toHaveValue('141');
});
