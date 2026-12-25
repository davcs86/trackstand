import { expect, test } from '@playwright/test';
import { create, fromJson, toBinary, toJson } from '@bufbuild/protobuf';
import type { Entry } from '@hom3lab/tenant-kit-ui/offline';
import { get, writable } from 'svelte/store';
import {
	AppendRideChunkRequestSchema,
	CreateRideRequestSchema,
	FinishRideRequestSchema,
	RideKind,
	RideSettingsSchema,
	RideSummarySchema,
	SampleSchema,
	type Sample
} from '../src/lib/gen/trackstand/v1/rides_pb';
import { haversineM } from '../src/lib/ride/geo';
import { pruneFinished, resend, sealChunk, type RideRow, type SampleRow } from '../src/lib/ride/chunks';
import type { RideLock } from '../src/lib/ride/lock';
import { createRecorder, RideTaken, type GpsFix, type GpsSource, type Recorder, type Timers } from '../src/lib/ride/recorder';
import { FakeSensor, type ScriptStep } from '../src/lib/ride/sensors/fake';
import type { Sensor } from '../src/lib/ride/sensors/sensor';
import { computeSummary } from '../src/lib/ride/summary';
import { applied, collections } from '../src/lib/offline/collections';
import { FakeStore, type Snapshot } from './fake-store';

// The recorder against a fake clock, scripted sensors and GPS, and an in-memory store with the kit's write semantics.

const T0 = 1_800_000_000_000;
const WHEEL_MM = 2105;
const CIRC = WHEEL_MM / 1000;
const settings = create(RideSettingsSchema, { wheelMm: WHEEL_MM, zoneFloors: [95, 114, 133, 152, 171] });
const P = (m: string) => `/trackstand.v1.TrackstandService/${m}`;

class FakeGps implements GpsSource {
	private fns = new Set<(fix: GpsFix, nowMs: number) => void>();
	private next = 0;
	constructor(private readonly script: GpsFix[]) {}
	onFix(fn: (fix: GpsFix, nowMs: number) => void): () => void {
		this.fns.add(fn);
		return () => this.fns.delete(fn);
	}
	play(nowMs: number): void {
		while (this.next < this.script.length && this.script[this.next].t <= nowMs) {
			const fix = this.script[this.next++];
			for (const fn of this.fns) fn(fix, fix.t);
		}
	}
}

/** Time for the recorder: 100 ms steps; while hidden, sensors and GPS still deliver but no timer fires (Chrome). */
class Clock {
	now = T0;
	hidden = false;
	private timers: { ms: number; fn: () => void; next: number }[] = [];
	constructor(
		private readonly sensors: FakeSensor[] = [],
		private readonly gps?: FakeGps
	) {}
	readonly timersApi: Timers = {
		every: (ms, fn) => {
			const t = { ms, fn, next: this.now + ms };
			this.timers.push(t);
			return () => void (this.timers = this.timers.filter((x) => x !== t));
		}
	};
	async advance(ms: number): Promise<void> {
		const end = this.now + ms;
		while (this.now < end) {
			this.now += 100;
			for (const s of this.sensors) s.play(this.now);
			this.gps?.play(this.now);
			if (this.hidden) continue;
			for (const t of [...this.timers]) {
				// A frozen interval fires once on return, not once per missed period.
				if (t.next <= this.now) {
					t.next = this.now + t.ms;
					t.fn();
				}
			}
			await settle();
		}
		await settle();
	}
}

const settle = () => new Promise<void>((r) => setImmediate(r));

/** Wheel or crank events every second at a steady rate from fromMs to toMs (ride-relative), counters from `revs0`. */
function revScript(o: { fromMs: number; toMs: number; revsPerS: number; revs0?: number; part: 'wheel' | 'crank'; hz?: number }): ScriptStep[] {
	const out: ScriptStep[] = [];
	const hz = o.hz ?? 1024;
	for (let t = o.fromMs; t <= o.toMs; t += 1000) {
		const revs = Math.floor((o.revs0 ?? 0) + (o.revsPerS * (t - o.fromMs)) / 1000);
		const data = { revs: o.part === 'wheel' ? revs : revs & 0xffff, time: Math.round(((t - o.fromMs) * hz) / 1000) & 0xffff };
		out.push([T0 + t, { [o.part]: data }]);
	}
	return out;
}

function hrScript(fromMs: number, toMs: number, bpm: number): ScriptStep[] {
	const out: ScriptStep[] = [];
	for (let t = fromMs; t <= toMs; t += 1000) out.push([T0 + t, { hr: bpm }]);
	return out;
}

/** GPS fixes once a second moving north at speed m/s (0 stands still), with the fix's own speed. */
function gpsScript(parts: { fromMs: number; toMs: number; speed: number }[]): GpsFix[] {
	const out: GpsFix[] = [];
	let lat = 45;
	let last = parts[0].fromMs;
	for (const p of parts) {
		for (let t = p.fromMs; t <= p.toMs; t += 1000) {
			lat += (p.speed * (t - last)) / 1000 / 111_195;
			last = t;
			out.push({ lat, lon: 7, accuracy: 5, t: T0 + t, speed: p.speed, alt: 300 });
		}
	}
	return out;
}

/** The ride lock as one page sees it; `other` is another page holding it, `log` what was asked of it in order. */
class FakeLock implements RideLock {
	other = false;
	held = false;
	log: string[] = [];
	async take() {
		this.log.push('take');
		if (this.other) return false;
		return (this.held = true);
	}
	release() {
		this.log.push('release');
		this.held = false;
	}
	holds() {
		return this.held;
	}
	async elsewhere() {
		return this.other;
	}
}

