import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext } from '@playwright/test';
import { origin } from './env';
import { upload, WHEEL_MM } from './ride';

const id = () => randomBytes(16).toString('base64url');

/**
 * A route ride recording on the server with one chunk of 60 fixes heading north, ~33 m apart, and a live link. Shorter
 * with seconds; with fix 'chunk' the phone sent no position of its own, with 'none' it never had one.
 */
export async function sharedRouteRide(
	request: APIRequestContext,
	withLocation: boolean,
	{ seconds = 60, fix = 'all' }: { seconds?: number; fix?: 'all' | 'chunk' | 'none' } = {}
) {
	const ride = {
		id: id(),
		kind: 'RIDE_KIND_ROUTE',
		started_at: new Date(Date.now() - 120_000).toISOString(),
		name: '',
		settings: { wheel_mm: WHEEL_MM, zone_floors: [95, 114, 133, 152, 171] }
	};
	const samples = [...Array(seconds).keys()].map((i) => ({
		t_ms: i * 1000,
		...(fix !== 'none' && { lat: 51.5 + i * 0.0003, lon: -0.12, accuracy: 5 }),
		speed: 8,
		distance: i * 33
	}));
	const position = fix === 'all' ? { lat: 51.52, lon: -0.12, accuracy: 5 } : {};
	await upload(request, [
		{ method: 'CreateRide', body: ride },
		{ method: 'AppendRideChunk', body: { ride_id: ride.id, seq: 0, samples } }
	]);
	const mint = await request.post('/api/shares', { headers: { origin }, data: { ride, with_location: withLocation } });
	expect(mint.status()).toBe(200);
	const { token } = (await mint.json()) as { token: string };
	const live = await request.post('/api/live', {
		headers: { origin },
		data: { ride_id: ride.id, snapshot: { ride_time_s: 61, distance_m: 1950, speed: 8, hr: 150, t_ms: 61000, ...position } }
	});
	expect(live.status()).toBe(204);
	return { token, rideId: ride.id, publishedAt: Date.now() };
}

