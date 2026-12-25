// The ride recorder (design § 3): one sample a second from the sensors and GPS, kept in the local store, sealed into
// 60-sample chunks queued in the outbox, recoverable after a crash. Every write is one store.write built beforehand.
import { create, toJson } from '@bufbuild/protobuf';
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
	openRide,
	parseRide,
	pruneFinished,
	sealChunk,
	type RideRow,
	type SampleRow
} from './chunks';
import type { RideLock } from './lock';
import type { Sensor } from './sensors/sensor';
import { Sources, type GpsSource, type Measured } from './sources';
import { computeSummary } from './summary';

export type { GpsFix, GpsSource } from './sources';

const TICK_MS = 1000;
/** A tick this late after the previous one means the page was suspended: the next sample is a gap. */
const GAP_MS = 2000;
const MOVING_MS = 1 / 3.6;
const AUTO_PAUSE_SAMPLES = 5;
/** Faster than anybody walks a bike, slower than most riding: held this many samples in a pause by hand, it is a ride. */
const RIDING_MS = 8 / 3.6;
const RIDING_SAMPLES = 5;
/** A pause by hand is watched for riding from the first standstill, or this long after it. */
const WATCH_AFTER_MS = 60_000;

/** A repeating timer; the returned function cancels it. */
export type Timers = { every(ms: number, fn: () => void): () => void };

export type RecorderState = 'idle' | 'recording' | 'paused' | 'finished' | 'store_lost';
/** samples: the open ride's samples so far, oldest first (the dashboard's 3 s power and track); never mutated by a reader. */
export type LiveFigures = { elapsedMs: number; sample?: Sample; summary: RideSummary; samples: readonly Sample[] };

/** The open ride's pause, begun at `since` (epoch ms). auto: it ends when the bike moves; by hand, moving says that it does. */
export type Pause = { auto: boolean; since: number; moving: boolean };

/** Epoch ms from the last sample before a page load to the Resume after it: time that counts, distance that does not. */
export type Missed = { from: number; to: number };

/** When recording stopped because the store refused (epoch ms), and whether this device had no room left. */
export type Lost = { at: number; full: boolean };

/** Another tab records a ride, or finished this one: the page shows an older state of this phone than the store holds. */
export class RideTaken extends Error {}

export type RecorderDeps = {
	store: Store;
	/** Held from before the first write of a ride until it is finished or the store is lost. */
	lock: Pick<RideLock, 'take' | 'release'>;
	/** Epoch milliseconds from a monotonic clock (performance.timeOrigin + performance.now()); tMs never decreases. */
	now: () => number;
	setTimer: Timers;
	sensors: Readable<Sensor[]>;
	gps?: GpsSource;
	settings: RideSettings;
	/** Whether the rider confirmed the wheel size in `settings`. */
	wheelConfirmed: boolean;
	autoPause: boolean;
};

export interface Recorder {
	/** Queues CreateRide and starts ticking; rejects, with nothing kept, when the store refuses the write or with RideTaken. */
	start(kind: RideKind, name: string): Promise<string>;
	pause(): Promise<void>;
	resume(): Promise<void>;
	finish(): Promise<void>;
	/** The ride left recording or paused on this phone, if any (the newest). */
	recoverable(): Promise<RideRow | undefined>;
	/**
	 * "Resume": recording again from the stored samples; the first new sample is a gap. Rejects while a ride is open here,
	 * when the ride cannot be read, or with RideTaken; a refused write afterwards resolves and leaves `state` at 'store_lost'.
	 */
	resumeFrom(id: string): Promise<void>;
	/** "Finish it now": seals what is stored and finishes the ride at its last sample. */
	finishNow(id: string): Promise<void>;
	/** Writes the open ride again: a paused one writes nothing else, so only this tells it that its store is gone. */
	check(): Promise<void>;
	state: Readable<RecorderState>;
	figures: Readable<LiveFigures>;
	/** Set while the state is 'store_lost'. */
	lost: Readable<Lost | undefined>;
	/** Set while the state is 'paused'. */
	paused: Readable<Pause | undefined>;
	/** The open ride's newest stretch without a page to record it. */
	missed: Readable<Missed | undefined>;
}

function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => (c === '+' ? '-' : c === '/' ? '_' : ''));
}

const emptyFigures = (): LiveFigures => ({ elapsedMs: 0, summary: create(RideSummarySchema), samples: [] });