function setup(o: { sensors?: FakeSensor[]; gps?: FakeGps; autoPause?: boolean; store?: FakeStore; wheelConfirmed?: boolean } = {}) {
	const store = o.store ?? new FakeStore(collections);
	const clock = new Clock(o.sensors, o.gps);
	const lock = new FakeLock();
	const rec = createRecorder({
		store,
		lock,
		now: () => clock.now,
		setTimer: clock.timersApi,
		sensors: writable<Sensor[]>(o.sensors ?? []),
		gps: o.gps,
		settings,
		wheelConfirmed: o.wheelConfirmed ?? true,
		autoPause: o.autoPause ?? true
	});
	return { store, clock, rec, lock };
}

const stateOf = (rec: Recorder) => {
	let s = '';
	rec.state.subscribe((v) => (s = v))();
	return s;
};

async function samplesOf(store: FakeStore, rideId: string): Promise<SampleRow[]> {
	return (await store.list<SampleRow>('samples')).filter((r) => r.rideId === rideId);
}

const decode = (rows: SampleRow[]): Sample[] => rows.map((r) => fromJson(SampleSchema, r.sample));
const chunkOf = (e: Entry) => fromJson(AppendRideChunkRequestSchema, e.body);
const methods = (entries: Entry[]) => entries.map((e) => e.method.split('/').pop());

test('a 125 s ride seals 60, 60 and 5 samples and queues CreateRide, the chunks and FinishRide as one group', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 130_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, 'Trainer');
	await clock.advance(125_000);
	await rec.finish();
	expect(stateOf(rec)).toBe('finished');

	const entries = await store.entries();
	expect(methods(entries)).toEqual(['CreateRide', 'AppendRideChunk', 'AppendRideChunk', 'AppendRideChunk', 'FinishRide']);
	expect(entries.every((e) => e.group === id)).toBe(true);
	const chunks = entries.filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
	expect(chunks.map((c) => c.seq)).toEqual([0, 1, 2]);
	expect(chunks.map((c) => c.samples.length)).toEqual([60, 60, 5]);
	expect(fromJson(FinishRideRequestSchema, entries[4].body).chunkCount).toBe(3);
	const create0 = fromJson(CreateRideRequestSchema, entries[0].body);
	expect(create0.id).toBe(id);
	expect(create0.kind).toBe(RideKind.STATIC);

	const all = chunks.flatMap((c) => c.samples);
	expect(all.map((s) => s.tMs)).toEqual(Array.from({ length: 125 }, (_, i) => (i + 1) * 1000));
	expect(all.every((s) => !s.gap && s.lat === undefined)).toBe(true);
	// 3 rev/s; the event at 0 s is the baseline: the last sample's distance is every revolution since.
	expect(all.at(-1)!.distance).toBeCloseTo(3 * 125 * CIRC, 6);
	expect(all.at(-1)!.speed).toBeCloseTo(3 * CIRC, 4);

	const row = (await store.read<RideRow>('rides', id))!;
	expect(row.state).toBe('finished');
	expect(row.chunkCount).toBe(3);
	expect(row.summary).toEqual(toJson(RideSummarySchema, computeSummary(all, settings)));
	const stored = await samplesOf(store, id);
	expect(stored.map((r) => r.seq)).toEqual([...Array(60).fill(0), ...Array(60).fill(1), ...Array(5).fill(2)]);
});

