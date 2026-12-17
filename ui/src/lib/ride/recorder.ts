// The ride recorder (design § 3): one sample a second from the sensors and GPS, kept in the local store, sealed into
// 60-sample chunks queued in the outbox, recoverable after a crash. Every write is one store.write built beforehand.
import { create, fromJson, toJson } from '@bufbuild/protobuf';
import { OfflineError, type Store, type WriteTx } from '@hom3lab/tenant-kit-ui/offline';
import { get, writable, type Readable } from 'svelte/store';
import {
	RideKind,
	RideSettingsSchema,
	RideSummarySchema,
	SampleSchema,
	type RideSettings,
	type RideSummary,
	type Sample
} from '../gen/trackstand/v1/rides_pb';
import {
	appendRideChunk,
	CHUNK_SAMPLES,
	createRide,
	createRideMessage,
	finishRide,
	finishRideMessage,
	loadRide,
	pruneFinished,
	sealChunk,
	type RideRow,
	type SampleRow
} from './chunks';
import { GpsDistance, speedFrom, type Fix } from './geo';
import { RevCounter } from './sensors/rates';
import type { Reading, Sensor } from './sensors/sensor';
import { computeSummary } from './summary';

const TICK_MS = 1000;
/** A tick this late after the previous one means the page was suspended: the next sample is a gap. */
const GAP_MS = 2000;
/** A value older than this is not merged into a sample. */
const STALE_MS = 3000;
const MOVING_MS = 1 / 3.6;
const AUTO_PAUSE_SAMPLES = 5;
const CRANK_MAX_REVS_PER_S = 4;
const WHEEL_MAX_MS = 100 / 3.6;

/** A repeating timer; the returned function cancels it. */
export type Timers = { every(ms: number, fn: () => void): () => void };
export type GpsFix = Fix & { alt?: number | null };
export interface GpsSource {
	/** nowMs is the fix's arrival time. Returns the unsubscribe. */
	onFix(fn: (fix: GpsFix, nowMs: number) => void): () => void;
}

export type RecorderState = 'idle' | 'recording' | 'paused' | 'finished' | 'store_lost';
export type LiveFigures = { elapsedMs: number; sample?: Sample; summary: RideSummary };

export type RecorderDeps = {
	store: Store;
	now: () => number;
	setTimer: Timers;
	sensors: Readable<Sensor[]>;
	gps?: GpsSource;
	settings: RideSettings;
	autoPause: boolean;
};

export interface Recorder {
	/** Queues CreateRide and starts ticking; rejects, with nothing kept, when the store refuses the write. */
	start(kind: RideKind, name: string): Promise<string>;
	pause(): Promise<void>;
	resume(): Promise<void>;
	finish(): Promise<void>;
	/** The ride left recording or paused on this phone, if any (the newest). */
	recoverable(): Promise<RideRow | undefined>;
	/** "Resume": recording again from the stored samples; the first new sample is a gap. */
	resumeFrom(id: string): Promise<void>;
	/** "Finish it now": seals what is stored and finishes the ride at its last sample. */
	finishNow(id: string): Promise<void>;
	state: Readable<RecorderState>;
	figures: Readable<LiveFigures>;
}

type Source = {
	sensor: Sensor;
	stop: () => void;
	lastPacketMs: number;
	hr?: { v: number; at: number };
	watts?: { v: number; at: number };
	wheel?: RevCounter;
	crank?: RevCounter;
};

type Measured = Partial<Pick<Sample, 'lat' | 'lon' | 'alt' | 'accuracy' | 'speed' | 'hr' | 'cadence' | 'power'>> & {
	/** Metres from the speed source since the last tick; undefined when there is no source. */
	inc?: number;
};

function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => (c === '+' ? '-' : c === '/' ? '_' : ''));
}

const emptyFigures = (): LiveFigures => ({ elapsedMs: 0, summary: create(RideSummarySchema) });

