// The ride screen's recorder, one per local store: it outlives the page, so leaving /ride mid-ride keeps recording,
// and coming back shows the same ride rather than offering to resume it. It holds the wake lock, runs GPS on a route
// ride, feeds the ride's live links (live.ts) and tells the shell (active.ts) while a ride is open.
import { create } from '@bufbuild/protobuf';
import type { Store } from '@hom3lab/tenant-kit-ui/offline';
import { get, writable } from 'svelte/store';
import { Units, type Profile } from '../gen/trackstand/v1/profile_pb';
import { hold, left, storageLost, type Offline } from '../offline/client';
import { RideKind, RideSettingsSchema } from '../gen/trackstand/v1/rides_pb';
import { rideActive } from './active';
import type { RideRow } from './chunks';
import { browserAudio } from './cue-audio';
import { createCueRunner } from './cue-runner';
import { GpsSource } from './gps';
import { endLive, sendLive, startLive, type LiveLinks } from './live';
import { rideLock, type RideLock } from './lock';
import { createRecorder, type Recorder, type RecorderState } from './recorder';
import { sensors } from './sensors/registry';
import { liveLinks, sharesOf, type ShareRow } from './shares';
import { holdWakeLock } from './wake';

const now = () => performance.timeOrigin + performance.now();

const UPDATE_WAITS = 'An update is ready. You can apply it after your ride.';

/** The recorder lives in the page: a reload, a closed tab or a typed address ends it, so the browser asks first. */
const askBeforeLeaving = (e: BeforeUnloadEvent) => e.preventDefault();

/** The browser asks before the page is left, and no update of the app reloads it, until the returned function is called. */
function keepPage(): () => void {
	const release = hold(UPDATE_WAITS);
	addEventListener('beforeunload', askBeforeLeaving);
	return () => {
		removeEventListener('beforeunload', askBeforeLeaving);
		release();
	};
}

export class RideSession {
	/** The profile new rides take their settings from; the page sets it once read. */
	profile: Profile | undefined;
	/** The open ride's kind: GPS runs only for a route ride. */
	kind: RideKind = RideKind.STATIC;
	/** The open ride counts no wheel (RideRow.gpsOnly). */
	gpsOnly = false;
	/** The ride this session started or resumed; open while the recorder is recording or paused. */
	rideId: string | undefined;
	readonly gps = new GpsSource();
	readonly recorder: Recorder;
	/** Held while this page's ride is recording or paused, so that no other tab takes the ride over. */
	readonly lock: RideLock;
	/** The spoken cues (design § 5): follow the recorder from `announceStart` or `resumeFrom` (which speak inside the tap) until the ride ends. */
	readonly cues;
	/** The open ride's links as this phone keeps them; reloadShares reads them again. */
	readonly shares = writable<ShareRow[]>([]);
	private releaseWake: (() => void) | undefined;
	private releasePage: (() => void) | undefined;
	/** Recording or paused, as this session last heard. */
	private open = false;
	private stopLive: (() => void) | undefined;
	/** Stops waiting for the first tap after a page load. */
	private untap: (() => void) | undefined;

	constructor(
		readonly store: Store,
		userId: string
	) {
		const session = this;
		this.lock = rideLock(userId);
		this.recorder = createRecorder({
			store,
			lock: this.lock,
			now,
			setTimer: {
				every(ms, fn) {
					const id = setInterval(fn, ms);
					return () => clearInterval(id);
				}
			},
			sensors,
			gps: this.gps,
			// Read at each start: the profile fetched last.
			get settings() {
				const p = session.profile;
				return create(RideSettingsSchema, p ? { wheelMm: p.wheelMm, zoneFloors: p.zoneFloors } : {});
			},
			get wheelConfirmed() {
				return session.profile?.wheelConfirmed ?? false;
			},
			get autoPause() {
				return session.profile?.autoPause ?? false;
			}
		});
		this.cues = createCueRunner({
			now,
			state: this.recorder.state,
			figures: this.recorder.figures,
			paused: this.recorder.paused,
			sensors,
			rules: () => session.profile?.cues,
			context: () => ({
				units: session.profile?.units === Units.IMPERIAL ? 'imperial' : 'metric',
				zoneFloors: session.profile?.zoneFloors ?? []
			}),
			...browserAudio()
		});
		this.recorder.state.subscribe((s) => this.follow(s));
		// The kit left a store (an upload refused as another person's). A paused ride writes nothing, so its recorder
		// never reaches store_lost: let go of what it holds as if it had.
		let seen: number | undefined;
		left.subscribe((n) => {
			if (seen !== undefined && n !== seen && get(this.recorder.state) === 'paused') {
				this.follow('store_lost');
				this.lock.release();
				unwatch();
			}
			seen = n;
		});
		const unwatch = storageLost.subscribe((lost) => {
			this.guard();
			if (lost) void this.recorder.check();
		});
	}