test('pause seals a partial chunk; the first sample after resume is a gap', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 60_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(30_000);
	await rec.pause();
	expect(stateOf(rec)).toBe('paused');
	expect((await store.read<RideRow>('rides', id))!.state).toBe('paused');
	let chunks = (await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
	expect(chunks.map((c) => c.samples.length)).toEqual([30]);
	await clock.advance(5_000);
	expect(await samplesOf(store, id)).toHaveLength(30);
	await rec.resume();
	await clock.advance(10_000);
	await rec.finish();
	chunks = (await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
	expect(chunks.map((c) => [c.seq, c.samples.length])).toEqual([[0, 30], [1, 10]]);
	expect(chunks[1].samples[0].gap).toBe(true);
	expect(chunks[1].samples[0].tMs).toBe(36_000);
	expect(chunks[1].samples.slice(1).some((s) => s.gap)).toBe(false);
});

test('a route ride pauses itself after 5 s below 1 km/h and resumes when moving', async () => {
	const gps = new FakeGps(
		gpsScript([
			{ fromMs: 0, toMs: 20_000, speed: 5 },
			{ fromMs: 21_000, toMs: 40_000, speed: 0 },
			{ fromMs: 41_000, toMs: 60_000, speed: 5 }
		])
	);
	const { store, clock, rec } = setup({ gps });
	const id = await rec.start(RideKind.ROUTE, '');
	await clock.advance(26_000);
	expect(stateOf(rec)).toBe('paused');
	const chunks = (await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
	expect(chunks).toHaveLength(1);
	const slow = chunks[0].samples.filter((s) => (s.speed ?? 0) < 1 / 3.6);
	expect(slow).toHaveLength(5);
	await clock.advance(14_000);
	expect(stateOf(rec)).toBe('paused');
	await clock.advance(2_000);
	expect(stateOf(rec)).toBe('recording');
	await clock.advance(5_000);
	await rec.finish();
	const after = (await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
	expect(after[1].samples[0].gap).toBe(true);
	expect(after[1].samples[0].speed).toBe(5);
	expect(after[1].samples[0].lat).toBeDefined();
});

test('a static ride never pauses itself, and the auto-pause switch turns it off on a route ride', async () => {
	const still = () => new FakeGps(gpsScript([{ fromMs: 0, toMs: 20_000, speed: 0 }]));
	for (const o of [{ kind: RideKind.STATIC, autoPause: true }, { kind: RideKind.ROUTE, autoPause: false }]) {
		const { clock, rec } = setup({ gps: still(), autoPause: o.autoPause });
		await rec.start(o.kind, '');
		await clock.advance(15_000);
		expect(stateOf(rec)).toBe('recording');
	}
});

test('hidden 135 s: one gap sample, no interpolation, the missing time not counted toward auto-pause', async () => {
	// Moving, stopped 3 s, hidden 135 s while stopped, then 1 s stopped and moving again: 4 sampled slow seconds.
	const gps = new FakeGps(
		gpsScript([
			{ fromMs: 0, toMs: 10_000, speed: 5 },
			{ fromMs: 11_000, toMs: 148_000, speed: 0 },
			{ fromMs: 149_000, toMs: 160_000, speed: 5 }
		])
	);
	const { store, clock, rec } = setup({ gps });
	const id = await rec.start(RideKind.ROUTE, '');
	await clock.advance(13_000);
	clock.hidden = true;
	await clock.advance(135_000);
	clock.hidden = false;
	await clock.advance(10_000);
	expect(stateOf(rec)).toBe('recording');
	await rec.finish();
	const samples = decode(await samplesOf(store, id));
	const gaps = samples.filter((s) => s.gap);
	expect(gaps).toHaveLength(1);
	const at = samples.indexOf(gaps[0]);
	expect(samples[at].tMs - samples[at - 1].tMs).toBeGreaterThanOrEqual(135_000);
	// One sample per tick: 13 before hiding, the return tick, then 9 more.
	expect(samples).toHaveLength(13 + 10);
	expect((await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk'))).toHaveLength(1);
	// GPS distance runs on across the hidden stretch: start to finish along the track.
	const fixes = gpsScript([{ fromMs: 0, toMs: 10_000, speed: 5 }, { fromMs: 11_000, toMs: 148_000, speed: 0 }, { fromMs: 149_000, toMs: 157_000, speed: 5 }]);
	expect(samples.at(-1)!.distance).toBeCloseTo(haversineM(fixes[0], fixes.at(-1)!), 3);
});

test('reconnect across a gap: the revolutions across the drop count once; a reset counter adds none', async () => {
	// 3 rev/s throughout; the sensor drops from 20 s to 40 s and comes back with its counter run on.
	const script: ScriptStep[] = [
		...revScript({ fromMs: 0, toMs: 19_000, revsPerS: 3, part: 'wheel' }),
		[T0 + 19_500, 'drop'],
		[T0 + 39_500, 'return'],
		...revScript({ fromMs: 0, toMs: 60_000, revsPerS: 3, part: 'wheel' }).filter(([t]) => t >= T0 + 40_000)
	];
	const wheel = new FakeSensor('w', 'Wheel', 'csc', script);
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(60_000);
	await rec.finish();
	const samples = decode(await samplesOf(store, id));
	const during = samples.filter((s) => s.tMs > 23_000 && s.tMs < 40_000);
	expect(during.length).toBeGreaterThan(0);
	expect(during.every((s) => s.speed === undefined && s.distance === undefined)).toBe(true);
	expect(samples.at(-1)!.distance).toBeCloseTo(3 * 60 * CIRC, 6);
	const ds = samples.map((s) => s.distance).filter((d): d is number => d !== undefined);
	expect(ds.every((d, i) => i === 0 || d >= ds[i - 1])).toBe(true);

	// The same, but the sensor comes back reset to 0: no distance for the drop, counting resumes from the new base.
	const reset: ScriptStep[] = [
		...revScript({ fromMs: 0, toMs: 19_000, revsPerS: 3, part: 'wheel' }),
		[T0 + 19_500, 'drop'],
		[T0 + 39_500, 'return'],
		...revScript({ fromMs: 40_000, toMs: 60_000, revsPerS: 3, part: 'wheel', revs0: 0 }).map(([t, r]) => [t, r] as ScriptStep)
	];
	const w2 = new FakeSensor('w', 'Wheel', 'csc', reset);
	const b = setup({ sensors: [w2] });
	const id2 = await b.rec.start(RideKind.STATIC, '');
	await b.clock.advance(60_000);
	await b.rec.finish();
	const s2 = decode(await samplesOf(b.store, id2));
	expect(s2.at(-1)!.distance).toBeCloseTo((3 * 19 + 3 * 20) * CIRC, 6);
});

test('a static ride without a wheel source records heart rate and cadence, no speed, distance or position', async () => {
	const hr = new FakeSensor('h', 'Strap', 'hr', hrScript(0, 40_000, 140));
	const cad = new FakeSensor('c', 'Cadence', 'csc', revScript({ fromMs: 0, toMs: 40_000, revsPerS: 2, part: 'crank' }));
	const gps = new FakeGps(gpsScript([{ fromMs: 0, toMs: 40_000, speed: 5 }]));
	const { store, clock, rec } = setup({ sensors: [hr, cad], gps });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(30_000);
	await rec.finish();
	const samples = decode(await samplesOf(store, id));
	expect(samples).toHaveLength(30);
	expect(samples.every((s) => s.speed === undefined && s.distance === undefined && s.lat === undefined)).toBe(true);
	expect(samples.every((s) => s.hr === 140)).toBe(true);
	expect(samples.slice(2).every((s) => s.cadence === 120)).toBe(true);
});

test('"Send again" rebuilds byte-identical CreateRide, chunks and FinishRide from the stored samples', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 100_000, revsPerS: 3, part: 'wheel' }));
	const hr = new FakeSensor('h', 'Strap', 'hr', hrScript(0, 100_000, 133));
	const { store, clock, rec } = setup({ sensors: [wheel, hr] });
	const id = await rec.start(RideKind.STATIC, 'Intervals');
	await clock.advance(40_000);
	await rec.pause();
	await rec.resume();
	await clock.advance(50_000);
	await rec.finish();
	const before = await store.entries({ group: id });
	await resend(store, id);
	const after = await store.entries({ group: id });
	expect(methods(after)).toEqual(methods(before));
	expect(after.map((e) => e.id).some((x) => before.some((b) => b.id === x))).toBe(false);
	const schemaOf = (m: string) =>
		m === P('CreateRide') ? CreateRideRequestSchema : m === P('FinishRide') ? FinishRideRequestSchema : AppendRideChunkRequestSchema;
	for (let i = 0; i < before.length; i++) {
		const s = schemaOf(before[i].method);
		expect(Buffer.from(toBinary(s, fromJson(s, after[i].body) as never))).toEqual(Buffer.from(toBinary(s, fromJson(s, before[i].body) as never)));
	}
});

test('"Send again" cut off at either step leaves the whole ride in the outbox', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 100_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(70_000);
	await rec.finish();
	const snap = store.snapshot();
	for (const step of ['write', 'discard'] as const) {
		const s = new FakeStore(collections, 'u1', snap);
		s[step] = async () => {
			throw new Error('the tab was closed');
		};
		await expect(resend(s, id)).rejects.toThrow('the tab was closed');
		expect(methods(await s.entries({ group: id })).slice(-4), `cut off at the ${step}`).toEqual([
			'CreateRide',
			'AppendRideChunk',
			'AppendRideChunk',
			'FinishRide'
		]);
	}
});

