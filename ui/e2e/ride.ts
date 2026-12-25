// Helpers for the ride screens' end-to-end tests (ride-offline.spec.ts, ride-store-lost.spec.ts).
import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';
import type { FakeConfig } from '../src/lib/ride/sensors/e2e-fakes';
import { origin, person, signIn } from './env';

export type Rider = { username: string; password: string };

export const newRider = (): Rider => ({ username: `e2e-${randomBytes(4).toString('hex')}`, password: randomBytes(16).toString('hex') });
const id = () => randomBytes(16).toString('base64url');

/** A fixed time of day for a page's clock. Yesterday's: the server refuses what a page queued more than 89 days ago. */
export function yesterdayAt(hours: number, minutes: number, seconds: number): Date {
	const day = new Date();
	day.setDate(day.getDate() - 1);
	day.setHours(hours, minutes, seconds, 0);
	return day;
}

/** Opens a form page and waits for the app to hydrate: a fill made earlier is overwritten by the loaded value. */
export async function openForm(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

export const SAVED = "Saved on this phone. It will be sent when you’re back online.";
export const WHEEL_MM = 2000;

/** The administrator (the e2e person) adds a rider; their profile is saved with a confirmed wheel when confirmed. */
export async function makeRider(context: BrowserContext, rider: Rider, confirmed: boolean) {
	const page = await context.newPage();
	await signIn(page, person);
	await page.goto('/admin/users');
	await page.getByRole('link', { name: 'Add user' }).click();
	const add = page.getByRole('dialog', { name: 'Add user' });
	await add.getByLabel('Username').fill(rider.username);
	await add.getByLabel('Password', { exact: true }).fill(rider.password);
	await add.getByLabel('Repeat the password').fill(rider.password);
	await add.getByRole('checkbox', { name: 'rider', exact: true }).check();
	await add.getByRole('button', { name: 'Add user', exact: true }).click();
	await expect(add).toBeHidden();
	await signOut(page.request);
	if (confirmed) {
		await signIn(page, rider);
		await saveConfirmedProfile(page.request);
		await signOut(page.request);
	}
	await page.close();
}

/** Ends the session on the server (never by clearing the cookie: a sliding session sets it again). */
export async function signOut(request: APIRequestContext) {
	await request.post('/logout', { headers: { origin }, maxRedirects: 0 });
}

/** SaveProfile through the kit's outbox route, as the settings screen will: the defaults with a confirmed wheel. */
async function saveConfirmedProfile(request: APIRequestContext) {
	const profile = (await (await request.get('/api/profile')).json()) as Record<string, unknown>;
	await upload(request, [
		{ method: 'SaveProfile', body: { profile: { ...profile, wheel_mm: WHEEL_MM, wheel_confirmed: true } } }
	]);
}

/** Replays RPCs through the kit's outbox route as the signed-in person; every one must be applied. */
export async function upload(request: APIRequestContext, entries: { method: string; body: unknown }[]) {
	const { userId } = (await (await request.get('/offline/identity')).json()) as { userId: string };
	const res = await request.post('/offline/outbox', {
		headers: { origin },
		data: {
			v: 1,
			entries: entries.map((e) => ({
				id: id(),
				userId,
				method: `/trackstand.v1.TrackstandService/${e.method}`,
				body: e.body,
				createdAt: new Date().toISOString()
			}))
		}
	});
	expect(res.status()).toBe(200);
	const { results } = (await res.json()) as { results: { result: string }[] };
	expect(results.map((r) => r.result)).toEqual(entries.map(() => 'applied'));
}

/** n finished rides with no samples, made on the server. */
export async function finishedRides(request: APIRequestContext, n: number) {
	const entries = [...Array(n).keys()].flatMap(() => {
		const ride = id();
		const at = new Date().toISOString();
		return [
			{
				method: 'CreateRide',
				body: { id: ride, kind: 'RIDE_KIND_STATIC', started_at: at, settings: { wheel_mm: WHEEL_MM, zone_floors: [95, 114, 133, 152, 171] } }
			},
			{ method: 'FinishRide', body: { ride_id: ride, chunk_count: 0, ended_at: at } }
		];
	});
	await upload(request, entries);
}

/** The sensors the page gets from the e2e build's fakes (src/lib/ride/sensors/e2e-fakes.ts), every page of context. */
export async function fakeSensors(context: BrowserContext, config: FakeConfig) {
	await context.addInitScript((c) => {
		(window as { __trackstandFakes?: unknown }).__trackstandFakes = c;
	}, config);
}

/** Waits until this page's origin has an active worker, so the (offline) pages load with the network gone. */
export async function workerActive(page: Page) {
	await page.evaluate(async () => {
		const reg = await navigator.serviceWorker.ready;
		const worker = reg.active!;
		if (worker.state !== 'activated')
			await new Promise<void>((resolve) =>
				worker.addEventListener('statechange', () => worker.state === 'activated' && resolve())
			);
	});
}

/** Registers a second build of the worker, which waits as an update of the app does. */
export const newerWorkerWaits = (page: Page) =>
	page.evaluate(async () => {
		const reg = await navigator.serviceWorker.register('/service-worker.js?e2e=newer', { type: 'module' });
		while (reg.waiting?.state !== 'installed') await new Promise((resolve) => setTimeout(resolve, 50));
	});

/** The header's sync status, by the words it shows. */
export const status = (page: Page, words: string | RegExp) => page.getByRole('link', { name: words });

/** What of a map's line, its circle and its square lies under the zoom buttons. */
export const underZoom = (map: Locator) =>
	map.evaluate((el) => {
		const zoom = el.querySelector('.leaflet-control-zoom')!.getBoundingClientRect();
		const over = (r: { left: number; right: number; top: number; bottom: number }) =>
			r.right > zoom.left && r.left < zoom.right && r.bottom > zoom.top && r.top < zoom.bottom;
		const line = (path: SVGPathElement) =>
			[...Array(500).keys()].some((i) => {
				const { x, y } = path.getPointAtLength((i / 499) * path.getTotalLength()).matrixTransform(path.getScreenCTM()!);
				return over({ left: x - 2, right: x + 2, top: y - 2, bottom: y + 2 });
			});
		return [
			...([...el.querySelectorAll<SVGPathElement>('.track-line')].some(line) ? ['line'] : []),
			...['.track-start', '.track-end'].filter((mark) => over(el.querySelector(mark)!.getBoundingClientRect()))
		];
	});

/** With text at 200 %: how far the page or sheet scrolls sideways, and the words that run out of a control or over one. */
export const bigTextMisfits = (page: Page, scope = 'main') =>
	page.evaluate((scope) => {
		document.documentElement.style.fontSize = '200%';
		const main = document.querySelector(scope)!;
		const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
		const controls = [...main.querySelectorAll('a, button, input:not([type=hidden]), select')].filter(shown);
		const found: string[] = [];
		const wide = document.documentElement.scrollWidth - innerWidth;
		if (wide > 0) found.push(`the page scrolls ${wide} px sideways`);
		if (main.scrollWidth > main.clientWidth) found.push(`${scope} scrolls ${main.scrollWidth - main.clientWidth} px sideways`);
		const words = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
		for (let node = words.nextNode(); node; node = words.nextNode()) {
			if (!node.textContent!.trim() || !shown(node.parentElement!)) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			for (const text of range.getClientRects())
				for (const el of controls) {
					const inside = el.contains(node);
					const misfit = (box: DOMRect) => {
						const across = Math.min(text.right, box.right) - Math.max(text.left, box.left);
						const down = Math.min(text.bottom, box.bottom) - Math.max(text.top, box.top);
						return inside ? across < text.width - 1 : across > 1 && down > 4;
					};
					// A link in a sentence has a box for each of its lines.
					if ((inside ? [el.getBoundingClientRect()] : [...el.getClientRects()]).some(misfit))
						found.push(`"${node.textContent!.trim()}" ${inside ? 'runs out of' : 'runs over'} ${el.getAttribute('aria-label') ?? (el.textContent!.trim() || el.id)}`);
				}
		}
		return [...new Set(found)];
	}, scope);

/** Finishes the ride on /ride: Finish, then the question's own Finish. */
export async function finishRide(page: Page) {
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	const ask = page.getByRole('alertdialog', { name: 'Finish this ride?' });
	await ask.getByRole('button', { name: 'Finish', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Start a new ride', exact: true })).toBeVisible();
	await expect(page.getByText(/^(Uploaded$|Saved on this phone\. It will be sent when you’re back online\.)/)).toBeVisible();
}

/** Moves the page's fake clock (page.clock.install) a second at a time, so the recorder ticks once each. */
export async function seconds(page: Page, n: number) {
	for (let i = 0; i < n; i++) await page.clock.runFor(1000);
}

export type DeviceSample = { rideId: string; i: number; seq?: number; sample: { tMs?: number; gap?: boolean; distance?: number } };
export type DeviceRide = { id: string; state: string; gpsOnly?: boolean; chunkCount?: number; summary?: { distanceM?: number; elapsedS?: number } };
export type DeviceEntry = { method: string; state: string; group?: string; userId: string };
export type DeviceShare = { id: string; rideId: string };

/** What this device holds for the person whose database name is given, or for the one person when there is one. */
export const onDevice = (page: Page, userId?: string) =>
	page.evaluate(
		async ({ prefix, userId }) => {
			const names = (await indexedDB.databases()).flatMap((d) => (d.name?.startsWith(prefix) ? [d.name] : []));
			const name = userId === undefined ? names[0] : `${prefix}${encodeURIComponent(userId)}`;
			if (userId === undefined && names.length !== 1) throw new Error(`${names.length} databases on this device`);
			const db = await new Promise<IDBDatabase>((resolve, reject) => {
				const open = indexedDB.open(name);
				open.onsuccess = () => resolve(open.result);
				open.onerror = () => reject(open.error);
			});
			const all = (store: string) =>
				new Promise<unknown[]>((resolve, reject) => {
					const get = db.transaction(store).objectStore(store).getAll();
					get.onsuccess = () => resolve(get.result);
					get.onerror = () => reject(get.error);
				});
			try {
				return {
					rides: await all('rides'),
					samples: await all('samples'),
					entries: await all('__outbox'),
					shares: await all('shares')
				};
			} finally {
				db.close();
			}
		},
		{ prefix: 'tk:trackstand:u:', userId }
	) as Promise<{ rides: DeviceRide[]; samples: DeviceSample[]; entries: DeviceEntry[]; shares: DeviceShare[] }>;

/** Puts a row in the one person's local shares collection, as a mint on the ride screen keeps it. */
export const keepShare = (page: Page, row: DeviceShare & { withLocation: boolean; expiresAt: number }) =>
	page.evaluate(async (row) => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('shares', 'readwrite');
			tx.objectStore('shares').put(row);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	}, row);

/**
 * Moves the open ride by ms, as a clock that was set would. Call it right before the page that records it is left: that
 * page still knows the old start.
 */
export const moveRide = (page: Page, ms: number) =>
	page.evaluate(async (ms) => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('rides', 'readwrite');
			const rides = tx.objectStore('rides');
			const all = rides.getAll();
			all.onsuccess = () => {
				for (const r of all.result) if (r.state !== 'finished') rides.put({ ...r, startedAt: r.startedAt + ms });
			};
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	}, ms);

/** Moves the open ride so far back that its last second is too old for a page load to go on with it by itself. */
export const leftLongAgo = (page: Page) => moveRide(page, -600_000);

/** Every page of context writes down what it speaks, for `said`, and each utterance ends at once. */
export const hearSpeech = (context: BrowserContext) =>
	context.addInitScript(() => {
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
export const said = (page: Page) => page.evaluate(() => (window as { __said?: string[] }).__said!);

/** The next post to url (a glob) is carried out, and its answer reaches the page once the returned function is called. */
export async function holdAnswer(page: Page, url: string): Promise<() => void> {
	let answer!: () => void;
	const asked = new Promise<void>((resolve) => (answer = resolve));
	await page.route(
		url,
		async (route) => {
			const response = await route.fetch({ maxRedirects: 0 });
			await asked;
			await route.fulfill({ response });
		},
		{ times: 1 }
	);
	return answer;
}

/** Empties the one person's outbox behind the app's back, as a "Send again" or a Delete cut off in the middle did. */
export const dropEntries = (page: Page) =>
	page.evaluate(async () => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('__outbox', 'readwrite');
			tx.objectStore('__outbox').clear();
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});

/** Every other read and write of these collections of the one person waits, until freeStore or until the page is left. */
export const holdStore = (page: Page, ...collections: [string, ...string[]]) =>
	page.evaluate(async (collections) => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		db.onversionchange = () => db.close();
		const w = window as { __held?: boolean };
		w.__held = true;
		const store = db.transaction(collections, 'readwrite').objectStore(collections[0]);
		await new Promise<void>((resolve) => {
			const again = () => {
				store.count().onsuccess = () => {
					resolve();
					if (w.__held) again();
					else db.close();
				};
			};
			again();
		});
	}, collections);

export const freeStore = (page: Page) => page.evaluate(() => void ((window as { __held?: boolean }).__held = false));

/** The procedure's method name, from an outbox entry. */
export const methodOf = (e: DeviceEntry) => e.method.split('/').at(-1);

/** Makes the ride's CreateRide one the API refuses (kind unspecified), as if the phone had sent a bad one. */
export const refuseCreateRide = (page: Page) =>
	page.evaluate(async () => {
		const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('tk:trackstand:u:'))!.name!;
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(name);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction('__outbox', 'readwrite');
			const cursor = tx.objectStore('__outbox').openCursor();
			cursor.onsuccess = () => {
				const c = cursor.result;
				if (!c) return;
				const v = c.value as { method: string; body: { kind?: string } };
				if (v.method.endsWith('/CreateRide')) c.update({ ...v, body: { ...v.body, kind: 'RIDE_KIND_UNSPECIFIED' } });
				c.continue();
			};
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});

