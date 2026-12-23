import { expect, test } from '@playwright/test';
import { create, toJson } from '@bufbuild/protobuf';
import { OfflineError } from '@hom3lab/tenant-kit-ui/offline';
import { RideKind, RideSettingsSchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { finishRide, finishRideMessage, type RideRow } from '../src/lib/ride/chunks';
import { unfinishedRide } from '../src/lib/ride/sign-out';
import { collections } from '../src/lib/offline/collections';
import { FakeStore } from './fake-store';

// What a sign-out asks about: the ride left open on this phone, whether it can be finished, a finished one that nothing
// would send, and a store that is late.

const settings = toJson(RideSettingsSchema, create(RideSettingsSchema, { wheelMm: 2105 }));
const row = (id: string, state: RideRow['state'], startedAt = 1): RideRow => ({ id, kind: RideKind.STATIC, name: '', startedAt, settings, state });
const sample = (rideId: string, i: number) => ({ rideId, i, sample: toJson(SampleSchema, create(SampleSchema, { tMs: i * 1000 })) });
const free = { elsewhere: async () => false };
const refuse = async () => {
	throw new OfflineError('storage_unavailable', 'refused');
};
const never = () => new Promise<never>(() => undefined);

/** A finished ride's samples are here until it is uploaded. */
async function holding(...rows: RideRow[]) {
	const store = new FakeStore(collections);
	await store.write((tx) => {
		for (const r of rows) {
			tx.put('rides', r);
			for (let i = 0; i < 3; i++) tx.put('samples', sample(r.id, i));
		}
	});
	return store;
}

test('no ride left open: nothing to ask', async () => {
	expect(await unfinishedRide(await holding(), free)).toBeUndefined();
	const uploaded = await holding();
	await uploaded.write((tx) => tx.put('rides', row('a', 'finished')));
	expect(await unfinishedRide(uploaded, free)).toBeUndefined();
	// Still in the outbox: the kit's own question is about that one.
	const waiting = await holding(row('a', 'finished'));
	await waiting.write((tx) => tx.enqueue(finishRide, finishRideMessage('a', 1, 3), { group: 'a' }));
	expect(await unfinishedRide(waiting, free)).toBeUndefined();
});

test('a finished ride that nothing would send, after one left open', async () => {
	expect(await unfinishedRide(await holding(row('a', 'finished')), free)).toEqual({ id: 'a', why: 'unsent' });
	expect(await unfinishedRide(await holding(row('a', 'finished', 2), row('b', 'paused')), free)).toEqual({ id: 'b', why: 'left' });
	const late = await holding(row('a', 'finished'));
	late.entries = never;
	expect(await unfinishedRide(late, free, 50)).toBe('silent');
});

test('a ride left recording or paused, the newest first', async () => {
	for (const state of ['recording', 'paused'] as const)
		expect(await unfinishedRide(await holding(row('a', state), row('b', 'finished', 2)), free)).toEqual({ id: 'a', why: 'left' });
	expect(await unfinishedRide(await holding(row('a', 'paused'), row('b', 'recording', 2)), free)).toEqual({ id: 'b', why: 'left' });
});

test('a ride another tab records', async () => {
	const store = await holding(row('a', 'recording'));
	expect(await unfinishedRide(store, { elsewhere: async () => true })).toEqual({ id: 'a', why: 'elsewhere' });
});

test('a ride whose settings or samples cannot be read cannot be finished', async () => {
	const badSettings = await holding({ ...row('a', 'recording'), settings: { wheelMm: 'wide' } });
	expect(await unfinishedRide(badSettings, free)).toEqual({ id: 'a', why: 'unreadable' });
	const badSample = await holding(row('a', 'recording'));
	await badSample.write((tx) => tx.put('samples', { rideId: 'a', i: 1, sample: { tMs: 'soon' } }));
	expect(await unfinishedRide(badSample, free)).toEqual({ id: 'a', why: 'unreadable' });
});

test('a store that does not say whether a ride is open is silent, not empty', async () => {
	for (const list of [refuse, never]) {
		const store = await holding(row('a', 'recording'));
		store.list = list;
		expect(await unfinishedRide(store, free, 50)).toBe('silent');
	}
});

test('a ride that was found is asked about, whatever the store or the lock answers next, or if they never do', async () => {
	for (const next of [refuse, never]) {
		const noRow = await holding(row('a', 'recording'));
		noRow.read = next;
		expect(await unfinishedRide(noRow, free, 50)).toEqual({ id: 'a', why: 'left' });

		const noSamples = await holding(row('a', 'recording'));
		const list = noSamples.list.bind(noSamples);
		noSamples.list = ((name: string) => (name === 'samples' ? next() : list(name))) as typeof noSamples.list;
		expect(await unfinishedRide(noSamples, free, 50)).toEqual({ id: 'a', why: 'left' });

		expect(await unfinishedRide(await holding(row('a', 'recording')), { elsewhere: next }, 50)).toEqual({ id: 'a', why: 'left' });
	}
});