test('finish does not wait for the clean-up of older rides', async () => {
	const { store, clock, rec } = setup({ sensors: [] });
	await rec.start(RideKind.STATIC, '');
	await clock.advance(3_000);
	store.list = () => new Promise(() => undefined);
	await rec.finish();
	expect(stateOf(rec)).toBe('finished');
});

test('a storage_unavailable write moves to store_lost, stops ticking, and keeps what was written for recovery', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 100_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(10_000);
	store.broken = true;
	await clock.advance(3_000);
	expect(stateOf(rec)).toBe('store_lost');
	const writes = store.writes;
	store.broken = false;
	await clock.advance(10_000);
	expect(store.writes).toBe(writes);
	await rec.finish();
	expect(stateOf(rec)).toBe('store_lost');
	expect(await samplesOf(store, id)).toHaveLength(10);

	const again = setup({ store, sensors: [] });
	expect((await again.rec.recoverable())?.id).toBe(id);
});

test('kill at every step: Resume or Finish it now leaves a consistent ride, losing nothing written', async () => {
	const script = revScript({ fromMs: 0, toMs: 200_000, revsPerS: 3, part: 'wheel' });
	const snaps: Snapshot[] = [];
	const { store, clock, rec } = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', script)] });
	store.afterWrite = () => snaps.push(store.snapshot());
	const id = await rec.start(RideKind.STATIC, 'Kill');
	await clock.advance(62_000);
	await rec.pause();
	await clock.advance(3_000);
	await rec.resume();
	await clock.advance(5_000);
	await rec.finish();
	expect(snaps.length).toBe(1 + 62 + 1 + 1 + 5 + 1);

	for (const [k, snap] of snaps.entries()) {
		const written = decode(await samplesOf(new FakeStore(collections, 'u1', snap), id));
		for (const how of ['resume', 'finish'] as const) {
			const s = new FakeStore(collections, 'u1', snap);
			const r = setup({ store: s, sensors: [new FakeSensor('w', 'Wheel', 'csc', script)] });
			r.clock.now = T0 + 80_000;
			const found = await r.rec.recoverable();
			if (k === snaps.length - 1) {
				expect(found, `after the finish write (${how})`).toBeUndefined();
			} else {
				expect(found?.id, `write ${k + 1}`).toBe(id);
				if (how === 'resume') {
					await r.rec.resumeFrom(id);
					await r.clock.advance(3_000);
					await r.rec.finish();
				} else {
					await r.rec.finishNow(id);
				}
				expect(await r.rec.recoverable()).toBeUndefined();
			}
			const entries = await s.entries({ group: id });
			const m = methods(entries);
			expect(m.filter((x) => x === 'CreateRide'), `write ${k + 1} ${how}`).toHaveLength(1);
			expect(m[0]).toBe('CreateRide');
			expect(m.at(-1)).toBe('FinishRide');
			expect(m.filter((x) => x === 'FinishRide')).toHaveLength(1);
			const chunks = entries.filter((e) => e.method === P('AppendRideChunk')).map(chunkOf);
			expect(chunks.map((c) => c.seq)).toEqual(chunks.map((_, i) => i));
			expect(fromJson(FinishRideRequestSchema, entries.at(-1)!.body).chunkCount).toBe(chunks.length);
			const rows = await samplesOf(s, id);
			expect(rows.every((x) => x.seq !== undefined)).toBe(true);
			expect(rows.map((x) => x.i)).toEqual(rows.map((_, i) => i));
			const sent = chunks.flatMap((c) => c.samples);
			const bin = (x: Sample) => Buffer.from(toBinary(SampleSchema, x)).toString('hex');
			expect(sent.map(bin)).toEqual(decode(rows).map(bin));
			// Nothing that was written before the kill is lost.
			expect(sent.slice(0, written.length).map(bin)).toEqual(written.map(bin));
			const ride = (await s.read<RideRow>('rides', id))!;
			expect(ride.state).toBe('finished');
			expect(ride.chunkCount).toBe(chunks.length);
		}
	}
});

