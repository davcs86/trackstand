import { expect, test } from '@playwright/test';
import { GpsSource, type GeolocationLike } from '../src/lib/ride/gps';
import { holdWakeLock, type DocumentLike, type WakeLockLike, type WakeLockSentinelLike } from '../src/lib/ride/wake';

// GPS and wake lock against fakes, without a browser.

class FakeGeo implements GeolocationLike {
	options: PositionOptions | undefined;
	ok: ((p: GeolocationPosition) => void) | undefined;
	err: ((e: GeolocationPositionError) => void) | undefined;
	cleared: number[] = [];
	watchPosition(ok: (p: GeolocationPosition) => void, err: (e: GeolocationPositionError) => void, o?: PositionOptions): number {
		[this.ok, this.err, this.options] = [ok, err, o];
		return 7;
	}
	clearWatch(id: number): void {
		this.cleared.push(id);
	}
}

const pos = (c: Partial<GeolocationCoordinates>, timestamp = 1000): GeolocationPosition =>
	({
		coords: { latitude: 10, longitude: 20, accuracy: 5, altitude: null, speed: null, ...c },
		timestamp
	}) as GeolocationPosition;
const error = (code: number) => ({ code }) as GeolocationPositionError;

test('start asks for high accuracy and no cached position; stop clears the watch', () => {
	const geo = new FakeGeo();
	const gps = new GpsSource(geo, () => 0);
	expect(gps.state).toBe('waiting');
	gps.start();
	expect(geo.options).toEqual({ enableHighAccuracy: true, maximumAge: 0 });
	gps.stop();
	expect(geo.cleared).toEqual([7]);
	gps.stop();
	expect(geo.cleared).toEqual([7]);
});

test('a fix maps to the recorder shape; speed and altitude only when supplied', () => {
	const geo = new FakeGeo();
	const gps = new GpsSource(geo, () => 5000);
	const got: unknown[] = [];
	gps.onFix((f, at) => got.push([f, at]));
	gps.start();
	geo.ok!(pos({ altitude: 12.5, speed: 6.5 }, 4900));
	geo.ok!(pos({ speed: NaN }, 4950));
	geo.ok!(pos({}, 4990));
	expect(got).toEqual([
		[{ lat: 10, lon: 20, accuracy: 5, t: 4900, alt: 12.5, speed: 6.5 }, 5000],
		[{ lat: 10, lon: 20, accuracy: 5, t: 4950 }, 5000],
		[{ lat: 10, lon: 20, accuracy: 5, t: 4990 }, 5000]
	]);
	expect(gps.state).toBe('ok');
});

test('latest returns the newest fix no older than 3 s', () => {
	let clock = 10_000;
	const geo = new FakeGeo();
	const gps = new GpsSource(geo, () => clock);
	gps.start();
	expect(gps.latest(clock)).toBeUndefined();
	geo.ok!(pos({ latitude: 1 }));
	clock = 11_000;
	geo.ok!(pos({ latitude: 2 }));
	expect(gps.latest(14_000)?.lat).toBe(2);
	expect(gps.latest(14_001)).toBeUndefined();
});

test('errors become a state and never throw; a later fix recovers', () => {
	const geo = new FakeGeo();
	const gps = new GpsSource(geo, () => 0);
	gps.start();
	geo.err!(error(1));
	expect(gps.state).toBe('denied');
	geo.err!(error(2));
	expect(gps.state).toBe('unavailable');
	geo.err!(error(3));
	expect(gps.state).toBe('unavailable');
	geo.ok!(pos({}));
	expect(gps.state).toBe('ok');
});

test('no Geolocation API: unavailable, nothing thrown', () => {
	const gps = new GpsSource(undefined, () => 0);
	gps.start();
	expect(gps.state).toBe('unavailable');
	expect(gps.latest(0)).toBeUndefined();
	gps.stop();
});

test('a listener that throws does not stop other listeners', () => {
	const geo = new FakeGeo();
	const gps = new GpsSource(geo, () => 0);
	let seen = 0;
	gps.onFix(() => {
		throw new Error('boom');
	});
	gps.onFix(() => seen++);
	gps.start();
	geo.ok!(pos({}));
	expect(seen).toBe(1);
});

class FakeSentinel implements WakeLockSentinelLike {
	released = false;
	async release(): Promise<void> {
		this.released = true;
	}
}
class FakeWake implements WakeLockLike {
	requests = 0;
	sentinels: FakeSentinel[] = [];
	reject = false;
	async request(): Promise<WakeLockSentinelLike> {
		this.requests++;
		if (this.reject) throw new Error('NotAllowedError');
		const s = new FakeSentinel();
		this.sentinels.push(s);
		return s;
	}
}
class FakeDoc implements DocumentLike {
	visibilityState = 'visible';
	listeners = new Set<() => void>();
	addEventListener(_: 'visibilitychange', fn: () => void): void {
		this.listeners.add(fn);
	}
	removeEventListener(_: 'visibilitychange', fn: () => void): void {
		this.listeners.delete(fn);
	}
	set(state: string): void {
		this.visibilityState = state;
		for (const fn of [...this.listeners]) fn();
	}
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test('the lock is requested at once and again after hidden then visible', async () => {
	const wake = new FakeWake();
	const doc = new FakeDoc();
	const release = holdWakeLock(wake, doc);
	await settle();
	expect(wake.requests).toBe(1);
	doc.set('visible'); // still held: no second request
	await settle();
	expect(wake.requests).toBe(1);
	wake.sentinels[0].released = true; // the browser released it when the page was hidden
	doc.set('hidden');
	await settle();
	expect(wake.requests).toBe(1);
	doc.set('visible');
	await settle();
	expect(wake.requests).toBe(2);
	release();
});

test('release lets go of the lock and stops listening', async () => {
	const wake = new FakeWake();
	const doc = new FakeDoc();
	const release = holdWakeLock(wake, doc);
	await settle();
	release();
	await settle();
	expect(wake.sentinels[0].released).toBe(true);
	expect(doc.listeners.size).toBe(0);
	wake.sentinels[0].released = true;
	doc.set('visible');
	await settle();
	expect(wake.requests).toBe(1);
	release(); // twice is harmless
});

test('released while the request is in flight: the late lock is let go', async () => {
	const wake = new FakeWake();
	const release = holdWakeLock(wake, new FakeDoc());
	release();
	await settle();
	expect(wake.sentinels[0].released).toBe(true);
});

test('unsupported or refused: nothing thrown, one debug line at most', async () => {
	const doc = new FakeDoc();
	expect(() => holdWakeLock(undefined, doc)()).not.toThrow();
	expect(doc.listeners.size).toBe(0);

	const wake = new FakeWake();
	wake.reject = true;
	const lines: unknown[][] = [];
	const orig = console.debug;
	console.debug = (...a: unknown[]) => void lines.push(a);
	try {
		const release = holdWakeLock(wake, doc);
		await settle();
		doc.set('visible');
		doc.set('visible');
		await settle();
		release();
	} finally {
		console.debug = orig;
	}
	expect(wake.requests).toBeGreaterThanOrEqual(2);
	expect(lines.length).toBe(1);
});