export function createRecorder(deps: RecorderDeps): Recorder {
	const { store } = deps;
	const state = writable<RecorderState>('idle');
	const figures = writable<LiveFigures>(emptyFigures());

	let ride: RideRow | undefined;
	let settings: RideSettings = deps.settings;
	/** The wheel circumference in metres, from the settings the ride was started under. */
	const circ = () => settings.wheelMm / 1000;
	let samples: Sample[] = [];
	let unsealed: { i: number; sample: Sample }[] = [];
	let nextI = 0;
	let nextSeq = 0;
	let distance = 0;
	let gapNext = false;
	let lastTickMs = 0;
	let slow = 0;
	let autoPaused = false;
	let stopTimer: (() => void) | undefined;
	let chain: Promise<void> = Promise.resolve();

	const sources = new Map<string, Source>();
	let stopSensors: (() => void) | undefined;
	let stopGps: (() => void) | undefined;
	let gpsDist = new GpsDistance();
	let gpsTotal = 0;
	let gpsTaken = 0;
	let fix: { fix: GpsFix; at: number; speed?: number } | undefined;

	const current = () => get(state);

	function onReading(src: Source, r: Reading, nowMs: number): void {
		src.lastPacketMs = nowMs;
		if (r.hr !== undefined) src.hr = { v: r.hr, at: nowMs };
		if (r.watts !== undefined) src.watts = { v: r.watts, at: nowMs };
		if (r.wheel) {
			src.wheel ??= new RevCounter({
				revBits: 32,
				timeHz: src.sensor.kind === 'power' ? 2048 : 1024,
				maxRevsPerSecond: WHEEL_MAX_MS / circ()
			});
			src.wheel.push(r.wheel.revs, r.wheel.time, nowMs);
		}
		if (r.crank) {
			src.crank ??= new RevCounter({ revBits: 16, timeHz: 1024, maxRevsPerSecond: CRANK_MAX_REVS_PER_S });
			src.crank.push(r.crank.revs, r.crank.time, nowMs);
		}
	}

	function listen(): void {
		stopSensors = deps.sensors.subscribe((list) => {
			const ids = new Set(list.map((s) => s.id));
			for (const [id, src] of sources)
				if (!ids.has(id)) {
					src.stop();
					sources.delete(id);
				}
			for (const sensor of list) {
				if (sources.has(sensor.id)) continue;
				const src: Source = { sensor, stop: () => undefined, lastPacketMs: -Infinity };
				src.stop = sensor.onReading((r, nowMs) => onReading(src, r, nowMs));
				sources.set(sensor.id, src);
			}
		});
		if (ride?.kind === RideKind.ROUTE && deps.gps) {
			gpsDist = new GpsDistance();
			gpsTotal = gpsTaken = 0;
			stopGps = deps.gps.onFix((f, nowMs) => {
				const speed = speedFrom(f, gpsDist.baseline); // the baseline before this fix is pushed
				gpsTotal += gpsDist.push(f);
				fix = { fix: f, at: nowMs, speed };
			});
		}
	}

	function stopAll(): void {
		stopTimer?.();
		stopTimer = undefined;
		stopSensors?.();
		stopSensors = undefined;
		stopGps?.();
		stopGps = undefined;
		for (const src of sources.values()) src.stop();
		sources.clear();
		fix = undefined;
	}

	/** The store refused a write: stop at once, never look like recording; what was written stays for "Resume". */
	function lose(e: unknown): void {
		if (current() === 'store_lost') return;
		stopAll();
		state.set('store_lost');
		if (!(e instanceof OfflineError)) console.error('ride recorder: write failed', e);
	}

	/** Queues a write behind the earlier ones; after a refused write none of the later ones applies. */
	function persist(fn: (tx: WriteTx) => void): Promise<void> {
		const p = chain.then(() => {
			if (current() === 'store_lost') throw new Error('the local store was lost');
			return store.write(fn);
		});
		chain = p.catch(lose);
		return p;
	}

	function isLive(src: Source, now: number): boolean {
		return get(src.sensor.state) === 'connected' && now - src.lastPacketMs <= STALE_MS;
	}

	function measure(now: number): Measured {
		const m: Measured = {};
		const live = [...sources.values()].filter((s) => isLive(s, now));
		const fresh = (v: { v: number; at: number } | undefined) => v !== undefined && now - v.at <= STALE_MS;
		let hrAt = -Infinity;
		let wAt = -Infinity;
		for (const s of live) {
			if (fresh(s.hr) && s.hr!.at > hrAt) [m.hr, hrAt] = [Math.round(s.hr!.v), s.hr!.at];
			if (fresh(s.watts) && s.watts!.at > wAt) [m.power, wAt] = [Math.max(0, Math.round(s.watts!.v)), s.watts!.at];
		}
		const pick = (kind: 'csc' | 'power', part: 'wheel' | 'crank') => live.find((s) => s.sensor.kind === kind && s[part]);
		const crank = (pick('csc', 'crank') ?? pick('power', 'crank'))?.crank;
		const rpm = crank?.perMinute(now);
		if (rpm !== undefined) m.cadence = Math.round(rpm);

		// Which speed (design § 4): a wheel sensor, else a power meter's wheel, else GPS on a route ride.
		const wheel = (pick('csc', 'wheel') ?? pick('power', 'wheel'))?.wheel;
		const gpsFresh = fix !== undefined && now - fix.at <= STALE_MS;
		if (wheel) {
			const wrpm = wheel.perMinute(now);
			if (wrpm !== undefined) m.speed = (wrpm / 60) * circ();
			m.inc = wheel.takeRevs() * circ();
		} else if (ride?.kind === RideKind.ROUTE && gpsFresh) {
			if (fix!.speed !== undefined) m.speed = fix!.speed;
			m.inc = gpsTotal - gpsTaken;
		}
		// The sources not chosen this second add nothing, now or later.
		for (const s of sources.values()) s.wheel?.takeRevs();
		gpsTaken = gpsTotal;

		if (ride?.kind === RideKind.ROUTE && gpsFresh) {
			const f = fix!.fix;
			m.lat = f.lat;
			m.lon = f.lon;
			if (Number.isFinite(f.accuracy)) m.accuracy = f.accuracy;
			if (f.alt != null && Number.isFinite(f.alt)) m.alt = f.alt;
		}
		return m;
	}

	function sealOps(): { rows: SampleRow[]; chunk: ReturnType<typeof sealChunk> } | undefined {
		if (!ride || unsealed.length === 0) return undefined;
		const seq = nextSeq;
		const chunk = sealChunk(ride.id, seq, unsealed.map((u) => u.sample));
		const rows = unsealed.map((u) => ({ rideId: ride!.id, i: u.i, seq, sample: toJson(SampleSchema, u.sample) }));
		nextSeq++;
		unsealed = [];
		return { rows, chunk };
	}

	function writeSealed(tx: WriteTx, sealed: ReturnType<typeof sealOps>, group: string): void {
		if (!sealed) return;
		for (const r of sealed.rows) tx.put('samples', r);
		tx.enqueue(appendRideChunk, sealed.chunk, { group });
	}

	function record(m: Measured, now: number): void {
		const r = ride!;
		const { inc, ...fields } = m;
		const sample = create(SampleSchema, { ...fields, tMs: Math.round(now - r.startedAt), gap: gapNext });
		if (inc !== undefined) {
			distance += inc;
			sample.distance = distance;
		}
		gapNext = false;
		const i = nextI++;
		samples.push(sample);
		unsealed.push({ i, sample });
		const sealed = unsealed.length >= CHUNK_SAMPLES ? sealOps() : undefined;
		const row: SampleRow = { rideId: r.id, i, sample: toJson(SampleSchema, sample) };
		void persist((tx) => {
			if (sealed) writeSealed(tx, sealed, r.id);
			else tx.put('samples', row);
		});
		figures.set({ elapsedMs: now - r.startedAt, sample, summary: computeSummary(samples, settings) });
	}

	function setRide(next: RideRow): RideRow {
		ride = next;
		return next;
	}

	function pauseNow(auto: boolean): Promise<void> {
		const r = ride!;
		state.set('paused');
		autoPaused = auto;
		slow = 0;
		gapNext = true;
		const sealed = sealOps();
		const row = setRide({ ...r, state: 'paused' });
		return persist((tx) => {
			writeSealed(tx, sealed, r.id);
			tx.put('rides', row);
		});
	}

	function resumeNow(): Promise<void> {
		state.set('recording');
		autoPaused = false;
		slow = 0;
		gapNext = true;
		const row = setRide({ ...ride!, state: 'recording' });
		return persist((tx) => tx.put('rides', row));
	}

	function tick(): void {
		const s = current();
		if (!ride || (s !== 'recording' && s !== 'paused')) return;
		try {
			const now = deps.now();
			if (now - lastTickMs >= GAP_MS) gapNext = true; // suspended: the missing seconds are neither samples nor slow
			lastTickMs = now;
			const m = measure(now);
			if (s === 'paused') {
				if (!autoPaused || m.speed === undefined || m.speed < MOVING_MS) return;
				void resumeNow().catch(() => undefined);
			}
			record(m, now);
			if (ride.kind !== RideKind.ROUTE || !deps.autoPause) return;
			slow = m.speed !== undefined && m.speed < MOVING_MS ? slow + 1 : 0;
			if (slow >= AUTO_PAUSE_SAMPLES) void pauseNow(true).catch(() => undefined);
		} catch (e) {
			lose(e);
		}
	}

	function run(now: number): void {
		lastTickMs = now;
		listen();
		stopTimer = deps.setTimer.every(TICK_MS, tick);
	}

	function reset(): void {
		samples = [];
		unsealed = [];
		nextI = nextSeq = 0;
		distance = 0;
		slow = 0;
		autoPaused = false;
		gapNext = false;
	}

	/** Seals what is left, queues FinishRide and stores the row with its summary, in one write. */
	async function finishAt(endedAt: number): Promise<void> {
		const r = ride!;
		stopAll();
		const sealed = sealOps();
		const summary = computeSummary(samples, settings);
		const row = setRide({ ...r, state: 'finished', endedAt, chunkCount: nextSeq, summary: toJson(RideSummarySchema, summary) });
		const msg = finishRideMessage(r.id, nextSeq, endedAt);
		await persist((tx) => {
			writeSealed(tx, sealed, r.id);
			tx.enqueue(finishRide, msg, { group: r.id });
			tx.put('rides', row);
		}).catch(() => undefined);
		if (current() === 'store_lost') return;
		state.set('finished');
		// Housekeeping only: the next finish tries again.
		await pruneFinished(store).catch(() => undefined);
	}

	async function load(id: string): Promise<void> {
		const found = await loadRide(store, id);
		if (!found) throw new Error(`no ride ${id} on this phone`);
		reset();
		ride = found.row;
		settings = fromJson(RideSettingsSchema, found.row.settings);
		for (const r of found.samples) {
			const sample = fromJson(SampleSchema, r.sample);
			samples.push(sample);
			if (r.seq === undefined) unsealed.push({ i: r.i, sample });
			else nextSeq = Math.max(nextSeq, r.seq + 1);
			if (sample.distance !== undefined) distance = sample.distance;
			nextI = r.i + 1;
		}
	}

	return {
		state: { subscribe: state.subscribe },
		figures: { subscribe: figures.subscribe },

		async start(kind, name) {
			if (current() !== 'idle' && current() !== 'finished') throw new Error(`cannot start while ${current()}`);
			const now = deps.now();
			reset();
			settings = deps.settings;
			const row: RideRow = {
				id: newId(),
				kind,
				name,
				startedAt: now,
				settings: toJson(RideSettingsSchema, settings),
				state: 'recording'
			};
			const msg = createRideMessage(row);
			await store.write((tx) => {
				tx.put('rides', row);
				tx.enqueue(createRide, msg, { group: row.id });
			});
			ride = row;
			figures.set(emptyFigures());
			state.set('recording');
			run(now);
			return row.id;
		},

		async pause() {
			if (current() === 'paused') autoPaused = false; // a tap makes an automatic pause a manual one
			if (current() !== 'recording') return;
			await pauseNow(false).catch(() => undefined);
		},

		async resume() {
			if (current() !== 'paused') return;
			await resumeNow().catch(() => undefined);
		},

		async finish() {
			const s = current();
			if (s !== 'recording' && s !== 'paused') return;
			await finishAt(deps.now());
		},

		async recoverable() {
			const open = (await store.list<RideRow>('rides')).filter((r) => r.state === 'recording' || r.state === 'paused');
			return open.sort((a, b) => b.startedAt - a.startedAt)[0];
		},

		async resumeFrom(id) {
			await load(id);
			const now = deps.now();
			gapNext = true;
			state.set('recording');
			if (ride!.state !== 'recording') await resumeNow();
			run(now);
		},

		async finishNow(id) {
			await load(id);
			const last = samples.at(-1);
			await finishAt(ride!.startedAt + (last?.tMs ?? 0));
		}
	};
}