test('sealChunk refuses a chunk over the outbox entry limit with a clear error', () => {
	const big = Array.from({ length: 2000 }, (_, i) =>
		create(SampleSchema, { tMs: i * 1000, lat: 45.123456789, lon: 7.123456789, alt: 300.5, accuracy: 4.2, speed: 5.5, distance: i * 5.5, hr: 150, cadence: 90, power: 250 })
	);
	expect(() => sealChunk('a'.repeat(22), 0, big)).toThrow(/48 ?000 bytes/);
	expect(() => sealChunk('a'.repeat(22), 0, big.slice(0, 60))).not.toThrow();
});

test('FinishRide applied deletes the ride\'s samples, and only FinishRide', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 100_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const other = setup({ store, sensors: [] });
	const keep = await other.rec.start(RideKind.STATIC, 'other');
	await other.clock.advance(3_000);
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(70_000);
	await rec.finish();
	// Of the ride's methods, only FinishRide has a handler (SaveProfile's is the profile's, RevokeShare's a link's).
	expect(Object.keys(applied)).toEqual([P('FinishRide'), P('SaveProfile'), P('RevokeShare')]);
	for (const e of await store.entries({ group: id })) {
		if (e.method === P('FinishRide')) expect(await samplesOf(store, id)).toHaveLength(70);
		await store.acknowledge(e.id, applied[e.method]);
	}
	expect(await samplesOf(store, id)).toHaveLength(0);
	expect(await samplesOf(store, keep)).toHaveLength(3);
	const row = (await store.read<RideRow>('rides', id))!;
	expect(row.state).toBe('finished');
	expect(row.summary).toBeDefined();
});

test('pruneFinished keeps the 20 newest uploaded rides and every ride not uploaded', async () => {
	const store = new FakeStore(collections);
	const row = (n: number, state: RideRow['state']): RideRow => ({
		id: `ride-${String(n).padStart(20, '0')}`,
		kind: RideKind.STATIC,
		name: '',
		startedAt: T0 + n * 1000,
		settings: {},
		state,
		chunkCount: 0
	});
	await store.write((tx) => {
		for (let n = 0; n < 23; n++) tx.put('rides', row(n, 'finished'));
		// Old but not uploaded: its samples are still here.
		tx.put('rides', row(-1, 'finished'));
		tx.put('samples', { rideId: row(-1, 'finished').id, i: 0, seq: 0, sample: {} });
		tx.put('rides', row(-2, 'recording'));
	});
	await pruneFinished(store);
	const left = (await store.list<RideRow>('rides')).map((r) => r.startedAt - T0).sort((a, b) => a - b);
	expect(left).toEqual([-2000, -1000, ...Array.from({ length: 20 }, (_, i) => (i + 3) * 1000)]);
});

test('a wheel sensor back from a drop another source covered adds nothing for the drop (GPS, then a power meter)', async () => {
	const v = 3 * CIRC; // the true speed throughout: 3 wheel revolutions a second
	const drop = (): ScriptStep[] => [
		...revScript({ fromMs: 0, toMs: 19_000, revsPerS: 3, part: 'wheel' }),
		[T0 + 19_500, 'drop'],
		[T0 + 39_500, 'return'],
		...revScript({ fromMs: 0, toMs: 60_000, revsPerS: 3, part: 'wheel' }).filter(([t]) => t >= T0 + 40_000)
	];
	// Route ride: GPS, first fix at 5 s, covers the drop.
	const gps = new FakeGps(gpsScript([{ fromMs: 5_000, toMs: 60_000, speed: v }]));
	const a = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', drop())], gps, autoPause: false });
	const idA = await a.rec.start(RideKind.ROUTE, '');
	await a.clock.advance(60_000);
	await a.rec.finish();
	const sa = decode(await samplesOf(a.store, idA));
	const da = sa.at(-1)!.distance!;
	expect(Math.abs(da - 60 * v), `route: ${da} m`).toBeLessThanOrEqual(1.5 * v);
	// The wheel's seconds before GPS had a fix do not count as GPS covered: its first second in charge adds distance.
	const at = (t: number) => sa.find((s) => s.tMs === t)!.distance!;
	expect(at(20_000)).toBeGreaterThan(at(19_000));

	// Static ride: a power meter's wheel covers the drop.
	const pm = new FakeSensor('p', 'Power', 'power', revScript({ fromMs: 0, toMs: 60_000, revsPerS: 3, part: 'wheel', hz: 2048 }));
	const b = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', drop()), pm] });
	const idB = await b.rec.start(RideKind.STATIC, '');
	await b.clock.advance(60_000);
	await b.rec.finish();
	const db = decode(await samplesOf(b.store, idB)).at(-1)!.distance!;
	expect(Math.abs(db - 60 * v), `static: ${db} m`).toBeLessThanOrEqual(1.5 * v);
});

