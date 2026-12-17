// Revolutions and event times from a speed, cadence or power sensor to a rate and a count. Pure.

const COAST_MS = 3000;
// Event time wraps every 64 s (16 bits); beyond this wall-clock gap it cannot say how long it was.
const EVENT_TIME_TRUSTED_S = 30;
const EVENT_TIME_SLACK_S = 5;

export type RevCounterOptions = {
	revBits: 16 | 32;
	timeHz: 1024 | 2048;
	/** Fastest believable rate; a delta implying more is a reset (wheel: 100 km/h / circumference; crank: 3). */
	maxRevsPerSecond?: number;
};

export class RevCounter {
	private readonly revRange: number;
	private readonly o: RevCounterOptions;
	private lastRevs = 0;
	private lastTime = 0;
	private lastPushMs = 0;
	private lastEventMs = 0;
	private started = false;
	private rate: number | undefined;
	private pending = 0;

	constructor(o: RevCounterOptions) {
		this.o = o;
		this.revRange = 2 ** o.revBits;
	}

	push(revs: number, time: number, nowMs: number): void {
		if (!this.started) {
			this.rebase(revs, time, nowMs);
			this.started = true;
			return;
		}
		const wallS = (nowMs - this.lastPushMs) / 1000;
		this.lastPushMs = nowMs;
		if (time === this.lastTime) return; // no new revolution event: the rate holds until it goes stale

		const dRevs = (revs - this.lastRevs + this.revRange) % this.revRange;
		const eventS = ((time - this.lastTime + 65536) % 65536) / this.o.timeHz;
		if (dRevs > this.revRange / 2) return this.rebase(revs, time, nowMs); // backwards: not a roll-over
		if (wallS <= EVENT_TIME_TRUSTED_S && eventS > wallS + EVENT_TIME_SLACK_S) return this.rebase(revs, time, nowMs);

		const elapsedS = wallS <= EVENT_TIME_TRUSTED_S ? eventS : wallS;
		const max = this.o.maxRevsPerSecond;
		if (max !== undefined && dRevs > max * elapsedS) return this.rebase(revs, time, nowMs);

		this.pending += dRevs;
		this.rate = (dRevs / elapsedS) * 60;
		this.lastRevs = revs;
		this.lastTime = time;
		this.lastEventMs = nowMs;
	}

	/** Revolutions per minute; undefined before two events, 0 once 3 s pass without a new one. */
	perMinute(nowMs: number): number | undefined {
		if (this.rate === undefined) return undefined;
		return nowMs - this.lastEventMs >= COAST_MS ? 0 : this.rate;
	}

	/** Revolutions since the last take; a reset adds none. */
	takeRevs(): number {
		const n = this.pending;
		this.pending = 0;
		return n;
	}

	private rebase(revs: number, time: number, nowMs: number): void {
		this.lastRevs = revs;
		this.lastTime = time;
		this.lastPushMs = nowMs;
		this.lastEventMs = nowMs;
		this.rate = undefined;
	}
}
