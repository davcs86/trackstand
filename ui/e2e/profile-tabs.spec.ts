import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { origin, ownAddress, signIn } from './env';
import { fakeSensors, makeRider, newRider, openForm, type Rider } from './ride';

// Two tabs of one phone share the profile kept there (design § 8): a screen that was open all along saves its own fields
// on what was changed meanwhile, never the rest of the profile it once read.
test.use({ extraHTTPHeaders: ownAddress('profile-tabs') });

const REPLACED = 'Your settings were changed on another device. Those are shown now.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function rider(context: BrowserContext, confirmed: boolean): Promise<Rider> {
	const made = newRider();
	await makeRider(context, made, confirmed);
	return made;
}

type ServerProfile = {
	wheel_mm: number;
	wheel_confirmed?: boolean;
	privacy: { start_hide_m?: number; end_hide_m?: number };
	static_layout: { pages: unknown[] };
	route_layout: { pages: unknown[] };
};
const serverProfile = async (page: Page) => (await (await page.request.get('/api/profile')).json()) as ServerProfile;

/** In a second tab: `labels` are saved in the card of Settings that has them, and the ride screen fetches the profile. */
async function saveInSettings(context: BrowserContext, labels: Record<string, string>) {
	const tab = await context.newPage();
	await openForm(tab, '/settings');
	const card = tab.locator('form').filter({ has: tab.getByLabel(Object.keys(labels)[0], { exact: true }) });
	for (const [label, value] of Object.entries(labels)) await card.getByLabel(label, { exact: true }).fill(value);
	await card.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(tab.getByText(/^(Sharing privacy|Wheel) saved$/)).toBeVisible();
	const fetched = tab.waitForResponse((r) => new URL(r.url()).pathname === '/api/profile');
	await tab.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Ride', exact: true }).click();
	await fetched;
	await expect(button(tab, 'Start')).toBeVisible();
	return tab;
}
const PRIVACY = { 'Hide from the start (m)': '2000', 'Hide before the end (m)': '3000' };

test('the wheel question of an older tab leaves Sharing privacy as it was set since', async ({ context, page }) => {
	const made = await rider(context, false);
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, made);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Static/ }).check();
	await expect(button(page, 'Use this')).toBeVisible();
	await saveInSettings(context, PRIVACY);
	await button(page, 'Use this').click();
	await expect(button(page, 'Start')).toBeEnabled();
	await expect.poll(async () => (await serverProfile(page)).wheel_confirmed).toBe(true);
	expect((await serverProfile(page)).privacy).toMatchObject({ start_hide_m: 2000, end_hide_m: 3000 });
});

test('the wheel question of an older tab does not undo a wheel size saved since, and says so', async ({ context, page }) => {
	const made = await rider(context, false);
	await fakeSensors(context, { wheelRevsPerS: 4 });
	await signIn(page, made);
	await page.goto('/ride');
	await page.getByRole('radio', { name: /^Static/ }).check();
	await expect(button(page, 'Use this')).toBeVisible();
	await saveInSettings(context, { 'Wheel size (mm)': '2200' });
	await button(page, 'Use this').click();
	await expect(page.getByText(REPLACED)).toBeVisible();
	await expect(button(page, 'Use this')).toBeHidden();
	await expect(button(page, 'Start')).toBeEnabled();
	expect(await serverProfile(page)).toMatchObject({ wheel_mm: 2200, wheel_confirmed: true });
});

test('Edit dashboard in an older tab leaves Sharing privacy as it was set since', async ({ context, page }) => {
	const made = await rider(context, true);
	await signIn(page, made);
	await page.goto('/dashboard/edit?kind=static');
	await expect(button(page, 'Save')).toBeVisible();
	await saveInSettings(context, PRIVACY);
	await button(page, 'Add page').click();
	const pages = (await serverProfile(page)).static_layout.pages.length;
	await button(page, 'Save').click();
	await expect.poll(async () => (await serverProfile(page)).static_layout.pages.length).toBe(pages + 1);
	expect((await serverProfile(page)).privacy).toMatchObject({ start_hide_m: 2000, end_hide_m: 3000 });
});

test('two tabs edit a dashboard at once: the second save is refused, and each ride kind keeps its own', async ({ context, page }) => {
	const made = await rider(context, true);
	await signIn(page, made);
	await page.goto('/dashboard/edit?kind=static');
	await expect(button(page, 'Save')).toBeVisible();
	const { static_layout, route_layout } = await serverProfile(page);
	const [same, other] = [await context.newPage(), await context.newPage()];
	await same.goto('/dashboard/edit?kind=static');
	await other.goto('/dashboard/edit?kind=route');
	for (const tab of [same, other]) await expect(button(tab, 'Save')).toBeVisible();

	await button(page, 'Add page').click();
	await button(page, 'Save').click();
	await expect.poll(async () => (await serverProfile(page)).static_layout.pages.length).toBe(static_layout.pages.length + 1);

	await button(same, 'Add page').click();
	await button(same, 'Add page').click();
	await button(same, 'Save').click();
	await expect(same.getByText(REPLACED)).toBeVisible();
	await expect(same.getByRole('heading', { level: 2, name: /^Page \d+$/ })).toHaveCount(static_layout.pages.length + 1);

	await button(other, 'Add page').click();
	await button(other, 'Save').click();
	await expect.poll(async () => (await serverProfile(page)).route_layout.pages.length).toBe(route_layout.pages.length + 1);
	expect((await serverProfile(page)).static_layout.pages).toHaveLength(static_layout.pages.length + 1);
});