test('a route ride begun with no confirmed wheel counts GPS alone, to its end and after a page load', async () => {
	const v = 5; // the true speed; the unconfirmed circumference would make 7 m/s of the wheel's turns
	const turns = () => [
		new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 60_000, revsPerS: 7 / CIRC, part: 'wheel' })),
		new FakeSensor('p', 'Power', 'power', revScript({ fromMs: 0, toMs: 60_000, revsPerS: 7 / CIRC, part: 'wheel', hz: 2048 }))
	];
	const gps = (fromMs: number) => new FakeGps(gpsScript([{ fromMs, toMs: 60_000, speed: v }]));
	const a = setup({ sensors: turns(), gps: gps(0), wheelConfirmed: false });
	const id = await a.rec.start(RideKind.ROUTE, '');
	await a.clock.advance(30_000);
	// The rider confirms the wheel meanwhile: what this ride has counted so far, it goes on counting.
	const b = setup({ sensors: turns(), gps: gps(30_000), store: a.store, wheelConfirmed: true });
	b.clock.now = a.clock.now;
	await b.rec.resumeFrom(id);
	await b.clock.advance(30_000);
	await b.rec.finish();
	const all = decode(await samplesOf(a.store, id));
	expect(all.map((s) => s.speed).filter((s) => s !== undefined && Math.abs(s - v) > 0.1)).toEqual([]);
	expect(Math.abs(all.at(-1)!.distance! - 60 * v)).toBeLessThanOrEqual(2 * v);

	// With the wheel confirmed before, the same ride counts the wheel's turns.
	const c = setup({ sensors: turns(), gps: gps(0) });
	const wheeled = await c.rec.start(RideKind.ROUTE, '');
	await c.clock.advance(60_000);
	await c.rec.finish();
	expect(decode(await samplesOf(c.store, wheeled)).at(-1)!.distance!).toBeGreaterThan(58 * 7);
});

test('a double Start tap starts one ride with one timer', async () => {
	const { store, clock, rec } = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 10_000, revsPerS: 3, part: 'wheel' }))] });
	const results = await Promise.allSettled([rec.start(RideKind.STATIC, ''), rec.start(RideKind.STATIC, '')]);
	expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
	expect(methods(await store.entries())).toEqual(['CreateRide']);
	expect(await store.list('rides')).toHaveLength(1);
	await clock.advance(3_000);
	expect(await store.list('samples')).toHaveLength(3);
});

test('a second Finish, or a Pause during the finish write, changes nothing', async () => {
	for (const second of ['finish', 'pause', 'resume'] as const) {
		const { store, clock, rec } = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 20_000, revsPerS: 3, part: 'wheel' }))] });
		const id = await rec.start(RideKind.STATIC, '');
		await clock.advance(10_000);
		if (second === 'resume') await rec.pause();
		await Promise.all([rec.finish(), rec[second]()]);
		await clock.advance(3_000);
		expect(stateOf(rec), second).toBe('finished');
		const m = methods(await store.entries({ group: id }));
		expect(m.filter((x) => x === 'FinishRide'), second).toHaveLength(1);
		expect(m.at(-1)).toBe('FinishRide');
		expect((await store.read<RideRow>('rides', id))!.state, second).toBe('finished');
		expect(await samplesOf(store, id)).toHaveLength(10);
	}
});

test('a gap restarts the 5 s below 1 km/h that auto-pause needs', async () => {
	// 3 slow seconds, hidden 10 s, 2 slow seconds after it: never 5 in a row without a gap.
	const gps = new FakeGps(
		gpsScript([
			{ fromMs: 0, toMs: 10_000, speed: 5 },
			{ fromMs: 11_000, toMs: 24_000, speed: 0 },
			{ fromMs: 25_000, toMs: 40_000, speed: 5 }
		])
	);
	const { store, clock, rec } = setup({ gps });
	const id = await rec.start(RideKind.ROUTE, '');
	await clock.advance(13_000);
	clock.hidden = true;
	await clock.advance(10_000);
	clock.hidden = false;
	await clock.advance(5_000);
	expect(stateOf(rec)).toBe('recording');
	expect((await store.entries({ group: id })).filter((e) => e.method === P('AppendRideChunk'))).toHaveLength(0);
});

test('a wheel back within 3 s is not in charge until its first new notification, which adds nothing GPS covered', async () => {
	const v = 3 * CIRC;
	// Last packet at 18 s, lost from 18.5 s to 20.5 s, notifications again from 22 s: GPS covers 19 s to 21 s.
	const script: ScriptStep[] = [
		...revScript({ fromMs: 0, toMs: 18_000, revsPerS: 3, part: 'wheel' }),
		[T0 + 18_500, 'drop'],
		[T0 + 20_500, 'return'],
		...revScript({ fromMs: 0, toMs: 60_000, revsPerS: 3, part: 'wheel' }).filter(([t]) => t >= T0 + 22_000)
	];
	const gps = new FakeGps(gpsScript([{ fromMs: 0, toMs: 60_000, speed: v }]));
	const { store, clock, rec } = setup({ sensors: [new FakeSensor('w', 'Wheel', 'csc', script)], gps, autoPause: false });
	const id = await rec.start(RideKind.ROUTE, '');
	await clock.advance(60_000);
	await rec.finish();
	const d = decode(await samplesOf(store, id)).at(-1)!.distance!;
	expect(Math.abs(d - 60 * v), `${d} m`).toBeLessThanOrEqual(1.5 * v);
});

test('Start, Resume and Finish it now take the ride lock before they write; finishing lets it go', async () => {
	const { store, clock, rec, lock } = setup();
	// Another tab records: nothing starts, and nothing is written.
	lock.other = true;
	await expect(rec.start(RideKind.STATIC, '')).rejects.toBeInstanceOf(RideTaken);
	expect(stateOf(rec)).toBe('idle');
	expect(store.writes).toBe(0);

	lock.other = false;
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(3000);
	await rec.pause();
	expect(lock.held).toBe(true);
	await rec.resume();
	await clock.advance(3000);
	const crashed = store.snapshot();
	await rec.finish();
	expect(lock.held).toBe(false);

	for (const act of ['resumeFrom', 'finishNow'] as const) {
		const left = setup({ store: new FakeStore(collections, 'u1', crashed) });
		left.lock.other = true;
		await expect(left.rec[act](id)).rejects.toBeInstanceOf(RideTaken);
		expect(stateOf(left.rec)).toBe('idle');
		expect(left.store.writes).toBe(0);
		left.lock.other = false;
		await left.rec[act](id);
		expect(left.lock.held).toBe(act === 'resumeFrom');
	}
});

