// Words for the history pages. Dates and periods are UTC: the totals are, and a server-drawn page has no time zone.
import { RideKind, type RideSummary } from '../gen/trackstand/v1/rides_pb.js';
import { formatAscent, formatDistance, formatDuration, formatSpeed, type Units } from './units.js';

export const kindWord = (kind: RideKind) => (kind === RideKind.ROUTE ? 'Route ride' : 'Static ride');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

/** "14 Dec 2026, 10:00 UTC". */
export function whenUtc(iso: string): string {
	const d = new Date(iso);
	const two = (n: number) => String(n).padStart(2, '0');
	return `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

/** "2026-W51" as "Week 51, 2026" and "2026-12" as "December 2026". */
export function periodLabel(period: string): string {
	const week = /^(\d{4})-W(\d{2})$/.exec(period);
	if (week) return `Week ${Number(week[2])}, ${week[1]}`;
	const month = /^(\d{4})-(\d{2})$/.exec(period);
	return month ? `${MONTHS[Number(month[2]) - 1]} ${month[1]}` : period;
}

export const rideCount = (n: number) => `${n} ${n === 1 ? 'ride' : 'rides'}`;

/** more: the figure's own maximum, on a second line. */
export type Figure = { label: string; value: string; more?: string };

/** A finished ride's figures, in reading order; what the ride had no source for is left out. */
export function summaryFigures(s: Omit<RideSummary, '$typeName' | '$unknown' | 'zoneS'>, units: Units): Figure[] {
	const all: (Figure | false)[] = [
		s.hasDistance && { label: 'Distance', value: formatDistance(s.distanceM, units) },
		{ label: 'Time', value: formatDuration(s.elapsedS) },
		{ label: 'Moving time', value: formatDuration(s.movingS) },
		s.hasDistance && { label: 'Average speed', value: formatSpeed(s.avgSpeed, units) },
		s.hasDistance && { label: 'Top speed', value: formatSpeed(s.maxSpeed, units) },
		s.hasHr && { label: 'Heart rate', value: `${s.avgHr} bpm`, more: `${s.maxHr} max` },
		s.hasCadence && { label: 'Cadence', value: `${s.avgCadence} rpm`, more: `${s.maxCadence} max` },
		s.hasPower && { label: 'Power', value: `${s.avgPower} W`, more: `${s.maxPower} max` },
		s.hasPower && { label: 'Energy', value: `${Math.round(s.energyKj)} kJ` },
		s.hasAscent && { label: 'Ascent', value: formatAscent(s.ascentM, units) }
	];
	return all.filter((f) => f !== false);
}
