// The ride screen's recorder, one per local store: it outlives the page, so leaving /ride mid-ride keeps recording,
// and coming back shows the same ride rather than offering to resume it. It holds the wake lock, runs GPS on a route
// ride and tells the shell (active.ts) while a ride is open.
import { create } from '@bufbuild/protobuf';
import type { Store } from '@hom3lab/tenant-kit-ui/offline';
import type { Profile } from '../gen/trackstand/v1/profile_pb';
import { RideKind, RideSettingsSchema } from '../gen/trackstand/v1/rides_pb';
import { rideActive } from './active';
import type { RideRow } from './chunks';
import { GpsSource } from './gps';
import { createRecorder, type Recorder, type RecorderState } from './recorder';
import { sensors } from './sensors/registry';
import { holdWakeLock } from './wake';

const now = () => performance.timeOrigin + performance.now();

export class RideSession {
	/** The profile new rides take their settings from; the page sets it once read. */
	profile: Profile | undefined;
	/** The open ride's kind: GPS runs only for a route ride. */
	kind: RideKind = RideKind.STATIC;
	readonly gps = new GpsSource();
	readonly recorder: Recorder;
	private releaseWake: (() => void) | undefined;

	constructor(readonly store: Store) {
		const session = this;
		this.recorder = createRecorder({
			store,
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
			get autoPause() {
				return session.profile?.autoPause ?? false;
			}
		});
		this.recorder.state.subscribe((s) => this.follow(s));
	}

	start(kind: RideKind): Promise<string> {
		this.kind = kind;
		return this.recorder.start(kind, '');
	}

	resumeFrom(row: RideRow): Promise<void> {
		this.kind = row.kind;
		return this.recorder.resumeFrom(row.id);
	}

	private follow(s: RecorderState): void {
		const open = s === 'recording' || s === 'paused';
		rideActive.set(open);
		if (open) {
			this.releaseWake ??= holdWakeLock();
			if (this.kind === RideKind.ROUTE) this.gps.start();
		} else {
			this.releaseWake?.();
			this.releaseWake = undefined;
			this.gps.stop();
		}
	}
}

let current: RideSession | undefined;

/** The session for this store: a new one when the store is new (another person, or the store opened again). */
export function rideSession(store: Store): RideSession {
	if (current?.store !== store) current = new RideSession(store);
	return current;
}