test('a ride another tab finished meanwhile is not resumed or finished again', async () => {
	const { store, clock, rec } = setup();
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(3000);
	await rec.finish();
	const after = store.snapshot();
	// This page still shows the card it read before the other tab finished the ride.
	for (const act of ['resumeFrom', 'finishNow'] as const) {
		const stale = setup({ store: new FakeStore(collections, 'u1', after) });
		await expect(stale.rec[act](id)).rejects.toBeInstanceOf(RideTaken);
		expect(stale.lock.held).toBe(false);
		expect(stateOf(stale.rec)).toBe('idle');
		expect(stale.store.snapshot()).toEqual(after);
	}
});

test('a page that finished a ride can resume one another tab left', async () => {
	const { store, clock, rec } = setup();
	await rec.start(RideKind.STATIC, '');
	await clock.advance(3000);
	await rec.finish();
	const other = setup({ store });
	const id = await other.rec.start(RideKind.STATIC, '');
	await other.clock.advance(3000);
	await rec.resumeFrom(id);
	expect(stateOf(rec)).toBe('recording');
});

test('the ride lock is let go when the store is lost or refuses the start, recording or paused', async () => {
	const refused = setup();
	refused.store.broken = true;
	await expect(refused.rec.start(RideKind.STATIC, '')).rejects.toThrow();
	expect(refused.lock.held).toBe(false);

	const recording = setup();
	await recording.rec.start(RideKind.STATIC, '');
	recording.store.broken = true;
	await recording.clock.advance(1000);
	expect(stateOf(recording.rec)).toBe('store_lost');
	expect(recording.lock.held).toBe(false);

	// A paused ride writes nothing: it is told to try the store, and goes on where the store still answers.
	const paused = setup();
	await paused.rec.start(RideKind.STATIC, '');
	await paused.clock.advance(1000);
	await paused.rec.pause();
	await paused.rec.check();
	expect(stateOf(paused.rec)).toBe('paused');
	expect(paused.lock.held).toBe(true);
	paused.store.broken = true;
	await paused.rec.check();
	expect(stateOf(paused.rec)).toBe('store_lost');
	expect(paused.lock.held).toBe(false);
});

test('a ride gone on with after a page load says from when to when nothing was recorded, until it ends', async () => {
	const { store, clock, rec } = setup();
	const id = await rec.start(RideKind.STATIC, '');
	expect(get(rec.missed)).toBeUndefined();
	await clock.advance(30_000);
	const loaded = setup({ store });
	loaded.clock.now = T0 + 330_000;
	await loaded.rec.resumeFrom(id);
	expect(get(loaded.rec.missed)).toEqual({ from: T0 + 30_000, to: T0 + 330_000 });
	// A pause leaves it: the ride still has that hole.
	await loaded.rec.pause();
	await loaded.rec.resume();
	expect(get(loaded.rec.missed)).toBeDefined();
	await loaded.rec.finish();
	expect(get(loaded.rec.missed)).toBeUndefined();
});

test('a ride taken up again shows what it has at once, before its first new second', async () => {
	const wheel = new FakeSensor('w', 'Wheel', 'csc', revScript({ fromMs: 0, toMs: 30_000, revsPerS: 3, part: 'wheel' }));
	const { store, clock, rec } = setup({ sensors: [wheel] });
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(30_000);
	const before = get(rec.figures);
	const loaded = setup({ store });
	loaded.clock.now = T0 + 90_000;
	await loaded.rec.resumeFrom(id);
	const after = get(loaded.rec.figures);
	expect(after.elapsedMs).toBe(90_000);
	expect(after.sample?.tMs).toBe(30_000);
	expect(after.summary.distanceM).toBeGreaterThan(0);
	expect(after.summary.distanceM).toBe(before.summary.distanceM);
	expect(after.samples).toHaveLength(30);
});

test('while the clock is behind, a ride taken up again goes on from its last second', async () => {
	const { store, clock, rec } = setup();
	const id = await rec.start(RideKind.STATIC, '');
	await clock.advance(30_000);
	const loaded = setup({ store });
	const time = () => get(loaded.rec.figures)!.elapsedMs;
	loaded.clock.now = T0 - 150_000;
	await loaded.rec.resumeFrom(id);
	expect(time()).toBe(30_000);
	await loaded.clock.advance(3000);
	expect(time()).toBe(33_000);
	await loaded.rec.pause();
	await loaded.clock.advance(3000);
	expect(time()).toBe(36_000);
	await loaded.rec.resume();
	await loaded.clock.advance(180_000);
	expect(time()).toBe(216_000);
	// The server takes a position whose time is lower than a chunk's for the older one.
	const times = (await store.list<SampleRow>('samples')).map((s) => (s.sample as { tMs: number }).tMs);
	expect(times).toEqual(times.toSorted((a, b) => a - b));
	expect(new Set(times).size).toBe(times.length);
	expect(times.at(-1)).toBe(216_000);
	await loaded.rec.finish();
	expect((await store.read<RideRow>('rides', id))!.endedAt).toBe(T0 + 216_000);
	// The next ride has the clock's own time again.
	await loaded.rec.start(RideKind.STATIC, '');
	await loaded.clock.advance(2000);
	expect(time()).toBe(2000);
});

