import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, makeRider, newRider, onDevice, SAVED, seconds, status, workerActive } from './ride';

// The ride screen's own answers: which kind it proposes, what a tap on Pause or Finish does, what a pause looks like,
// what stands there once the ride is over, and once the phone is full.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-screen') });

const rider = newRider();
const FAKES = { wheelRevsPerS: 4, cadence: 90, hr: 140, power: 200 };

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-screen') });
	await makeRider(context, rider, true);
	await context.close();
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const ask = (page: Page) => page.getByRole('alertdialog', { name: 'Finish this ride?' });
const dashboard = (page: Page) => page.getByRole('region', { name: 'Dashboard' });
const tile = (page: Page, name: string) =>
	dashboard(page).getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');

async function open(page: Page) {
	await signIn(page, rider);
	await workerActive(page);
	await expect(status(page, 'Synced')).toBeVisible();
	await page.goto('/ride');
	await expect(button(page, 'Start')).toBeEnabled();
}

async function ride(page: Page, context: BrowserContext) {
	await fakeSensors(context, FAKES);
	await open(page);
	await button(page, 'Start').click();
	await expect(heading(page, 'Recording')).toBeVisible();
}

const middle = async (page: Page, name: string) => {
	const b = (await button(page, name).boundingBox())!;
	return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
};

test('without a sensor Route is proposed, and Static says what it records', async ({ page }) => {
	await open(page);
	await expect(page.getByText(`Signed in as ${rider.username}`)).toBeVisible();
	await expect(page.getByRole('radio', { name: 'Route' })).toBeChecked();
	await expect(page.getByRole('radio', { name: 'Static' })).toHaveAccessibleDescription(
		'On a trainer. No sensor connected: this ride records its time only.'
	);
	await page.getByRole('radio', { name: 'Static' }).check();
	await button(page, 'Start').click();
	await expect(tile(page, 'Speed')).toHaveText(/^—\s*Speed sensor$/);
	await expect(page.getByText('as ' + rider.username)).toHaveCount(0);
	await finishRide(page);
	await expect(page.getByText(`Signed in as ${rider.username}`)).toBeVisible();
	await button(page, 'Start a new ride').click();
	await expect(page.getByRole('radio', { name: 'Static' })).toBeChecked();
});

test('with a sensor Static is proposed, without the sentence', async ({ page, context }) => {
	await fakeSensors(context, FAKES);
	await open(page);
	await expect(page.getByRole('radio', { name: 'Static' })).toBeChecked();
	await expect(page.getByText(/this ride records its time only/)).toHaveCount(0);
});

test('Finish asks while the recording goes on, and a second tap does nothing', async ({ page, context }) => {
	await ride(page, context);
	const pause = await middle(page, 'Pause');
	const finish = await middle(page, 'Finish');
	expect(finish.x - (pause.x + pause.width)).toBeCloseTo(16, 0);
	expect(finish.y).toBeCloseTo(pause.y, 0);
	expect(finish.width).toBeCloseTo(pause.width, 0);
	// A tap just after the ride began was meant for Start.
	await page.waitForTimeout(800);

	await context.setOffline(true);
	await page.mouse.click(finish.cx, finish.cy);
	await expect(ask(page)).toBeVisible();
	// A second tap, wherever the question put its buttons.
	const yes = (await ask(page).getByRole('button', { name: 'Finish', exact: true }).boundingBox())!;
	await page.mouse.click(yes.x + yes.width / 2, yes.y + yes.height / 2);
	await page.waitForTimeout(300);
	await expect(ask(page)).toBeVisible();
	const words = ask(page).getByText(/^Distance \d+\.\d\d km, ride time 0:00:\d\d\.$/);
	await expect(words).toBeVisible();
	const first = await words.textContent();
	await expect(words).not.toHaveText(first!);
	await ask(page).getByRole('button', { name: 'Keep riding' }).click();
	await expect(ask(page)).toHaveCount(0);
	await expect(heading(page, 'Recording')).toBeVisible();
	const { samples, rides } = await onDevice(page);
	expect(rides.filter((r) => r.state === 'recording')).toHaveLength(1);
	expect(samples.some((s) => s.sample.gap)).toBe(false);

	// Resume takes Pause's place, and a second tap on Pause does not go on again.
	await page.waitForTimeout(800);
	const again = await middle(page, 'Pause');
	await page.mouse.click(again.cx, again.cy);
	await expect(heading(page, 'Paused')).toBeVisible();
	const resume = await page.getByRole('main').getByRole('button', { name: 'Resume', exact: true }).boundingBox();
	expect(resume!.x).toBeCloseTo(again.x, 0);
	expect(resume!.width).toBeCloseTo(again.width, 0);
	await page.mouse.click(resume!.x + 10, resume!.y + 10);
	await page.waitForTimeout(300);
	await expect(heading(page, 'Paused')).toBeVisible();

	// A second tap on the question's Finish opens nothing on the page behind it.
	await button(page, 'Finish').click();
	await page.waitForTimeout(800);
	const sure = (await ask(page).getByRole('button', { name: 'Finish', exact: true }).boundingBox())!;
	await page.mouse.click(sure.x + sure.width / 2, sure.y + sure.height / 2);
	await expect(button(page, 'Start a new ride')).toBeVisible();
	await page.mouse.click(sure.x + sure.width / 2, sure.y + sure.height / 2);
	const next = await middle(page, 'Start a new ride');
	await page.mouse.click(next.cx, next.cy);
	expect(new URL(page.url()).pathname).toBe('/ride');
	await expect(button(page, 'Start a new ride')).toBeVisible();
	await context.setOffline(false);
	await expect(status(page, 'Synced')).toBeVisible({ timeout: 15_000 });
});

