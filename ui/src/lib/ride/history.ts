// Words for the history pages. Periods are UTC, as the totals are.
import { RideKind, type RideSummary } from '../gen/trackstand/v1/rides_pb.js';
import { formatAscent, formatDistance, formatDuration, formatSpeed, type Units } from './units.js';

export const kindWord = (kind: RideKind) => (kind === RideKind.ROUTE ? 'Route ride' : 'Static ride');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The totals' periods the instant falls in: its ISO week "2026-W52" and its month "2026-12", in UTC. */
export function periodsOf(ms: number): { week: string; month: string } {
	const d = new Date(ms);
	const month = d.toISOString().slice(0, 7);
	// An ISO week belongs to the year of its Thursday.
	const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - (d.getUTCDay() || 7)));
	const year = thursday.getUTCFullYear();
	const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000)) + 1;
	return { week: `${year}-W${String(week).padStart(2, '0')}`, month };
}

/** "2026-W52" as "Week 52" and "2026-12" as "December", with the year when it is not that of `now` ("Week 1, 2025"). */
export function periodLabel(period: string, now: { week: string; month: string }): string {
	const year = (other: string) => (other.slice(0, 4) === period.slice(0, 4) ? '' : period.slice(0, 4));
	const week = /^\d{4}-W(\d{2})$/.exec(period);
	if (week) return [`Week ${Number(week[1])}`, year(now.week)].filter(Boolean).join(', ');
	const month = /^\d{4}-(\d{2})$/.exec(period);
	return month ? [MONTHS[Number(month[1]) - 1], year(now.month)].filter(Boolean).join(' ') : period;
}

/** more: the figure's own maximum, on a second line. */
export type Figure = { label: string; value: string; more?: string };

/** A finished ride's figures, in reading order; what the ride had no source for is left out. */
export function summaryFigures(s: Omit<RideSummary, '$typeName' | '$unknown' | 'zoneS'>, units: Units): Figure[] {
	const all: (Figure | false)[] = [
		s.hasDistance && { label: 'Distance', value: formatDistance(s.distanceM, units) },
		{ label: 'Time', value: formatDuration(s.elapsedS) },
		{ label: 'Moving time', value: formatDuration(s.movingS) },
		s.hasDistance && { label: 'Average, moving', value: formatSpeed(s.avgSpeed, units) },
		s.hasDistance && { label: 'Top speed', value: formatSpeed(s.maxSpeed, units) },
		s.hasHr && { label: 'Heart rate', value: `${s.avgHr} bpm`, more: `${s.maxHr} max` },
		s.hasCadence && { label: 'Cadence', value: `${s.avgCadence} rpm`, more: `${s.maxCadence} max` },
		s.hasPower && { label: 'Power', value: `${s.avgPower} W`, more: `${s.maxPower} max` },
		s.hasPower && { label: 'Energy', value: `${Math.round(s.energyKj)} kJ` },
		s.hasAscent && { label: 'Approx. ascent', value: formatAscent(s.ascentM, units) }
	];
	return all.filter((f) => f !== false);
}

/** One heart-rate zone of a ride: "95 to 113 bpm", the last one "171 bpm or more", and the seconds in it. */
export type ZoneTime = { zone: number; bpm: string; seconds: number };

/** The time in each zone, by the floors that the ride was recorded under. */
export const zoneTimes = (floors: readonly number[], zoneS: readonly number[]): ZoneTime[] =>
	floors.map((floor, i) => ({
		zone: i + 1,
		bpm: i + 1 < floors.length ? `${floor} to ${floors[i + 1] - 1} bpm` : `${floor} bpm or more`,
		seconds: zoneS[i] ?? 0
	}));