export type SeedSample = {
	t_ms: number;
	lat?: number;
	lon?: number;
	speed?: number;
	distance?: number;
	hr?: number;
	cadence?: number;
	power?: number;
	gap?: boolean;
};

/** A finished ride made on the server through the outbox route: its samples in chunks of 60. Returns the ride's id. */
export async function seedRide(
	request: APIRequestContext,
	ride: { kind: 'RIDE_KIND_STATIC' | 'RIDE_KIND_ROUTE'; startedAt: string; name?: string; samples: SeedSample[] }
) {
	const rideId = id();
	const chunks = Math.ceil(ride.samples.length / 60);
	const last = ride.samples.at(-1)?.t_ms ?? 0;
	await upload(request, [
		{
			method: 'CreateRide',
			body: {
				id: rideId,
				kind: ride.kind,
				started_at: ride.startedAt,
				name: ride.name ?? '',
				settings: { wheel_mm: WHEEL_MM, zone_floors: [95, 114, 133, 152, 171] }
			}
		}
	]);
	for (let seq = 0; seq < chunks; seq++)
		await upload(request, [
			{ method: 'AppendRideChunk', body: { ride_id: rideId, seq, samples: ride.samples.slice(seq * 60, seq * 60 + 60) } }
		]);
	await upload(request, [
		{
			method: 'FinishRide',
			body: { ride_id: rideId, chunk_count: chunks, ended_at: new Date(Date.parse(ride.startedAt) + last).toISOString() }
		}
	]);
	return rideId;
}