test('a pause by hand says since when, dashes the readings, and asks a rider who rides on', async ({ page, context }) => {
	await context.addInitScript(() => {
		const said: string[] = [];
		(window as { __said?: string[] }).__said = said;
		Object.defineProperty(window, 'speechSynthesis', {
			value: {
				speak: (u: SpeechSynthesisUtterance) => {
					said.push(u.text);
					setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 0);
				},
				cancel: () => undefined,
				getVoices: () => [],
				addEventListener: () => undefined
			}
		});
	});
	await page.clock.install({ time: new Date(2026, 11, 22, 10, 41, 40) });
	await ride(page, context);
	await seconds(page, 30);
	await expect(tile(page, 'Speed')).toHaveText('28.8 km/h');
	await button(page, 'Pause').click();
	await expect(heading(page, 'Paused')).toBeVisible();
	await expect(page.getByText(/^Paused since 10:4[2-3]\. Nothing is recorded\.$/)).toBeVisible();
	for (const name of ['Speed', 'Heart rate', 'Cadence', 'Power']) await expect(tile(page, name)).toHaveText('—');
	const time = await tile(page, 'Ride time').textContent();
	const distance = await tile(page, 'Distance').textContent();
	await seconds(page, 10);
	await expect(tile(page, 'Ride time')).not.toHaveText(time!);
	await expect(tile(page, 'Distance')).toHaveText(distance!);
	await expect(page.getByText('You are moving. Resume?')).toHaveCount(0);
	await seconds(page, 56);
	const band = page.getByRole('status').filter({ hasText: 'You are moving. Resume?' });
	await expect(band).toBeVisible();
	const said = () => page.evaluate(() => (window as { __said?: string[] }).__said!.filter((t) => t === 'You are moving. Resume?').length);
	expect(await said()).toBe(1);
	await seconds(page, 10);
	expect(await said()).toBe(1);
	await band.getByRole('button', { name: 'Resume' }).click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await expect(band).toHaveCount(0);
	await finishRide(page);
});

test('the finished ride stays with its figures, and leads to its page once it is sent', async ({ page, context }) => {
	await ride(page, context);
	await expect(tile(page, 'Distance')).toHaveText(/^0\.0[1-9] km$/, { timeout: 15_000 });
	await context.setOffline(true);
	await finishRide(page);
	const card = page.getByRole('main');
	await expect(card.getByRole('heading', { level: 2, name: /^Static ride, \d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d$/ })).toBeVisible();
	await expect(card.getByText(SAVED)).toBeVisible();
	await expect(card.getByRole('link', { name: 'On this phone' })).toHaveAttribute('href', '/rides');
	await expect(card.getByText(/^0\.0\d km$/)).toBeVisible();
	await expect(card.getByText('140 bpm', { exact: true })).toBeVisible();
	await expect(card.getByText('140 max', { exact: true })).toBeVisible();
	await expect(card.getByRole('link', { name: 'See this ride' })).toHaveCount(0);
	await expect(button(page, 'Start')).toHaveCount(0);
	await context.setOffline(false);
	await expect(card.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 15_000 });
	await expect(card.getByText(SAVED)).toHaveCount(0);
	await card.getByRole('link', { name: 'See this ride' }).click();
	await expect(page).toHaveURL(/\/history\/[A-Za-z0-9_-]{22}$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Static ride' })).toBeVisible();
	await page.goBack();
	await expect(button(page, 'Start')).toBeVisible();
});

test('a phone that is full: one alert says when recording stopped and what to do', async ({ page, context }) => {
	await context.addInitScript(() => {
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
			if ((window as { __full?: boolean }).__full) throw new DOMException('no room', 'QuotaExceededError');
			return put.apply(this, args);
		};
	});
	await ride(page, context);
	await expect(tile(page, 'Speed')).toHaveText(/km\/h$/);
	await page.evaluate(() => void ((window as { __full?: boolean }).__full = true));
	const alert = page.getByRole('alert').filter({ hasText: 'Recording stopped' });
	await expect(alert.getByText(/^Recording stopped at \d\d:\d\d\.$/)).toBeVisible();
	await expect(alert).toContainText('What was recorded is kept on this phone. Free some space, then reload to go on with this ride.');
	for (const name of ['Pause', 'Finish']) await expect(button(page, name)).toHaveCount(0);
	await alert.getByRole('button', { name: 'Reload' }).click();
	await expect(page.getByText('A ride on this phone was not finished')).toBeVisible();
	await button(page, 'Resume').click();
	await expect(heading(page, 'Recording')).toBeVisible();
	await finishRide(page);
});

for (const theme of ['light', 'dark'] as const)
	test(`a paused ride, the question and the finished ride pass axe in ${theme}`, async ({ page, context }) => {
		await context.addCookies([{ name: 'tenantkit_theme', value: theme, url: origin }]);
		await page.emulateMedia({ colorScheme: theme });
		await ride(page, context);
		await button(page, 'Pause').click();
		await expect(page.getByText(/^Paused since/)).toBeVisible();
		const axe = async (where: string) => expect.soft((await new AxeBuilder({ page }).analyze()).violations, where).toEqual([]);
		await axe('paused');
		await button(page, 'Finish').click();
		await expect(ask(page)).toBeVisible();
		await axe('asking');
		await ask(page).getByRole('button', { name: 'Finish', exact: true }).click();
		await expect(page.getByRole('link', { name: 'See this ride' })).toBeVisible({ timeout: 15_000 });
		await axe('finished');
	});