	/**
	 * Call inside the Start tap, before anything is awaited: it speaks "Ride started", which is what lets later cues
	 * sound on a phone, and begins the ride's cues.
	 */
	announceStart(): void {
		this.cues.begin('Ride started');
	}

	async start(kind: RideKind): Promise<string> {
		this.kind = kind;
		this.gpsOnly = kind === RideKind.ROUTE && !this.profile?.wheelConfirmed;
		// The recorder reports 'recording' before it hands back the id: the feed starts once the id is known.
		this.rideId = undefined;
		this.shares.set([]);
		const id = await this.recorder.start(kind, '').catch((e) => this.refused('Ride not started', e));
		this.rideId = id;
		this.feed(get(this.recorder.state));
		return id;
	}

	resumeFrom(row: RideRow): Promise<void> {
		this.adopt(row);
		this.cues.begin('Ride resumed');
		return this.recorder
			.resumeFrom(row.id)
			.catch((e) => this.refused('Ride not resumed', e))
			.then(() => this.reloadShares());
	}

	/** Goes on with `row` without a tap. False where the lock cannot prove that no other page has the ride. */
	async goOn(row: RideRow): Promise<boolean> {
		if (!(await this.lock.take()) || !this.lock.holds()) return false;
		this.adopt(row);
		await this.recorder.resumeFrom(row.id);
		this.speakAtTap();
		await this.reloadShares();
		return true;
	}

	private adopt(row: RideRow): void {
		this.kind = row.kind;
		this.gpsOnly = row.gpsOnly ?? false;
		this.rideId = row.id;
		this.shares.set([]);
	}

	/**
	 * No browser lets a page sound before a tap: the cues begin inside the first one that leaves the ride recording. A tap
	 * on a Finish is not it: a ride that ends does not say that it was resumed.
	 */
	private speakAtTap(): void {
		const tap = (e: MouseEvent) => {
			if (get(this.recorder.state) !== 'recording' || (e.target as Element).closest('[data-finish]')) return;
			this.untap?.();
			this.cues.begin('Ride resumed');
		};
		addEventListener('click', tap);
		this.untap = () => {
			removeEventListener('click', tap);
			this.untap = undefined;
		};
	}

	/** The tap had to speak before the answer was known: what it said is taken back. */
	private refused(announcement: string, e: unknown): never {
		this.cues.fail(announcement);
		throw e;
	}

	/** Reads the open ride's links from the store again (after a mint, a revoke, or a revoke the server applied). */
	async reloadShares(): Promise<void> {
		const id = this.rideId;
		if (id === undefined) return;
		const rows = await sharesOf(this.store, id);
		if (this.rideId === id) this.shares.set(rows);
	}

	/** The ride being recorded or paused on this page, if any: it must be finished before it is resent or deleted. */
	openRide(): string | undefined {
		const s = get(this.recorder.state);
		return s === 'recording' || s === 'paused' ? this.rideId : undefined;
	}

	/** An open ride keeps its page. A lost store lets go, because the storage alert's own Reload is the way on then. */
	private guard(): void {
		if (this.open && !get(storageLost)) this.releasePage ??= keepPage();
		else {
			this.releasePage?.();
			this.releasePage = undefined;
		}
	}

	private follow(s: RecorderState): void {
		this.open = s === 'recording' || s === 'paused';
		rideActive.set(this.open);
		this.feed(s);
		this.guard();
		if (this.open) {
			this.releaseWake ??= holdWakeLock();
			if (this.kind === RideKind.ROUTE) this.gps.start();
		} else {
			this.releaseWake?.();
			this.releaseWake = undefined;
			this.gps.stop();
			this.untap?.();
		}
	}

	private readonly watched: LiveLinks = () => {
		const live = liveLinks(get(this.shares), Date.now());
		return live.length === 0
			? undefined
			: { location: live.some((r) => r.withLocation), paused: get(this.recorder.state) === 'paused' };
	};

	/** A new link shows the ride as it is, paused too, without waiting for the feed's next turn. */
	sendLiveNow(): void {
		const id = this.openRide();
		if (id !== undefined) sendLive(id, this.recorder.figures, this.watched);
	}

	/** Snapshots go out while the ride is open, paused too; at finish the server is told, so the ride's links end. */
	private feed(s: RecorderState): void {
		const id = this.rideId;
		if ((s === 'recording' || s === 'paused') && id !== undefined) {
			this.stopLive ??= startLive(id, this.recorder.figures, this.watched);
			return;
		}
		this.stopLive?.();
		this.stopLive = undefined;
		if (s === 'finished' && id !== undefined && get(this.shares).length > 0) endLive(id);
	}
}

let current: RideSession | undefined;

/** The session for this store: a new one when the store is new (another person, or the store opened again). */
export function rideSession({ store, identity }: Pick<Offline, 'store' | 'identity'>): RideSession {
	if (current?.store !== store) current = new RideSession(store, identity.userId);
	return current;
}
