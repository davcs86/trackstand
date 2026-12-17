// GPS over the Geolocation API. Implements the recorder's GpsSource (onFix) and keeps the newest fix for latest().
import type { GpsFix, GpsSource as FixSource } from './sources';

/** What the ride screen shows: no fix yet, fixes arriving, permission refused, or the position unavailable. */
export type GpsState = 'waiting' | 'ok' | 'denied' | 'unavailable';

/** A fix older than this is not returned by latest(). */
const FRESH_MS = 3000;
const PERMISSION_DENIED = 1;

/** The part of navigator.geolocation used here. */
export interface GeolocationLike {
	watchPosition(
		ok: (p: GeolocationPosition) => void,
		err: (e: GeolocationPositionError) => void,
		options?: PositionOptions
	): number;
	clearWatch(id: number): void;
}

const monotonicNow = () => performance.timeOrigin + performance.now();

export class GpsSource implements FixSource {
	private watchId: number | undefined;
	private newest: { fix: GpsFix; at: number } | undefined;
	private fns = new Set<(fix: GpsFix, nowMs: number) => void>();
	private current: GpsState = 'waiting';

	/** geo is undefined where the browser has no Geolocation API: the state is then 'unavailable'. now is epoch ms. */
	constructor(
		private readonly geo: GeolocationLike | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation,
		private readonly now: () => number = monotonicNow
	) {}

	get state(): GpsState {
		return this.current;
	}

	start(): void {
		if (this.watchId !== undefined) return;
		this.current = 'waiting';
		if (!this.geo) {
			this.current = 'unavailable';
			return;
		}
		try {
			this.watchId = this.geo.watchPosition((p) => this.onPosition(p), (e) => this.onError(e), {
				enableHighAccuracy: true,
				maximumAge: 0
			});
		} catch {
			this.current = 'unavailable';
		}
	}

	stop(): void {
		if (this.watchId === undefined) return;
		try {
			this.geo?.clearWatch(this.watchId);
		} catch {
			// nothing to clear
		}
		this.watchId = undefined;
		this.newest = undefined;
	}

	/** The newest fix, unless it arrived more than 3 s before nowMs. */
	latest(nowMs: number): GpsFix | undefined {
		return this.newest && nowMs - this.newest.at <= FRESH_MS ? this.newest.fix : undefined;
	}

	onFix(fn: (fix: GpsFix, nowMs: number) => void): () => void {
		this.fns.add(fn);
		return () => this.fns.delete(fn);
	}

	private onPosition(p: GeolocationPosition): void {
		const c = p.coords;
		const fix: GpsFix = { lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, t: p.timestamp };
		if (c.altitude != null) fix.alt = c.altitude;
		if (c.speed != null && Number.isFinite(c.speed)) fix.speed = c.speed;
		const at = this.now();
		this.newest = { fix, at };
		this.current = 'ok';
		for (const fn of [...this.fns]) {
			try {
				fn(fix, at);
			} catch {
				// a listener's failure must not stop the watch
			}
		}
	}

	private onError(e: GeolocationPositionError): void {
		this.current = e.code === PERMISSION_DENIED ? 'denied' : 'unavailable';
	}
}
