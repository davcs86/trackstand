// The recorder's inputs: each sensor's newest values and revolution counters, and GPS; measure() merges them into
// one second's sample fields and the metres the chosen speed source covered since the previous call.
import { get, type Readable } from 'svelte/store';
import type { Sample } from '../gen/trackstand/v1/rides_pb';
import { GpsDistance, speedFrom, type Fix } from './geo';
import { RevCounter } from './sensors/rates';
import type { Reading, Sensor } from './sensors/sensor';

/** A value older than this is not merged into a sample. */
const STALE_MS = 3000;
const CRANK_MAX_REVS_PER_S = 4;
const WHEEL_MAX_MS = 100 / 3.6;

export type GpsFix = Fix & { alt?: number | null };
export interface GpsSource {
	/** nowMs is the fix's arrival time. Returns the unsubscribe. */
	onFix(fn: (fix: GpsFix, nowMs: number) => void): () => void;
}

export type Measured = Partial<Pick<Sample, 'lat' | 'lon' | 'alt' | 'accuracy' | 'speed' | 'hr' | 'cadence' | 'power'>> & {
	/** Metres from the speed source since the last call; undefined when there is no source. */
	inc?: number;
};

type Value = { v: number; at: number };
type Source = {
	sensor: Sensor;
	stop: () => void;
	lastPacketMs: number;
	hr?: Value;
	watts?: Value;
	wheel?: RevCounter;
	crank?: RevCounter;
	/**
	 * When another source last gave distance while this wheel was silent. Until a notification newer than that, the
	 * wheel is not in charge; the first delta after it spans the covered time and is dropped.
	 */
	coveredAt?: number;
};

export class Sources {
	private readonly sources = new Map<string, Source>();
	private stops: (() => void)[] = [];
	private gpsDist = new GpsDistance();
	private gpsTotal = 0;
	private gpsTaken = 0;
	private gpsCovered = false;
	private fix: { fix: GpsFix; at: number; speed?: number } | undefined;

	/** circ is the wheel circumference in metres, undefined when nobody confirmed one: no wheel counts then. Route rides use GPS. */
	constructor(
		private readonly circ: number | undefined,
		private readonly route: boolean
	) {}

	listen(sensors: Readable<Sensor[]>, gps?: GpsSource): void {
		this.stops.push(
			sensors.subscribe((list) => {
				const ids = new Set(list.map((s) => s.id));
				for (const [id, src] of this.sources)
					if (!ids.has(id)) {
						src.stop();
						this.sources.delete(id);
					}
				for (const sensor of list) {
					if (this.sources.has(sensor.id)) continue;
					const src: Source = { sensor, stop: () => undefined, lastPacketMs: -Infinity };
					src.stop = sensor.onReading((r, nowMs) => this.onReading(src, r, nowMs));
					this.sources.set(sensor.id, src);
				}
			})
		);
		if (this.route && gps)
			this.stops.push(
				gps.onFix((f, nowMs) => {
					const speed = speedFrom(f, this.gpsDist.baseline); // the baseline before this fix is pushed
					this.gpsTotal += this.gpsDist.push(f);
					this.fix = { fix: f, at: nowMs, speed };
				})
			);
	}

	stop(): void {
		for (const s of this.stops) s();
		this.stops = [];
		for (const src of this.sources.values()) src.stop();
		this.sources.clear();
		this.fix = undefined;
	}

	private onReading(src: Source, r: Reading, nowMs: number): void {
		src.lastPacketMs = nowMs;
		if (r.hr !== undefined) src.hr = { v: r.hr, at: nowMs };
		if (r.watts !== undefined) src.watts = { v: r.watts, at: nowMs };
		const { circ } = this;
		if (r.wheel && circ !== undefined) {
			src.wheel ??= new RevCounter({
				revBits: 32,
				timeHz: src.sensor.kind === 'power' ? 2048 : 1024,
				maxRevsPerSecond: WHEEL_MAX_MS / circ
			});
			src.wheel.push(r.wheel.revs, r.wheel.time, nowMs);
		}
		if (r.crank) {
			src.crank ??= new RevCounter({ revBits: 16, timeHz: 1024, maxRevsPerSecond: CRANK_MAX_REVS_PER_S });
			src.crank.push(r.crank.revs, r.crank.time, nowMs);
		}
	}

	measure(now: number): Measured {
		const m: Measured = {};
		const isLive = (s: Source) => get(s.sensor.state) === 'connected' && now - s.lastPacketMs <= STALE_MS;
		const fresh = (v: Value | undefined): v is Value => v !== undefined && now - v.at <= STALE_MS;
		const live = [...this.sources.values()].filter(isLive);
		const backSince = (s: Source) => s.coveredAt === undefined || s.lastPacketMs > s.coveredAt;
		const inCharge = live.filter(backSince);
		let hrAt = -Infinity;
		let wAt = -Infinity;
		for (const s of live) {
			if (fresh(s.hr) && s.hr.at > hrAt) [m.hr, hrAt] = [Math.round(s.hr.v), s.hr.at];
			if (fresh(s.watts) && s.watts.at > wAt) [m.power, wAt] = [Math.max(0, Math.round(s.watts.v)), s.watts.at];
		}
		const pick = (kind: 'csc' | 'power', part: 'wheel' | 'crank') => live.find((s) => s.sensor.kind === kind && s[part]);
		const rpm = (pick('csc', 'crank') ?? pick('power', 'crank'))?.crank?.perMinute(now);
		if (rpm !== undefined) m.cadence = Math.round(rpm);

		// Which speed (design § 4): a wheel sensor, else a power meter's wheel, else GPS on a route ride.
		const pickWheel = (kind: 'csc' | 'power') => inCharge.find((s) => s.sensor.kind === kind && s.wheel);
		const wheel = pickWheel('csc') ?? pickWheel('power');
		const gpsFresh = this.fix !== undefined && now - this.fix.at <= STALE_MS;
		if (wheel && this.circ !== undefined) {
			const wrpm = wheel.wheel!.perMinute(now);
			if (wrpm !== undefined) m.speed = (wrpm / 60) * this.circ;
			const revs = wheel.wheel!.takeRevs();
			m.inc = wheel.coveredAt !== undefined ? 0 : revs * this.circ;
			wheel.coveredAt = undefined;
		} else if (this.route && gpsFresh) {
			if (this.fix!.speed !== undefined) m.speed = this.fix!.speed;
			m.inc = this.gpsCovered ? 0 : this.gpsTotal - this.gpsTaken;
			this.gpsCovered = false;
		}
		// The sources not chosen add nothing now; a silent one another source stood in for adds nothing on its return.
		for (const s of this.sources.values()) {
			s.wheel?.takeRevs();
			if (m.inc !== undefined && s !== wheel && !(isLive(s) && backSince(s))) s.coveredAt = now;
		}
		// GPS that never had a fix has nothing to carry across: only a GPS that went quiet is covered.
		if (m.inc !== undefined && !gpsFresh && this.fix !== undefined) this.gpsCovered = true;
		this.gpsTaken = this.gpsTotal;

		if (this.route && gpsFresh) {
			const f = this.fix!.fix;
			m.lat = f.lat;
			m.lon = f.lon;
			if (Number.isFinite(f.accuracy)) m.accuracy = f.accuracy;
			if (f.alt != null && Number.isFinite(f.alt)) m.alt = f.alt;
		}
		return m;
	}
}
