import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, finishRide, makeRider, newRider, workerActive } from './ride';

// The sheet a ride is shared from: it keeps a new link until Done, tells the links apart, revokes all of them, and
// says why no further one can be made. What a link shows is share.spec.ts.
test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: ownAddress('ride-share') });

const rider = newRider();

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: ownAddress('ride-share') });
	await makeRider(context, rider, true);
	await context.close();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Share this ride' });
const link = (page: Page) => page.locator('[data-share-link]');
const count = (page: Page, words: string) => page.getByRole('main').getByText(words, { exact: true });

async function ride(page: Page, context: BrowserContext) {
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, rider);
	await workerActive(page);
	await page.goto('/ride');
	await button(page, 'Start').click();
	await expect(page.getByRole('heading', { level: 1, name: 'Recording' })).toBeVisible();
}

test('a new link stays until Done, the links are told apart, and Revoke all ends them', async ({ page, context }) => {
	await ride(page, context);
	await expect(page.getByText(/Anyone with the link/)).toHaveCount(0);
	await button(page, 'Share this ride').click();
	await button(page, 'Create link').click();
	const shown = (await link(page).textContent())!;
	await expect(page.getByRole('button', { name: /^(Share|Copy) link$/ })).toBeFocused();
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	await expect(count(page, '1 live link')).toBeVisible();
	await button(page, 'Share this ride').click();
	await expect(link(page)).toHaveText(shown);
	await page.mouse.click(5, 5); // beside the sheet
	await expect(sheet(page)).toHaveCount(0);
	await button(page, 'Share this ride').click();
	await expect(link(page)).toHaveText(shown);
	await button(page, 'Done').click();
	await expect(sheet(page)).toHaveCount(0);

	await button(page, 'Share this ride').click();
	await expect(link(page)).toHaveCount(0);
	const made = sheet(page).getByText(/^Made \d\d:\d\d, figures only$/);
	await expect(made).toHaveCount(1);
	await expect(button(page, 'Revoke all')).toHaveCount(0);
	await button(page, 'Create link').click();
	await expect(made).toHaveCount(2);
	await button(page, 'Done').click();
	await expect(count(page, '2 live links')).toBeVisible();
	await button(page, 'Share this ride').click();
	await button(page, 'Revoke all').click();
	await expect(made).toHaveCount(0);
	await expect(sheet(page).getByText(/Revoking$/)).toHaveCount(0, { timeout: 15_000 });
	await page.keyboard.press('Escape');
	await expect(count(page, '2 live links')).toHaveCount(0);
	await finishRide(page);
});

test('a refusal says which one it is', async ({ page, context }) => {
	await ride(page, context);
	await button(page, 'Share this ride').click();
	const asked = page.waitForRequest('**/api/shares');
	await button(page, 'Create link').click();
	const body: unknown = (await asked).postDataJSON();
	await expect(link(page)).toBeVisible();
	await button(page, 'Done').click();
	// Four more of this ride that this phone does not know.
	for (let i = 0; i < 4; i++) expect((await page.request.post('/api/shares', { headers: { origin }, data: body })).status()).toBe(200);
	await button(page, 'Share this ride').click();
	await button(page, 'Create link').click();
	const alert = sheet(page).getByRole('alert');
	await expect(alert).toHaveText('This ride has 5 live links, and this phone lists 1 of them. Revoke one of these to make a new one.');

	await page.route('**/offline/outbox', (route) => route.abort('failed'));
	await button(page, 'Revoke').click();
	await expect(sheet(page).getByText('Figures only: Revoking')).toBeVisible();
	await button(page, 'Create link').click();
	await expect(alert).toHaveText('A link is still being revoked. Try again when it is gone from the list.');
	await page.unroute('**/offline/outbox');

	await page.route('**/api/shares', (route) => route.fulfill({ status: 409, json: { message: 'no', name: 'ride_finished' } }));
	await button(page, 'Create link').click();
	await expect(alert).toHaveText("A link can't be made for this ride: it has finished.");
	await page.unroute('**/api/shares');
	await page.route('**/api/shares', (route) => route.abort('failed'));
	await button(page, 'Create link').click();
	await expect(alert).toHaveText("Couldn't make a link. Try again.");
});