export function createRecorder(deps: RecorderDeps): Recorder {
	const { store } = deps;
	const state = writable<RecorderState>('idle');
	const figures = writable<LiveFigures>(emptyFigures());
	const missed = writable<Missed | undefined>(undefined);
	const paused = writable<Pause | undefined>(undefined);
	const lost = writable<Lost | undefined>(undefined);

	let ride: RideRow | undefined;
	let settings: RideSettings = deps.settings;
	let samples: Sample[] = [];
	let unsealed: { i: number; sample: Sample }[] = [];
	let nextI = 0;
	let nextSeq = 0;
	let distance = 0;
	let gapNext = false;
	/** How far the clock was behind the ride's last second when the ride was taken up again: it goes on from there. */
	let behind = 0;
	let lastTickMs = 0;
	let slow = 0;
	/** Samples in a row at riding speed, in a pause by hand. */
	let fast = 0;
	let watching = false;
	let stopTimer: (() => void) | undefined;
	let chain: Promise<void> = Promise.resolve();
	let sources: Sources | undefined;
	/** Set synchronously while a start, a recovery or a finish is under way: every other control waits it out. */
	let busy: 'starting' | 'resuming' | 'finishing' | undefined;

	const current = () => get(state);
	/** The ride's time so far: a clock that was set back neither shortens it nor stops it. */
	const elapsed = (now: number) => Math.max(samples.at(-1)?.tMs ?? 0, now - ride!.startedAt + behind);

	function listen(): void {
		// The circumference is the one the ride was started under (a recovered ride keeps its own).
		sources = new Sources(ride!.gpsOnly ? undefined : settings.wheelMm / 1000, ride!.kind === RideKind.ROUTE);
		sources.listen(deps.sensors, deps.gps);
	}

	function stopAll(): void {
		stopTimer?.();
		stopTimer = undefined;
		sources?.stop();
		sources = undefined;
	}

	/** The store refused a write: stop at once, never look like recording; what was written stays for "Resume". */
	function lose(e: unknown): void {
		if (current() === 'store_lost') return;
		stopAll();
		const cause = e instanceof OfflineError ? e.cause : undefined;
		lost.set({ at: deps.now(), full: cause instanceof DOMException && cause.name === 'QuotaExceededError' });
		state.set('store_lost');
		deps.lock.release();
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
		const tMs = Math.round(elapsed(now));
		const sample = create(SampleSchema, { ...fields, tMs, gap: gapNext });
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
		figures.set({ elapsedMs: elapsed(now), sample, summary: computeSummary(samples, settings), samples });
	}

	function setRide(next: RideRow): RideRow {
		ride = next;
		return next;
	}

	function pauseNow(auto: boolean): Promise<void> {
		const r = ride!;
		paused.set({ auto, since: deps.now(), moving: false });
		state.set('paused');
		slow = fast = 0;
		watching = false;
		gapNext = true;
		const sealed = sealOps();
		const row = setRide({ ...r, state: 'paused', autoPaused: auto });
		return persist((tx) => {
			writeSealed(tx, sealed, r.id);
			tx.put('rides', row);
		});
	}

	function resumeNow(): Promise<void> {
		state.set('recording');
		paused.set(undefined);
		slow = 0;
		gapNext = true;
		const row = setRide({ ...ride!, state: 'recording', autoPaused: false });
		return persist((tx) => tx.put('rides', row));
	}

	/** Whether the rider rides on in a pause made by hand: a roll to a stop is not that, so it waits for one first. */
	function watchPause(p: Pause, speed: number | undefined, now: number): void {
		slow = speed !== undefined && speed < MOVING_MS ? slow + 1 : 0;
		fast = speed !== undefined && speed >= RIDING_MS ? fast + 1 : 0;
		watching ||= slow >= AUTO_PAUSE_SAMPLES || now - p.since >= WATCH_AFTER_MS;
		const moving = p.moving ? slow < AUTO_PAUSE_SAMPLES : watching && fast >= RIDING_SAMPLES;
		if (moving !== p.moving) paused.set({ ...p, moving });
	}

	function tick(): void {
		const s = current();
		if (!ride || !sources || busy || (s !== 'recording' && s !== 'paused')) return;
		try {
			const now = deps.now();
			if (now - lastTickMs >= GAP_MS) {
				// Suspended: the missing seconds are neither samples nor slow, and the slow run starts again.
				gapNext = true;
				slow = fast = 0;
			}
			lastTickMs = now;
			const m: Measured = sources.measure(now);
			const p = get(paused);
			if (s === 'paused' && p) {
				figures.update((f) => ({ ...f, elapsedMs: elapsed(now) }));
				if (!p.auto) return watchPause(p, m.speed, now);
				if (m.speed === undefined || m.speed < MOVING_MS) return;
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
		slow = behind = 0;
		gapNext = false;
		missed.set(undefined);
		paused.set(undefined);
	}

	/** Seals what is left, queues FinishRide and stores the row with its summary, in one write. */
	async function finishAt(endedAt: number): Promise<void> {
		const r = ride!;
		busy = 'finishing';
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
		busy = undefined;
		if (current() === 'store_lost') return;
		missed.set(undefined);
		paused.set(undefined);
		state.set('finished');
		deps.lock.release();
		// Housekeeping only: the next finish tries again.
		void pruneFinished(store).catch(() => undefined);
	}

	const closed = () => current() === 'idle' || current() === 'finished';

	/** Runs `fn` with the ride lock held; what it rejects with lets the lock go. */
	async function locked<T>(fn: () => Promise<T>): Promise<T> {
		if (!(await deps.lock.take())) throw new RideTaken('another tab holds the ride lock');
		try {
			return await fn();
		} catch (e) {
			deps.lock.release();
			throw e;
		}
	}

	async function load(id: string): Promise<void> {
		const found = await parseRide(store, id);
		if (found.row.state === 'finished') throw new RideTaken(`ride ${id} is finished`);
		reset();
		ride = found.row;
		settings = found.settings;
		for (const { i, seq, sample } of found.samples) {
			samples.push(sample);
			if (seq === undefined) unsealed.push({ i, sample });
			else nextSeq = Math.max(nextSeq, seq + 1);
			if (sample.distance !== undefined) distance = sample.distance;
			nextI = i + 1;
		}
	}

	return {
		state: { subscribe: state.subscribe },
		figures: { subscribe: figures.subscribe },
		missed: { subscribe: missed.subscribe },
		paused: { subscribe: paused.subscribe },
		lost: { subscribe: lost.subscribe },

		async start(kind, name) {
			if (busy || !closed()) throw new Error(`cannot start while ${busy ?? current()}`);
			busy = 'starting';
			const now = deps.now();
			reset();
			settings = deps.settings;
			const row: RideRow = {
				id: newId(),
				kind,
				name,
				startedAt: now,
				settings: toJson(RideSettingsSchema, settings),
				gpsOnly: kind === RideKind.ROUTE && !deps.wheelConfirmed,
				state: 'recording'
			};
			const msg = createRideMessage(row);
			try {
				await locked(() =>
					store.write((tx) => {
						tx.put('rides', row);
						tx.enqueue(createRide, msg, { group: row.id });
					})
				);
			} finally {
				busy = undefined;
			}
			ride = row;
			figures.set(emptyFigures());
			state.set('recording');
			run(now);
			return row.id;
		},

		async pause() {
			if (busy) return;
			// A tap makes an automatic pause a manual one.
			if (current() === 'paused' && get(paused)?.auto) {
				paused.update((p) => p && { ...p, auto: false });
				const row = setRide({ ...ride!, autoPaused: false });
				await persist((tx) => tx.put('rides', row)).catch(() => undefined);
				return;
			}
			if (current() !== 'recording') return;
			await pauseNow(false).catch(() => undefined);
		},

		async resume() {
			if (busy || current() !== 'paused') return;
			await resumeNow().catch(() => undefined);
		},

		async finish() {
			const s = current();
			if (busy || (s !== 'recording' && s !== 'paused')) return;
			await finishAt(deps.now() + behind);
		},

		recoverable: () => openRide(store),

		async check() {
			if (busy || !ride || closed() || current() === 'store_lost') return;
			const row = ride;
			await persist((tx) => tx.put('rides', row)).catch(() => undefined);
		},

		async resumeFrom(id) {
			if (busy || !closed()) throw new Error(`cannot resume while ${busy ?? current()}`);
			busy = 'resuming';
			try {
				await locked(() => load(id));
			} finally {
				busy = undefined;
			}
			const now = deps.now();
			gapNext = true;
			const { startedAt } = ride!;
			behind = Math.max(0, startedAt + (samples.at(-1)?.tMs ?? 0) - now);
			missed.set({ from: startedAt + (samples.at(-1)?.tMs ?? 0), to: now });
			figures.set({ elapsedMs: elapsed(now), sample: samples.at(-1), summary: computeSummary(samples, settings), samples });
			state.set('recording');
			if (ride!.state !== 'recording') void resumeNow().catch(() => undefined);
			run(now);
		},

		async finishNow(id) {
			if (busy || !closed()) throw new Error(`cannot finish while ${busy ?? current()}`);
			busy = 'finishing';
			try {
				await locked(() => load(id));
			} catch (e) {
				busy = undefined;
				throw e;
			}
			const last = samples.at(-1);
			await finishAt(ride!.startedAt + (last?.tMs ?? 0));
		}
	};
}
