import { expect, test } from '@playwright/test';
import { create, fromJson, toJson, type JsonValue, type MessageInitShape } from '@bufbuild/protobuf';
import { writable } from 'svelte/store';
import {
	CreateRideRequestSchema,
	FinishRideRequestSchema,
	RideKind,
	RideSettingsSchema,
	RideSummarySchema,
	SampleSchema
} from '../src/lib/gen/trackstand/v1/rides_pb';
import { SnapshotState } from '../src/lib/gen/trackstand/v1/shares_pb';
import { createRideMessage, finishRideMessage, type RideRow } from '../src/lib/ride/chunks';
import { endLive, LIVE_EVERY_MS, snapshotOf, startLive, type LiveDeps, type LiveLinks } from '../src/lib/ride/live';
import type { LiveFigures } from '../src/lib/ride/recorder';
import { applied, collections } from '../src/lib/offline/collections';
import { liveLinks, revokeShare, type ShareRow } from '../src/lib/ride/shares';
import { FakeStore } from './fake-store';

// The live feed (design § 9) and the ride messages a link's mint carries, without a browser page.

const figures = (sample: MessageInitShape<typeof SampleSchema> | undefined): LiveFigures => ({
	elapsedMs: 61_900,
	sample: sample && create(SampleSchema, sample),
	summary: create(RideSummarySchema, { distanceM: 488, hasDistance: true }),
	samples: []
});

test('a snapshot holds ride time, distance and the latest readings; the position only with location', () => {
	const f = figures({ tMs: 61_000, speed: 8, hr: 140, cadence: 90, power: 200, lat: 51.5, lon: -0.12, accuracy: 4 });
	const without = snapshotOf(f, false);
	expect(without).toMatchObject({ rideTimeS: 61, tMs: 61_000, distanceM: 488, speed: 8, hr: 140, cadence: 90, power: 200 });
	expect([without.lat, without.lon, without.accuracy]).toEqual([undefined, undefined, undefined]);
	const withLoc = snapshotOf(f, true);
	expect([withLoc.lat, withLoc.lon, withLoc.accuracy]).toEqual([51.5, -0.12, 4]);
	// A reading the source did not give stays unset, never 0.
	const bare = snapshotOf(figures({ tMs: 3000 }), true);
	expect([bare.speed, bare.hr, bare.cadence, bare.power, bare.lat]).toEqual([undefined, undefined, undefined, undefined, undefined]);
	expect(snapshotOf(figures(undefined), false).tMs).toBe(0);
	expect(without.state).toBe(SnapshotState.RECORDING);
});

test('a paused ride says so, without speed, heart rate, cadence and power, at the position of its last second', () => {
	const f = figures({ tMs: 61_000, speed: 8, hr: 140, cadence: 90, power: 200, lat: 51.5, lon: -0.12, accuracy: 4 });
	const paused = snapshotOf(f, true, true);
	expect(paused).toMatchObject({ state: SnapshotState.PAUSED, rideTimeS: 61, tMs: 61_000, distanceM: 488 });
	expect([paused.speed, paused.hr, paused.cadence, paused.power]).toEqual([undefined, undefined, undefined, undefined]);
	// The server hides the end distance round the newest position it has: without this one it would draw up to an older one.
	expect([paused.lat, paused.lon, paused.accuracy]).toEqual([51.5, -0.12, 4]);
	expect(snapshotOf(f, false, true).lat).toBeUndefined();
});

test('a second without a fix, recorded or before a pause, sends the newest position the ride has, with location only', () => {
	const at = (tMs: number, fix?: [number, number, number]) =>
		create(SampleSchema, { tMs, ...(fix && { lat: fix[0], lon: fix[1], accuracy: fix[2] }) });
	const samples = [at(1000, [51.5, -0.12, 4]), at(2000, [51.6, -0.13, 6]), at(3000), at(4000)];
	const f: LiveFigures = { ...figures({ tMs: 4000, speed: 8 }), samples };
	for (const paused of [false, true]) {
		const snap = snapshotOf(f, true, paused);
		expect([snap.tMs, snap.lat, snap.lon, snap.accuracy]).toEqual([4000, 51.6, -0.13, 6]);
		expect(snapshotOf(f, false, paused).lat).toBeUndefined();
	}
});

function fakeDeps() {
	let tick: (() => void) | undefined;
	const posts: { path: string; body: JsonValue }[] = [];
	const deps: LiveDeps & { online_: boolean; fail: boolean } = {
		online_: true,
		fail: false,
		every(ms, fn) {
			expect(ms).toBe(LIVE_EVERY_MS);
			tick = fn;
			return () => (tick = undefined);
		},
		online() {
			return this.online_;
		},
		post(path, body) {
			posts.push({ path, body });
			return deps.fail ? Promise.reject(new Error('offline')) : Promise.resolve();
		}
	};
	return { deps, posts, tick: () => tick?.(), running: () => tick !== undefined };
}

