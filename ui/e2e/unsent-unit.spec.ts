import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { create, toJson } from '@bufbuild/protobuf';
import { OfflineError } from '@hom3lab/tenant-kit-ui/offline';
import { RideKind, RideSettingsSchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { collections, refusals, unsent } from '../src/lib/offline/collections';
import { finishRide, finishRideMessage, type RideRow } from '../src/lib/ride/chunks';
import { FakeStore } from './fake-store';

// What the sync status and its sheet say of a ride: the ones that nothing would send, and why one was refused.

const settings = toJson(RideSettingsSchema, create(RideSettingsSchema, { wheelMm: 2105 }));
const row = (id: string, state: RideRow['state']): RideRow => ({ id, kind: RideKind.STATIC, name: '', startedAt: 1, settings, state });
const sample = (rideId: string, i: number) => ({ rideId, i, sample: toJson(SampleSchema, create(SampleSchema, { tMs: i * 1000 })) });

/** The rides on the phone, each with samples unless `uploaded`. */
async function holding(rides: RideRow[], uploaded: string[] = []) {
	const store = new FakeStore(collections);
	await store.write((tx) => {
		for (const r of rides) {
			tx.put('rides', r);
			if (!uploaded.includes(r.id)) for (let i = 0; i < 3; i++) tx.put('samples', sample(r.id, i));
		}
	});
	return store;
}

test('no ride counts that is recorded, paused, waiting in the outbox or uploaded', async () => {
	const count = async (store: FakeStore) => (await unsent(store))?.count;
	expect(await count(await holding([]))).toBe(0);
	expect(await count(await holding([row('a', 'recording')]))).toBe(0);
	expect(await count(await holding([row('a', 'paused')]))).toBe(0);
	expect(await count(await holding([row('a', 'finished')], ['a']))).toBe(0);
	const waiting = await holding([row('a', 'finished')]);
	await waiting.write((tx) => tx.enqueue(finishRide, finishRideMessage('a', 1, 3), { group: 'a' }));
	expect(await count(waiting)).toBe(0);
});

test('a finished ride that nothing would send counts, with a sentence and a link to it', async () => {
	const one = await holding([row('a', 'recording'), row('b', 'finished'), row('c', 'finished')], ['b']);
	expect(await unsent(one)).toEqual({
		count: 1,
		sentence: 'A ride on this phone was not uploaded. Send it again or delete it.',
		href: '/rides',
		link: 'Go to the ride'
	});
	expect(await unsent(await holding([row('a', 'finished'), row('b', 'paused'), row('c', 'finished')]))).toEqual({
		count: 2,
		sentence: '2 rides on this phone were not uploaded. Send them again or delete them.',
		href: '/rides',
		link: 'Go to the rides'
	});
});

test('it is asked each second of a ride, and reads little then', async () => {
	const uploaded = [...Array(20).keys()].map((i) => `u${i}`);
	const store = await holding([...uploaded.map((id) => row(id, 'finished')), row('a', 'recording')], uploaded);
	let reads = 0;
	for (const name of ['read', 'list', 'entries'] as const) {
		const real = store[name].bind(store) as (...args: unknown[]) => Promise<never>;
		store[name] = ((...args: unknown[]) => (reads++, real(...args))) as never;
	}
	await unsent(store);
	expect(reads).toBeLessThanOrEqual(3);
});

test('a store that does not say is no answer, not none: a sign-out must not delete it', async () => {
	const refuse = () => Promise.reject(new OfflineError('storage_unavailable', 'refused'));
	for (const list of [refuse, () => new Promise<never>(() => undefined)]) {
		const store = await holding([row('a', 'finished')]);
		store.list = list;
		await expect(unsent(store)).rejects.toThrow('did not say');
	}
});

test('each refusal the API names for a call of the outbox has a sentence', () => {
	const source = readFileSync(join(import.meta.dirname, '../../api/internal/service/rides.go'), 'utf8');
	const named = [...source.matchAll(/rpc\.Refuse\([\w.]+, "(\w+)"/g)].map((m) => m[1]);
	// These answer calls that do not go through the outbox.
	const direct = ['too_many_shares', 'no_live_share', 'page_token_invalid'];
	const queued = named.filter((n) => !direct.includes(n));
	expect(queued.length).toBeGreaterThan(5);
	// The kit's name for a request that breaks a rule of the contract.
	expect(Object.keys(refusals)).toEqual(expect.arrayContaining([...queued, 'invalid_argument']));
	// The kit writes the full stop.
	for (const sentence of Object.values(refusals)) expect(sentence).toMatch(/^[A-Z].*[^.]$/);
});
