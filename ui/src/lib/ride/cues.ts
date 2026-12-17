// The spoken cues (design § 5): which rule fires when, what it says, and the queue that speaks them. Pure: speech, the
// tone and the clock are handed in, so the rules are tested with fakes. Wording states facts only, in the rider's units.
import type { CueRules } from '../gen/trackstand/v1/profile_pb';
import { ReadoutMetric } from '../gen/trackstand/v1/profile_pb';
import type { LiveFigures } from './recorder';
import type { Units } from './units';

/** A cue older than this when its turn comes is dropped; so is one that matured while the page was not running. */
export const STALE_MS = 10_000;
/** A heart-rate zone is spoken once held this long. */
export const ZONE_HOLD_MS = 10_000;

const M_PER_MILE = 1609.344;

/** What the engine needs of the rider beyond the rules: the units cues are spoken in and the heart-rate zone floors. */
export type CueContext = { units: Units; zoneFloors: number[] };

export type CueEngine = {
	/** Called every tick with the live figures: speaks what the rules call for. */
	evaluate(figures: LiveFigures, rules: CueRules, context?: CueContext): void;
	/** A sensor (named by kind: "Heart rate") dropped or came back; spoken when the sensor rule is on (as of the last evaluate). */
	sensorLost(name: string): void;
	sensorBack(name: string): void;
	/** Speaks `text` now (queued behind a cue still speaking): the Start tap's "Ride started". */
	announce(text: string): void;
	/** While on, nothing is spoken and what is queued is dropped; the rules keep evaluating. */
	mute(on: boolean): void;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const number = (v: number) => v.toFixed(1).replace(/\.0$/, '');

function spokenDuration(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h === 0) return plural(m, 'minute', 'minutes');
	return m === 0 ? plural(h, 'hour', 'hours') : `${plural(h, 'hour', 'hours')} ${plural(m, 'minute', 'minutes')}`;
}

const spokenDistance = (n: number, units: Units) =>
	units === 'imperial' ? plural(n, 'mile', 'miles') : plural(n, 'kilometre', 'kilometres');

function spokenSpeed(metresPerSecond: number, units: Units): string {
	return units === 'imperial'
		? `${number((metresPerSecond * 3600) / M_PER_MILE)} miles per hour`
		: `${number(metresPerSecond * 3.6)} kilometres per hour`;
}

/** The zone a heart rate is in: 1 to 5 by the highest floor at or below it, 0 below the first. */
function zoneOf(floors: number[], hr: number): number {
	return floors.filter((f) => f <= hr).length;
}

/** A rule that fires each time a rising value crosses a multiple of `every`; the first look only sets the baseline. */
class Crossing {
	private every = 0;
	private index = 0;

	/** The multiple just crossed, or undefined. */
	step(every: number, value: number): number | undefined {
		const index = Math.floor(value / every);
		if (this.every !== every) {
			this.every = every;
			this.index = index;
			return undefined;
		}
		const crossed = index > this.index ? index : undefined;
		this.index = index;
		return crossed;
	}

	reset(): void {
		this.every = 0;
	}
}

type Queued = { text: string; at: number };