test('the phone keeps whether a pause is the recorder’s own: a tap makes it the rider’s, and Resume ends both', async () => {
	const gps = new FakeGps(
		gpsScript([
			{ fromMs: 0, toMs: 5_000, speed: 5 },
			{ fromMs: 6_000, toMs: 60_000, speed: 0 }
		])
	);
	const { store, clock, rec } = setup({ gps });
	const id = await rec.start(RideKind.ROUTE, '');
	const kept = async () => {
		const row = (await store.read<RideRow>('rides', id))!;
		return [row.state, row.autoPaused ?? false];
	};
	await clock.advance(20_000);
	expect(await kept()).toEqual(['paused', true]);
	await rec.pause();
	expect(await kept()).toEqual(['paused', false]);
	await rec.resume();
	expect(await kept()).toEqual(['recording', false]);
	await rec.pause();
	expect(await kept()).toEqual(['paused', false]);
});

test('a page suspended and back says nothing about a hole: its distance counts', async () => {
	const { clock, rec } = setup();
	await rec.start(RideKind.STATIC, '');
	await clock.advance(5_000);
	clock.hidden = true;
	await clock.advance(300_000);
	clock.hidden = false;
	await clock.advance(3_000);
	expect(get(rec.missed)).toBeUndefined();
});

const elapsedOf = (rec: Recorder) => get(rec.figures).elapsedMs;

test('a pause says which one it is; the ride time goes on, the rest stands still', async () => {
	const { clock, rec } = setup({
		gps: new FakeGps(
			gpsScript([
				{ fromMs: 0, toMs: 20_000, speed: 5 },
				{ fromMs: 21_000, toMs: 40_000, speed: 0 },
				{ fromMs: 41_000, toMs: 100_000, speed: 5 }
			])
		)
	});
	await rec.start(RideKind.ROUTE, '');
	expect(get(rec.paused)).toBeUndefined();
	await clock.advance(26_000);
	expect(get(rec.paused)).toEqual({ auto: true, since: T0 + 25_000, moving: false });
	const { distanceM, movingS } = get(rec.figures).summary;
	await clock.advance(9_000);
	expect(elapsedOf(rec)).toBe(35_000);
	await clock.advance(10_000);
	expect(stateOf(rec)).toBe('recording');
	expect(get(rec.paused)).toBeUndefined();

	await rec.pause();
	expect(get(rec.paused)).toEqual({ auto: false, since: T0 + 45_000, moving: false });
	const held = get(rec.figures).summary;
	expect(held.distanceM).toBeGreaterThan(distanceM);
	expect(held.movingS).toBeGreaterThan(movingS);
	await clock.advance(10_000);
	expect(elapsedOf(rec)).toBe(55_000);
	expect(get(rec.figures).summary).toEqual(held);
	await rec.finish();
	expect(get(rec.paused)).toBeUndefined();
});

test('after a pause by hand, 5 s at 8 km/h asks to resume once the bike stood still, or a minute passed', async () => {
	const moving = (rec: Recorder) => get(rec.paused)?.moving;
	// A roll to a stop, then riding on: armed by the 5 s below 1 km/h, not by the roll.
	const stop = setup({
		gps: new FakeGps(
			gpsScript([
				{ fromMs: 0, toMs: 10_000, speed: 5 },
				{ fromMs: 11_000, toMs: 18_000, speed: 3 },
				{ fromMs: 19_000, toMs: 30_000, speed: 0 },
				{ fromMs: 31_000, toMs: 36_000, speed: 2 }, // 7.2 km/h: walking the bike
				{ fromMs: 37_000, toMs: 50_000, speed: 3 },
				{ fromMs: 51_000, toMs: 70_000, speed: 0 }
			])
		)
	});
	await stop.rec.start(RideKind.ROUTE, '');
	await stop.clock.advance(10_000);
	await stop.rec.pause();
	await stop.clock.advance(26_500);
	expect(moving(stop.rec)).toBe(false);
	await stop.clock.advance(4_000);
	expect(moving(stop.rec)).toBe(false);
	await stop.clock.advance(1_000);
	expect(moving(stop.rec)).toBe(true);
	expect(stateOf(stop.rec)).toBe('paused');
	// Standing still again: it is not true any more.
	await stop.clock.advance(15_000);
	expect(moving(stop.rec)).toBe(false);
	await stop.rec.resume();
	expect(get(stop.rec.paused)).toBeUndefined();

	// Never still: a minute after the pause arms it.
	const roll = setup({ gps: new FakeGps(gpsScript([{ fromMs: 0, toMs: 100_000, speed: 5 }])) });
	await roll.rec.start(RideKind.ROUTE, '');
	await roll.clock.advance(5_000);
	await roll.rec.pause();
	await roll.clock.advance(59_000);
	expect(moving(roll.rec)).toBe(false);
	await roll.clock.advance(2_000);
	expect(moving(roll.rec)).toBe(true);
});

test('a page suspended in a pause starts its 5 s again', async () => {
	const { clock, rec } = setup({ gps: new FakeGps(gpsScript([{ fromMs: 0, toMs: 200_000, speed: 5 }])) });
	await rec.start(RideKind.ROUTE, '');
	await clock.advance(5_000);
	await rec.pause();
	await clock.advance(3_000);
	clock.hidden = true;
	await clock.advance(100_000);
	clock.hidden = false;
	await clock.advance(3_000);
	expect(get(rec.paused)?.moving).toBe(false);
	await clock.advance(3_000);
	expect(get(rec.paused)?.moving).toBe(true);
});
