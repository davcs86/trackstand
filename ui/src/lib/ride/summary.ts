// The phone's copy of api/internal/summary/summary.go. Every decision below mirrors that file's package comment;
// testdata/rides/*.json pins both. Float32 proto fields (speed, alt) are rounded with Math.fround before any
// comparison or sum, as Go sees them.
import { create } from '@bufbuild/protobuf';
import { RideSummarySchema, type RideSettings, type RideSummary, type Sample } from '../gen/trackstand/v1/rides_pb';

const MOVING_SPEED = 1 / 3.6; // m/s, 1 km/h
const ASCENT_HYST = 3; // metres
const MEDIAN_RADIUS = 2; // 5-sample median
const ZONES = 5;

class Mean {
	private sum = 0;
	private n = 0;
	add(v: number) {
		this.sum += v;
		this.n++;
	}
	value(): number {
		return this.n === 0 ? 0 : this.sum / this.n;
	}
	rounded(): number {
		return Math.floor(this.value() + 0.5);
	}
}

/** The highest floor at or below hr; -1 below the first floor. */
function zone(floors: number[], hr: number): number {
	let z = -1;
	floors.forEach((f, i) => {
		if (i < ZONES && f <= hr) z = i;
	});
	return z;
}

/** Total rise of the 5-sample-median altitude, counted once a rise clears the hysteresis from the reference. */
function ascent(alts: number[]): number {
	if (alts.length === 0) return 0;
	const smooth = alts.map((_, i) => {
		const w = alts.slice(Math.max(0, i - MEDIAN_RADIUS), Math.min(alts.length, i + MEDIAN_RADIUS + 1)).sort((a, b) => a - b);
		return w[Math.floor(w.length / 2)]; // the upper middle for an even window
	});
	let ref = smooth[0];
	let total = 0;
	for (const v of smooth.slice(1)) {
		if (v - ref >= ASCENT_HYST) {
			total += v - ref;
			ref = v;
		} else if (ref - v >= ASCENT_HYST) {
			ref = v;
		}
	}
	return total;
}

export function computeSummary(samples: Sample[], settings: RideSettings): RideSummary {
	const out = create(RideSummarySchema, { zoneS: new Array<number>(ZONES).fill(0) });
	if (samples.length === 0) return out;
	const floors = settings.zoneFloors;

	// Per ride, not per sample: cadence and power stand in for speed only when no sample has speed.
	const speedSource = samples.some((s) => s.speed != null);
	const moving = (s: Sample): boolean => {
		if (s.speed != null) return Math.fround(s.speed) >= MOVING_SPEED;
		return !speedSource && ((s.cadence ?? 0) > 0 || (s.power ?? 0) > 0);
	};

	const speed = new Mean();
	const hr = new Mean();
	const cad = new Mean();
	const pow = new Mean();
	const alts: number[] = [];
	let powerSum = 0;
	let maxSpeed = 0;
	for (const s of samples) {
		if (s.distance != null) {
			out.hasDistance = true;
			out.distanceM = s.distance;
		}
		if (s.alt != null) alts.push(Math.fround(s.alt));
		if (s.speed != null) maxSpeed = Math.max(maxSpeed, Math.fround(s.speed));
		if (s.hr != null) {
			out.hasHr = true;
			out.maxHr = Math.max(out.maxHr, s.hr);
			const z = zone(floors, s.hr);
			if (z >= 0) out.zoneS[z]++;
		}
		if (s.cadence != null) {
			out.hasCadence = true;
			out.maxCadence = Math.max(out.maxCadence, s.cadence);
		}
		if (s.power != null) {
			out.hasPower = true;
			out.maxPower = Math.max(out.maxPower, s.power);
			powerSum += s.power;
		}
		if (!moving(s)) continue;
		out.movingS++;
		if (s.speed != null) speed.add(Math.fround(s.speed));
		if (s.hr != null) hr.add(s.hr);
		if (s.cadence != null) cad.add(s.cadence);
		if (s.power != null) pow.add(s.power);
	}

	const elapsedMs = samples[samples.length - 1].tMs - samples[0].tMs + 1000;
	out.elapsedS = Math.floor((elapsedMs + 500) / 1000);
	out.maxSpeed = maxSpeed;
	out.avgSpeed = Math.fround(speed.value());
	out.avgHr = hr.rounded();
	out.avgCadence = cad.rounded();
	out.avgPower = pow.rounded();
	out.energyKj = Math.fround(powerSum / 1000);
	out.hasAscent = alts.length > 0;
	out.ascentM = Math.fround(ascent(alts));
	return out;
}