export function createCueEngine(o: {
	speak: (text: string) => Promise<void>;
	tone: () => void;
	now: () => number;
}): CueEngine {
	const queue: Queued[] = [];
	let speaking = false;
	let muted = false;
	let rules: CueRules | undefined;
	let lastEvaluate: number | undefined;

	const distance = new Crossing();
	const time = new Crossing();
	const readout = new Crossing();
	let announcedZone: number | undefined;
	let candidate: { zone: number; since: number } | undefined;

	function run(text: string): void {
		let settled = false;
		const done = (failed: boolean) => {
			if (settled) return;
			settled = true;
			if (failed && !muted) {
				try {
					o.tone();
				} catch {
					// No audio either: the cue is lost, the next is not.
				}
			}
			speaking = false;
			pump();
		};
		speaking = true;
		try {
			o.speak(text).then(
				() => done(false),
				() => done(true)
			);
		} catch {
			done(true);
		}
	}

	function pump(): void {
		if (speaking) return;
		for (let next = queue.shift(); next; next = queue.shift()) {
			if (o.now() - next.at > STALE_MS) continue;
			run(next.text);
			return;
		}
	}

	/** `at` is when the cue matured, as far as the engine knows. */
	function say(text: string, at: number): void {
		if (muted) return;
		queue.push({ text, at });
		pump();
	}

	function distanceCue(f: LiveFigures, every: number, units: Units, milestone: number): string {
		const parts = [`${spokenDistance(milestone * every, units)}.`, `${spokenDuration(Math.floor(f.elapsedMs / 60_000))}.`];
		if (f.summary.avgSpeed > 0) parts.push(`Average ${spokenSpeed(f.summary.avgSpeed, units)}.`);
		return parts.join(' ');
	}

	function readoutCue(f: LiveFigures, r: CueRules, units: Units): string | undefined {
		const s = f.sample;
		const parts: string[] = [];
		for (const metric of r.readoutMetrics) {
			if (metric === ReadoutMetric.SPEED && s?.speed != null) parts.push(`Speed ${spokenSpeed(s.speed, units)}.`);
			else if (metric === ReadoutMetric.HEART_RATE && s?.hr != null) parts.push(`Heart rate ${s.hr}.`);
			else if (metric === ReadoutMetric.CADENCE && s?.cadence != null) parts.push(`Cadence ${s.cadence}.`);
			else if (metric === ReadoutMetric.POWER && s?.power != null) parts.push(`Power ${s.power} watts.`);
		}
		return parts.length === 0 ? undefined : parts.join(' ');
	}

	return {
		evaluate(f, r, context = { units: 'metric', zoneFloors: [] }) {
			const t = o.now();
			// A long silence between ticks: the page was not running. What matured meanwhile is consumed, not spoken, and a
			// zone seen before it proves nothing about the time after.
			const gap = lastEvaluate !== undefined && t - lastEvaluate > STALE_MS;
			const at = gap ? lastEvaluate! : t;
			lastEvaluate = t;
			rules = r;
			const { units } = context;
			const unitM = units === 'imperial' ? M_PER_MILE : 1000;

			if (r.distanceOn && f.summary.hasDistance) {
				const crossed = distance.step(r.distanceEvery, f.summary.distanceM / unitM);
				if (crossed !== undefined) say(distanceCue(f, r.distanceEvery, units, crossed), at);
			} else distance.reset();

			if (r.timeOn) {
				const crossed = time.step(r.timeEveryMin, f.elapsedMs / 60_000);
				if (crossed !== undefined) {
					const said = [`${spokenDuration(crossed * r.timeEveryMin)}.`];
					if (f.summary.hasDistance) said.push(`${spokenDistance(Math.floor(f.summary.distanceM / unitM), units)}.`);
					say(said.join(' '), at);
				}
			} else time.reset();

			if (r.readoutOn) {
				const crossed = readout.step(r.readoutEveryMin, f.elapsedMs / 60_000);
				const text = crossed === undefined ? undefined : readoutCue(f, r, units);
				if (text) say(text, at);
			} else readout.reset();

			const hr = f.sample?.hr;
			if (r.zoneOn && hr != null && context.zoneFloors.length > 0) {
				const zone = zoneOf(context.zoneFloors, hr);
				if (announcedZone === undefined) announcedZone = zone;
				if (zone === announcedZone) candidate = undefined;
				else {
					if (gap || candidate?.zone !== zone) candidate = { zone, since: t };
					if (t - candidate.since >= ZONE_HOLD_MS) {
						announcedZone = zone;
						candidate = undefined;
						say(zone === 0 ? 'Below zone 1' : `Zone ${zone}`, t);
					}
				}
			} else {
				candidate = undefined;
				if (!r.zoneOn) announcedZone = undefined;
			}
		},

		sensorLost(name) {
			if (rules?.sensorOn) say(`${name} sensor lost`, o.now());
		},

		sensorBack(name) {
			if (rules?.sensorOn) say(`${name} sensor back`, o.now());
		},

		announce(text) {
			say(text, o.now());
		},

		mute(on) {
			muted = on;
			if (on) queue.length = 0;
		}
	};
}
