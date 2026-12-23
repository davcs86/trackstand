// The figures the editor's preview shows (design § 8): of no ride, and enough that every tile has something to show.
import { create } from '@bufbuild/protobuf';
import { RideSummarySchema, SampleSchema, type RideKind } from '../../gen/trackstand/v1/rides_pb';
import type { Units } from '../units';
import type { TileContext } from './tiles';

const FIXES = 60;

export function exampleContext(units: Units, rideKind: RideKind): TileContext {
	const samples = [...Array(FIXES).keys()].map((i) => {
		const angle = (i / FIXES) * 1.8 * Math.PI;
		return create(SampleSchema, {
			tMs: i * 1000,
			speed: 7.8,
			hr: 142,
			cadence: 88,
			power: 205,
			lat: 0.004 * Math.sin(angle) * (1 + 0.3 * Math.cos(3 * angle)),
			lon: 0.006 * Math.cos(angle)
		});
	});
	return {
		figures: {
			elapsedMs: 3_725_000,
			sample: samples.at(-1),
			summary: create(RideSummarySchema, {
				distanceM: 26_400,
				hasDistance: true,
				movingS: 3_480,
				avgSpeed: 7.6,
				maxSpeed: 13.9,
				ascentM: 240,
				hasAscent: true
			}),
			samples
		},
		units,
		rideKind,
		zoneFloors: [95, 114, 133, 152, 171],
		nowMs: new Date(2026, 0, 1, 10, 24).getTime(),
		sensors: [
			{ name: 'Heart rate', state: 'connected' },
			{ name: 'Speed and cadence', state: 'connected' }
		]
	};
}
