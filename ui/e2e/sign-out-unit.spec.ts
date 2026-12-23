import { expect, test } from '@playwright/test';
import { create, toJson } from '@bufbuild/protobuf';
import { OfflineError } from '@hom3lab/tenant-kit-ui/offline';
import { RideKind, RideSettingsSchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import type { RideRow } from '../src/lib/ride/chunks';
import { unfinishedRide } from '../src/lib/ride/sign-out';
import { collections } from '../src/lib/offline/collections';
import { FakeStore } from './fake-store';

// What a sign-out asks about: the ride left open on this phone, whether it can be finished, and a store that is silent.

const settings = toJson(RideSettingsSchema, create(RideSettingsSchema, { wheelMm: 2105 }));
const row = (id: string, state: RideRow['state'], startedAt = 1): RideRow => ({ id, kind: RideKind.STATIC, name: '', startedAt, settings, state });
const sample = (rideId: string, i: number) => ({ rideId, i, sample: toJson(SampleSchema, create(SampleSchema, { tMs: i * 1000 })) });
const free = { elsewhere: async () => false };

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
	expect(await unfinishedRide(await holding(row('a', 'finished')), free)).toBeUndefined();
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

test('a store that refuses or never answers asks nothing', async () => {
	const refusing = await holding(row('a', 'recording'));
	refusing.list = async () => {
		throw new OfflineError('storage_unavailable', 'refused');
	};
	expect(await unfinishedRide(refusing, free)).toBeUndefined();
	const readRefused = await holding(row('a', 'recording'));
	readRefused.read = async () => {
		throw new OfflineError('storage_unavailable', 'refused');
	};
	expect(await unfinishedRide(readRefused, free)).toBeUndefined();
	const silent = await holding(row('a', 'recording'));
	silent.list = () => new Promise(() => undefined);
	expect(await unfinishedRide(silent, free, 50)).toBeUndefined();
});