test('the feed posts every 5 s while a link is live and the page online, with the position only when a link has it', async () => {
	const { deps, posts, tick, running } = fakeDeps();
	const fig = writable(figures({ tMs: 61_000, hr: 140, lat: 51.5, lon: -0.12 }));
	let links: ReturnType<LiveLinks>;
	const stop = startLive('ride-id-0123456789abcdef', fig, () => links, deps);
	tick();
	expect(posts).toEqual([]); // no live link
	links = { location: false, paused: false };
	tick();
	links = { location: true, paused: false };
	tick();
	deps.online_ = false;
	tick();
	expect(posts.map((p) => p.path)).toEqual(['/api/live', '/api/live']);
	expect(posts[0].body).toMatchObject({ ride_id: 'ride-id-0123456789abcdef', snapshot: { hr: 140, t_ms: 61000 } });
	expect((posts[0].body as { snapshot: Record<string, unknown> }).snapshot.lat).toBeUndefined();
	expect((posts[1].body as { snapshot: Record<string, unknown> }).snapshot.lat).toBe(51.5);
	links = { location: true, paused: true };
	deps.online_ = true;
	tick();
	expect(posts.pop()!.body).toMatchObject({ snapshot: { state: 'SNAPSHOT_STATE_PAUSED', t_ms: 61000, lat: 51.5 } });
	// A failed post is dropped: nothing is retried or thrown.
	deps.fail = true;
	tick();
	await Promise.resolve();
	expect(posts).toHaveLength(3);
	stop();
	expect(running()).toBe(false);
});

test('EndLive goes only when online', () => {
	const { deps, posts } = fakeDeps();
	deps.online_ = false;
	endLive('r', deps);
	deps.online_ = true;
	endLive('r', deps);
	expect(posts).toEqual([{ path: '/api/live/end', body: { ride_id: 'r' } }]);
});

test('a live link is neither revoked nor expired', () => {
	const rows: ShareRow[] = [
		{ id: 'a', rideId: 'r', withLocation: false, expiresAt: 2000 },
		{ id: 'b', rideId: 'r', withLocation: true, expiresAt: 2000, revoked: true },
		{ id: 'c', rideId: 'r', withLocation: true, expiresAt: 1000 }
	];
	expect(liveLinks(rows, 1000).map((r) => r.id)).toEqual(['a']);
});

test('a ride started at a fractional millisecond (the monotonic clock) encodes timestamps the server parses', () => {
	const row: RideRow = {
		id: 'ride-id-0123456789abcdef',
		kind: RideKind.ROUTE,
		name: '',
		startedAt: 1_797_499_582_062.400146,
		settings: toJson(RideSettingsSchema, create(RideSettingsSchema, { wheelMm: 2000 })),
		state: 'recording'
	};
	// Whole milliseconds: the fraction is dropped, so the timestamp is the floor's, to the millisecond.
	const created = toJson(CreateRideRequestSchema, createRideMessage(row)) as { startedAt: string };
	expect(created.startedAt).toBe(new Date(Math.floor(row.startedAt)).toISOString());
	expect(createRideMessage(row).startedAt!.nanos % 1_000_000).toBe(0);
	expect(() => fromJson(CreateRideRequestSchema, created)).not.toThrow();
	const endedAt = row.startedAt + 61_000.5;
	const finished = toJson(FinishRideRequestSchema, finishRideMessage(row.id, 1, endedAt)) as { endedAt: string };
	expect(finished.endedAt).toBe(new Date(Math.floor(endedAt)).toISOString());
	expect(finishRideMessage(row.id, 1, endedAt).endedAt!.nanos % 1_000_000).toBe(0);
	expect(() => fromJson(FinishRideRequestSchema, finished)).not.toThrow();
});

test('a revoke marks the link revoked and queues RevokeShare in the link\'s own group; applied, the row goes', async () => {
	const store = new FakeStore(collections);
	const row: ShareRow = { id: 'share-id-0123456789abcd', rideId: 'ride-id-0123456789abcdef', withLocation: true, expiresAt: 9e15 };
	await store.write((tx) => tx.put('shares', row));
	await revokeShare(store, row);
	expect(await store.read<ShareRow>('shares', row.id)).toEqual({ ...row, revoked: true });
	// Not the ride's group: "Send again" on the ride discards that one, and must never drop a revoke.
	expect(await store.entries({ group: row.rideId })).toEqual([]);
	const [entry] = await store.entries({ group: `share:${row.id}` });
	expect(entry.method).toBe('/trackstand.v1.TrackstandService/RevokeShare');
	expect(entry.body).toEqual({ shareId: row.id });
	await store.acknowledge(entry.id, applied[entry.method]);
	expect(await store.read('shares', row.id)).toBeUndefined();
});
