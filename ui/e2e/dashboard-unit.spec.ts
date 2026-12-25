import { create, fromJson, toJson, type JsonValue, type MessageInitShape } from '@bufbuild/protobuf';
import { timestampFromDate } from '@bufbuild/protobuf/wkt';
import { expect, test } from '@playwright/test';
import {
	LayoutSchema,
	ProfileSchema,
	SaveProfileRequestSchema,
	TileKind,
	TileSize,
	type Layout
} from '../src/lib/gen/trackstand/v1/profile_pb';
import { RideKind, RideSummarySchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { collections } from '../src/lib/offline/collections';
import {
	addPage,
	addTile,
	canAddTile,
	canMoveTile,
	canRemovePage,
	MAX_TILES,
	movePage,
	moveTile,
	removePage,
	removeTile,
	resizeTile
} from '../src/lib/ride/dashboard/layout';
import { power3s, tileName, tileShown, tileUnit, TRACK_TILE_POINTS, trackPoints, type TileContext } from '../src/lib/ride/dashboard/tiles';
import { summaryFigures } from '../src/lib/ride/history';
import {
	keptProfile,
	profileApplied,
	ProfileChanged,
	REPLACED,
	replaceStaleProfile,
	saveProfile,
	syncProfile,
	type ProfileRow
} from '../src/lib/ride/profile-sync';
import type { LiveFigures } from '../src/lib/ride/recorder';
import { FakeStore } from './fake-store';

// The dashboard (design § 8) without a browser: the editor's layout edits, what each tile shows, and the profile's
// save through the outbox with its stale_profile answer.
const { SPEED, DISTANCE, HEART_RATE, CADENCE, POWER, POWER_3S, TRACK, CLOCK, HR_ZONE, ASCENT } = {
	SPEED: TileKind.SPEED,
	DISTANCE: TileKind.DISTANCE,
	HEART_RATE: TileKind.HEART_RATE,
	CADENCE: TileKind.CADENCE,
	POWER: TileKind.POWER,
	POWER_3S: TileKind.POWER_3S,
	TRACK: TileKind.TRACK,
	CLOCK: TileKind.CLOCK,
	HR_ZONE: TileKind.HR_ZONE,
	ASCENT: TileKind.ASCENT
};

const layoutOf = (...pages: TileKind[][]): Layout =>
	create(LayoutSchema, { pages: pages.map((kinds) => ({ tiles: kinds.map((kind) => ({ kind, size: TileSize.TILE_SIZE_1X1 })) })) });
const kinds = (l: Layout) => l.pages.map((p) => p.tiles.map((t) => t.kind));

test.describe('layout edits', () => {
	test('add, remove and resize a tile, leaving the input as it was', () => {
		const before = layoutOf([SPEED]);
		const added = addTile(before, 0, POWER);
		expect(kinds(added)).toEqual([[SPEED, POWER]]);
		expect(kinds(before)).toEqual([[SPEED]]);
		expect(added.pages[0].tiles[1].size).toBe(TileSize.TILE_SIZE_1X1);
		const big = resizeTile(added, { page: 0, tile: 1 }, TileSize.TILE_SIZE_2X2);
		expect(big.pages[0].tiles[1].size).toBe(TileSize.TILE_SIZE_2X2);
		expect(added.pages[0].tiles[1].size).toBe(TileSize.TILE_SIZE_1X1);
		expect(kinds(removeTile(big, { page: 0, tile: 0 }))).toEqual([[POWER]]);
	});

	test('a page holds at most 16 tiles', () => {
		const full = layoutOf(Array<TileKind>(MAX_TILES).fill(SPEED));
		expect(canAddTile(full, 0)).toBe(false);
		expect(addTile(full, 0, POWER)).toBe(full);
	});

	test('moving a tile earlier or later goes within its page, then across to the next page', () => {
		const l = layoutOf([SPEED, DISTANCE], [POWER]);
		expect(kinds(moveTile(l, { page: 0, tile: 1 }, -1))).toEqual([[DISTANCE, SPEED], [POWER]]);
		expect(kinds(moveTile(l, { page: 0, tile: 1 }, 1))).toEqual([[SPEED], [DISTANCE, POWER]]);
		expect(kinds(moveTile(l, { page: 1, tile: 0 }, -1))).toEqual([[SPEED, DISTANCE, POWER], []]);
		expect(canMoveTile(l, { page: 0, tile: 0 }, -1)).toBe(false);
		expect(canMoveTile(l, { page: 1, tile: 0 }, 1)).toBe(false);
		expect(moveTile(l, { page: 0, tile: 0 }, -1)).toBe(l);
	});

	test('pages are added at the end, moved and removed; the last page stays', () => {
		const l = addPage(layoutOf([SPEED]));
		expect(kinds(l)).toEqual([[SPEED], []]);
		const moved = movePage(addTile(l, 1, POWER), 1, -1);
		expect(kinds(moved)).toEqual([[POWER], [SPEED]]);
		expect(kinds(removePage(moved, 0))).toEqual([[SPEED]]);
		const one = layoutOf([SPEED]);
		expect(canRemovePage(one)).toBe(false);
		expect(removePage(one, 0)).toBe(one);
		expect(movePage(one, 0, 1)).toBe(one);
	});

	test('at most 8 pages', () => {
		let l = layoutOf([SPEED]);
		for (let i = 0; i < 10; i++) l = addPage(l);
		expect(l.pages).toHaveLength(8);
	});
});

test.describe('tiles', () => {
	const figures = (samples: MessageInitShape<typeof SampleSchema>[], summary: MessageInitShape<typeof RideSummarySchema> = {}): LiveFigures => {
		const all = samples.map((s) => create(SampleSchema, s));
		return { elapsedMs: 65_000, sample: all.at(-1), summary: create(RideSummarySchema, summary), samples: all };
	};
	const ctx = (f: LiveFigures, over: Partial<TileContext> = {}): TileContext => ({
		figures: f,
		units: 'metric',
		rideKind: RideKind.STATIC,
		zoneFloors: [95, 114, 133, 152, 171],
		nowMs: new Date(2026, 11, 17, 7, 5).getTime(),
		sensors: [],
		...over
	});

	test('a tile shows its figure while its source gives one', () => {
		const f = figures([{ speed: 8, distance: 520, hr: 140, cadence: 90, power: 200, alt: 12 }], { distanceM: 520, hasDistance: true, ascentM: 7, hasAscent: true });
		const at = (kind: TileKind) => tileShown(kind, ctx(f));
		expect(at(SPEED)).toEqual({ show: 'value', value: '28.8' });
		expect(at(DISTANCE)).toEqual({ show: 'value', value: '0.52' });
		expect(at(HEART_RATE)).toEqual({ show: 'value', value: '140' });
		expect(at(HR_ZONE)).toEqual({ show: 'words', value: 'Zone 3' });
		expect(at(CADENCE)).toEqual({ show: 'value', value: '90' });
		expect(at(POWER)).toEqual({ show: 'value', value: '200' });
		expect(at(ASCENT)).toEqual({ show: 'value', value: '7' });
		expect(at(CLOCK)).toEqual({ show: 'value', value: '07:05' });
		expect(at(TileKind.RIDE_TIME)).toEqual({ show: 'value', value: '0:01:05' });
	});

	test('the unit stands with the name of a tile, in the units of the rider', () => {
		expect([SPEED, DISTANCE, ASCENT, HEART_RATE, CADENCE, POWER].map((k) => tileUnit(k, 'metric'))).toEqual(['km/h', 'km', 'm', 'bpm', 'rpm', 'W']);
		expect([TileKind.AVG_SPEED, DISTANCE, ASCENT, POWER_3S].map((k) => tileUnit(k, 'imperial'))).toEqual(['mph', 'mi', 'ft', 'W']);
		for (const kind of [HR_ZONE, CLOCK, TRACK, TileKind.RIDE_TIME, TileKind.SENSORS]) expect(tileUnit(kind, 'metric')).toBeUndefined();
	});

	test("a reading whose source is absent shows the missing source's name, never the last number", () => {
		// Heart rate, cadence and power were there a second ago; the newest sample has none of them.
		const f = figures([{ speed: 8, hr: 140, cadence: 90, power: 200 }, { speed: 8 }]);
		expect(tileShown(HEART_RATE, ctx(f))).toEqual({ show: 'missing', source: 'Heart rate sensor' });
		expect(tileShown(HR_ZONE, ctx(f))).toEqual({ show: 'missing', source: 'Heart rate sensor' });
		expect(tileShown(CADENCE, ctx(f))).toEqual({ show: 'missing', source: 'Cadence sensor' });
		expect(tileShown(POWER, ctx(f))).toEqual({ show: 'missing', source: 'Power meter' });
		expect(tileShown(POWER_3S, ctx(f))).toEqual({ show: 'missing', source: 'Power meter' });
		expect(tileShown(TRACK, ctx(f))).toEqual({ show: 'missing', source: 'GPS' });
		const none = figures([{}]);
		expect(tileShown(SPEED, ctx(none))).toEqual({ show: 'missing', source: 'Speed sensor' });
		expect(tileShown(SPEED, ctx(none, { rideKind: RideKind.ROUTE }))).toEqual({ show: 'missing', source: 'GPS' });
	});

	test('a dropout mid-ride: the ride figures stay, the readings dash', () => {
		// The wheel sensor gave speed and distance, then went silent; so did the GPS altitude.
		const f = figures([{ speed: 8, distance: 500, alt: 10 }, { speed: 10, distance: 510, alt: 20 }, {}], {
			distanceM: 510,
			hasDistance: true,
			avgSpeed: 9,
			maxSpeed: 10,
			ascentM: 10,
			hasAscent: true,
			movingS: 2
		});
		expect(tileShown(SPEED, ctx(f))).toEqual({ show: 'missing', source: 'Speed sensor' });
		expect(tileShown(DISTANCE, ctx(f))).toEqual({ show: 'value', value: '0.51' });
		expect(tileShown(TileKind.AVG_SPEED, ctx(f))).toEqual({ show: 'value', value: '32.4' });
		expect(tileShown(TileKind.MAX_SPEED, ctx(f))).toEqual({ show: 'value', value: '36.0' });
		expect(tileShown(ASCENT, ctx(f))).toEqual({ show: 'value', value: '10' });
		expect(tileShown(TileKind.MOVING_TIME, ctx(f))).toEqual({ show: 'value', value: '0:00:02' });
	});

	test('a ride that never had a source dashes its ride figures too', () => {
		// A static ride with heart rate only: no wheel source, no altitude, ever.
		const f = figures([{ hr: 120 }, { hr: 121 }]);
		for (const kind of [DISTANCE, TileKind.AVG_SPEED, TileKind.MAX_SPEED])
			expect(tileShown(kind, ctx(f))).toEqual({ show: 'missing', source: 'Speed sensor' });
		expect(tileShown(ASCENT, ctx(f))).toEqual({ show: 'missing', source: 'GPS' });
		expect(tileShown(TileKind.RIDE_TIME, ctx(f))).toEqual({ show: 'value', value: '0:01:05' });
		expect(tileShown(TileKind.MOVING_TIME, ctx(f))).toEqual({ show: 'value', value: '0:00:00' });
	});

	test('in a pause the readings dash and the ride figures stay', () => {
		const f = figures([{ speed: 8, distance: 520, hr: 140, cadence: 90, power: 200 }], { distanceM: 520, hasDistance: true, avgSpeed: 8 });
		const at = (kind: TileKind) => tileShown(kind, ctx(f, { paused: true }));
		for (const kind of [SPEED, HEART_RATE, HR_ZONE, CADENCE, POWER, POWER_3S]) expect(at(kind)).toEqual({ show: 'value', value: '—' });
		expect(at(DISTANCE)).toEqual({ show: 'value', value: '0.52' });
		expect(at(TileKind.AVG_SPEED)).toEqual({ show: 'value', value: '28.8' });
		expect(at(TileKind.RIDE_TIME)).toEqual({ show: 'value', value: '0:01:05' });
	});

	test('3 s power is the mean of the newest three samples with power', () => {
		const s = [{ power: 100 }, { power: 200 }, {}, { power: 301 }, { power: 400 }].map((p) => create(SampleSchema, p));
		expect(power3s(s)).toBe(300);
		expect(power3s(s.slice(0, 1))).toBe(100);
		expect(power3s([])).toBeUndefined();
		expect(tileShown(POWER_3S, ctx(figures([{ power: 100 }, { power: 200 }, { power: 300 }, { power: 401 }])))).toEqual({
			show: 'value',
			value: '300'
		});
	});

	test('the track tile draws the fixes so far, breaking after a gap and leaving rough fixes out', () => {
		const pts = trackPoints(
			[
				{ lat: 51, lon: 0 },
				{},
				{ lat: 51.001, lon: 0.001 },
				{ lat: 51.002, lon: 0.002, accuracy: 80 },
				{ gap: true },
				{ lat: 51.003, lon: 0.003 }
			].map((s) => create(SampleSchema, s))
		);
		expect(pts).toEqual([
			{ lat: 51, lon: 0, breakBefore: false },
			{ lat: 51.001, lon: 0.001, breakBefore: false },
			{ lat: 51.003, lon: 0.003, breakBefore: true }
		]);
		expect(tileShown(TRACK, ctx(figures([{ lat: 51, lon: 0 }])))).toEqual({
			show: 'track',
			points: [{ lat: 51, lon: 0, breakBefore: false }]
		});
	});

	test('the track tile draws at most its point budget of a long ride, keeping every break, the start and the end', () => {
		expect(TRACK_TILE_POINTS).toBe(1000);
		const n = 40_000;
		const gapsAt = new Set([5_000, 12_345, 30_000]);
		const samples = [...Array(n).keys()].map((i) =>
			create(SampleSchema, { lat: 51 + i * 1e-5, lon: i * 1e-5, gap: gapsAt.has(i) })
		);
		const pts = trackPoints(samples);
		expect(pts.length).toBeLessThanOrEqual(TRACK_TILE_POINTS);
		expect(pts.length).toBeGreaterThan(TRACK_TILE_POINTS * 0.9);
		expect(pts[0]).toEqual({ lat: 51, lon: 0, breakBefore: false });
		expect(pts.at(-1)).toEqual({ lat: 51 + (n - 1) * 1e-5, lon: (n - 1) * 1e-5, breakBefore: false });
		// Each break, and the point drawn before it is the one just before the gap.
		const breaks = pts.flatMap((p, k) => (p.breakBefore ? [k] : []));
		expect(breaks.map((k) => Math.round((pts[k].lat - 51) / 1e-5))).toEqual([...gapsAt]);
		expect(breaks.map((k) => Math.round((pts[k - 1].lat - 51) / 1e-5))).toEqual([...gapsAt].map((i) => i - 1));
		for (let k = 1; k < pts.length; k++) expect(pts[k].lat).toBeGreaterThan(pts[k - 1].lat);
	});

	test('the sensors tile lists each sensor and its state in words', () => {
		const sensors = [{ name: 'Fake heart rate', state: 'lost' as const }];
		expect(tileShown(TileKind.SENSORS, ctx(figures([{}]), { sensors }))).toEqual({ show: 'sensors', rows: sensors });
	});
});

test.describe('profile sync', () => {
	const SAVE = '/trackstand.v1.TrackstandService/SaveProfile';
	const at = (iso: string) => timestampFromDate(new Date(iso));
	const serverProfile = (updated: string | undefined, layout = layoutOf([SPEED])) =>
		create(ProfileSchema, { wheelMm: 2105, staticLayout: layout, routeLayout: layout, updatedAt: updated ? at(updated) : undefined });

	let served: JsonValue | undefined;
	// The worker runs every spec: the real fetch comes back after each test.
	const realFetch = globalThis.fetch;
	test.afterEach(() => {
		globalThis.fetch = realFetch;
	});
	test.beforeEach(() => {
		served = undefined;
		globalThis.fetch = (async (url: string) => {
			expect(url).toBe('/api/profile');
			return served === undefined
				? new Response('', { status: 503 })
				: new Response(JSON.stringify(served), { headers: { 'content-type': 'application/json' } });
		}) as typeof fetch;
	});

	async function storeWith(p: ReturnType<typeof serverProfile>) {
		const store = new FakeStore(collections);
		served = toJson(ProfileSchema, p);
		await syncProfile(store);
		return store;
	}

	test('a save keeps the profile on this phone and queues SaveProfile from the stored version', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		const kept = (await keptProfile(store))!;
		await saveProfile(store, kept.profile, { staticLayout: layoutOf([POWER]) });
		expect(kinds((await keptProfile(store))!.profile.staticLayout!)).toEqual([[POWER]]);
		const [entry, ...rest] = await store.entries();
		expect(rest).toEqual([]);
		expect(entry.method).toBe(SAVE);
		expect(entry.group).toBe('profile');
		const req = fromJson(SaveProfileRequestSchema, entry.body);
		expect(req.baseUpdatedAt).toEqual(at('2026-12-17T08:00:00Z'));
		expect(kinds(req.profile!.staticLayout!)).toEqual([[POWER]]);
	});

	test("a new rider's first save names no base version", async () => {
		const store = await storeWith(serverProfile(undefined));
		await saveProfile(store, (await keptProfile(store))!.profile, {});
		const [entry] = await store.entries();
		expect(fromJson(SaveProfileRequestSchema, entry.body).baseUpdatedAt).toBeUndefined();
	});

	test('a second save before the first is sent replaces it, from the same base', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		const kept = (await keptProfile(store))!;
		await saveProfile(store, kept.profile, { staticLayout: layoutOf([POWER]) });
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([CADENCE]) });
		const entries = await store.entries();
		expect(entries).toHaveLength(1);
		const req = fromJson(SaveProfileRequestSchema, entries[0].body);
		expect(req.baseUpdatedAt).toEqual(at('2026-12-17T08:00:00Z'));
		expect(kinds(req.profile!.staticLayout!)).toEqual([[CADENCE]]);
	});

	test('a save changes its own fields only, on the profile as it is kept by then', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		const read = (await keptProfile(store))!.profile;
		// Another tab saved the other dashboard, and that save waits.
		await saveProfile(store, read, { routeLayout: layoutOf([CADENCE]) });
		const next = await saveProfile(store, read, { staticLayout: layoutOf([POWER]) });
		expect([kinds(next.staticLayout!), kinds(next.routeLayout!)]).toEqual([[[POWER]], [[CADENCE]]]);
		const [entry, ...rest] = await store.entries();
		expect(rest).toEqual([]);
		const sent = fromJson(SaveProfileRequestSchema, entry.body).profile!;
		expect([kinds(sent.staticLayout!), kinds(sent.routeLayout!)]).toEqual([[[POWER]], [[CADENCE]]]);
	});

	test('a save of fields that were changed since the screen read them is refused, and nothing is written', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		const read = (await keptProfile(store))!.profile;
		await saveProfile(store, read, { wheelMm: 2200, wheelConfirmed: true });
		const before = await store.entries();
		const refused = await saveProfile(store, read, { wheelMm: 2105, wheelConfirmed: true }).catch((e: unknown) => e);
		expect(refused).toBeInstanceOf(ProfileChanged);
		expect((refused as ProfileChanged).kept.wheelMm).toBe(2200);
		expect(await store.entries()).toEqual(before);
		expect((await keptProfile(store))!.profile.wheelMm).toBe(2200);
	});

	test('two saves of one dashboard at once: the second is refused', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		const read = (await keptProfile(store))!.profile;
		const saves = await Promise.allSettled([POWER, CADENCE].map((k) => saveProfile(store, read, { staticLayout: layoutOf([k]) })));
		expect(saves.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
		expect(kinds((await keptProfile(store))!.profile.staticLayout!)).toEqual([[POWER]]);
	});

	test('a save made while an earlier one is stuck replaces it: the older one never applies after it', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([POWER]) });
		const [first] = await store.entries();
		store.stick(first.id);
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([CADENCE]) });
		const entries = await store.entries();
		expect(entries).toHaveLength(1);
		expect(entries[0].id).not.toBe(first.id);
		const req = fromJson(SaveProfileRequestSchema, entries[0].body);
		expect(req.baseUpdatedAt).toEqual(at('2026-12-17T08:00:00Z'));
		expect(kinds(req.profile!.staticLayout!)).toEqual([[CADENCE]]);
	});

	test('once applied, the profile on this phone carries the version the server returned', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([POWER]) });
		const [entry] = await store.entries();
		await store.acknowledge(entry.id, profileApplied, { updatedAt: '2026-12-17T09:00:00Z' });
		const kept = (await keptProfile(store))!;
		expect(kept.profile.updatedAt).toEqual(at('2026-12-17T09:00:00Z'));
		expect(kinds(kept.profile.staticLayout!)).toEqual([[POWER]]);
		// The next save starts from it.
		await saveProfile(store, kept.profile, {});
		expect(fromJson(SaveProfileRequestSchema, (await store.entries())[0].body).baseUpdatedAt).toEqual(at('2026-12-17T09:00:00Z'));
	});

	test('an online start keeps the edit on this phone while its save waits', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([POWER]) });
		const kept = (await syncProfile(store))!;
		expect(kinds(kept.profile.staticLayout!)).toEqual([[POWER]]);
	});

	test("a save refused as stale is dropped, and the server's profile is taken", async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([POWER]) });
		const [entry] = await store.entries();
		// Another device saved first.
		served = toJson(ProfileSchema, serverProfile('2026-12-17T10:00:00Z', layoutOf([CADENCE])));
		expect(await replaceStaleProfile(store)).toBeUndefined();
		store.refuse(entry.id, 'stale_profile');
		const replaced = (await replaceStaleProfile(store))!;
		expect(kinds(replaced.profile.staticLayout!)).toEqual([[CADENCE]]);
		expect(kinds((await keptProfile(store))!.profile.staticLayout!)).toEqual([[CADENCE]]);
		expect(await store.entries()).toEqual([]);
		expect(REPLACED).toBe('Your settings were changed on another device. Those are shown now.');
	});

	test('a stale refusal waits for the server to answer before anything is dropped', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, { staticLayout: layoutOf([POWER]) });
		const [entry] = await store.entries();
		store.refuse(entry.id, 'stale_profile');
		served = undefined;
		expect(await replaceStaleProfile(store)).toBeUndefined();
		expect(await store.entries()).toHaveLength(1);
		const row = await store.read<ProfileRow>('profile', 'me');
		expect(kinds(fromJson(ProfileSchema, row!.profile).staticLayout!)).toEqual([[POWER]]);
	});

	test('another refusal of the save is left for the sync sheet', async () => {
		const store = await storeWith(serverProfile('2026-12-17T08:00:00Z'));
		await saveProfile(store, (await keptProfile(store))!.profile, {});
		const [entry] = await store.entries();
		store.refuse(entry.id, 'invalid_argument');
		expect(await replaceStaleProfile(store)).toBeUndefined();
		expect(await store.entries()).toHaveLength(1);
	});
});

test('the ascent says that it is approximate, on a tile and in the summary of a ride', () => {
	expect(tileName(TileKind.ASCENT)).toBe('Approx. ascent');
	const summary = create(RideSummarySchema, { ascentM: 240, hasAscent: true });
	expect(summaryFigures(summary, 'metric').at(-1)).toEqual({ label: 'Approx. ascent', value: '240 m' });
});
