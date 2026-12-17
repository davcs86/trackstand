import { expect, test } from '@playwright/test';
import { parseCsc, parseHeartRate, parsePower } from '../src/lib/ride/sensors/parse';
import { RevCounter } from '../src/lib/ride/sensors/rates';

// Sensor packets and revolution maths without a browser. Vectors are written by hand from the GATT layouts (little-endian).

// Task 0's recorded packets go here: { name, char: 'hr' | 'csc' | 'power', hex, expect }.
const recordedVectors: { name: string; char: 'hr' | 'csc' | 'power'; hex: string; expect: unknown }[] = [];

function dv(...bytes: number[]): DataView {
	return new DataView(new Uint8Array(bytes).buffer);
}
const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

test('recorded vectors parse to what the probe saw', () => {
	for (const r of recordedVectors) {
		const v = dv(...(r.hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
		const got = r.char === 'hr' ? parseHeartRate(v) : r.char === 'csc' ? parseCsc(v) : parsePower(v);
		expect(got, r.name).toEqual(r.expect);
	}
});

test('heart rate: 8-bit and 16-bit values, other flags ignored', () => {
	expect(parseHeartRate(dv(0x00, 72))).toBe(72);
	expect(parseHeartRate(dv(0x01, ...u16(300)))).toBe(300);
	expect(parseHeartRate(dv(0x16, 150, 0x34, 0x12))).toBe(150); // contact + energy bits, 8-bit value
	expect(() => parseHeartRate(dv(0x00))).toThrow(RangeError);
	expect(() => parseHeartRate(dv(0x01, 70))).toThrow(RangeError);
	expect(() => parseHeartRate(dv())).toThrow(RangeError);
});

test('csc: wheel and crank, wheel only, crank only', () => {
	expect(parseCsc(dv(0x03, ...u32(70000), ...u16(2048), ...u16(500), ...u16(1024)))).toEqual({
		wheel: { revs: 70000, time: 2048 },
		crank: { revs: 500, time: 1024 }
	});
	expect(parseCsc(dv(0x01, ...u32(4_000_000_000), ...u16(65535)))).toEqual({ wheel: { revs: 4_000_000_000, time: 65535 } });
	const crankOnly = parseCsc(dv(0x02, ...u16(7), ...u16(900)));
	expect(crankOnly).toEqual({ crank: { revs: 7, time: 900 } });
	expect(crankOnly.wheel).toBeUndefined();
	expect(parseCsc(dv(0x00))).toEqual({});
});

test('csc: a buffer shorter than its flags demand throws', () => {
	expect(() => parseCsc(dv())).toThrow(RangeError);
	expect(() => parseCsc(dv(0x01, ...u32(1), 0))).toThrow(RangeError);
	expect(() => parseCsc(dv(0x02, ...u16(1)))).toThrow(RangeError);
	expect(() => parseCsc(dv(0x03, ...u32(1), ...u16(1), ...u16(1)))).toThrow(RangeError);
});

test('power: watts alone, signed watts, each optional-field combination', () => {
	expect(parsePower(dv(0, 0, ...u16(250)))).toEqual({ watts: 250 });
	expect(parsePower(dv(0, 0, 0xfb, 0xff)).watts).toBe(-5);
	// bit0 pedal balance (1 byte) skipped
	expect(parsePower(dv(0x01, 0, ...u16(180), 55)).watts).toBe(180);
	// bits 1 and 3 carry no data
	expect(parsePower(dv(0x0a, 0, ...u16(180)))).toEqual({ watts: 180 });
	// bit2 accumulated torque (2 bytes) skipped, then crank
	expect(parsePower(dv(0x24, 0, ...u16(200), ...u16(999), ...u16(10), ...u16(2048)))).toEqual({
		watts: 200,
		crank: { revs: 10, time: 2048 }
	});
	// wheel only
	expect(parsePower(dv(0x10, 0, ...u16(120), ...u32(100000), ...u16(4096)))).toEqual({
		watts: 120,
		wheel: { revs: 100000, time: 4096 }
	});
	// everything: balance, torque, wheel, crank
	expect(
		parsePower(dv(0x35, 0, ...u16(300), 50, ...u16(77), ...u32(5), ...u16(6), ...u16(7), ...u16(8), 0xaa, 0xbb))
	).toEqual({ watts: 300, wheel: { revs: 5, time: 6 }, crank: { revs: 7, time: 8 } });
	// crank only, with balance
	expect(parsePower(dv(0x21, 0, ...u16(90), 50, ...u16(65535), ...u16(1)))).toEqual({
		watts: 90,
		crank: { revs: 65535, time: 1 }
	});
});

test('power: a buffer shorter than its flags demand throws', () => {
	expect(() => parsePower(dv(0, 0, 1))).toThrow(RangeError);
	expect(() => parsePower(dv(0x01, 0, ...u16(1)))).toThrow(RangeError);
	expect(() => parsePower(dv(0x10, 0, ...u16(1), ...u32(1)))).toThrow(RangeError);
	expect(() => parsePower(dv(0x20, 0, ...u16(1), ...u16(1)))).toThrow(RangeError);
});

const crank = () => new RevCounter({ revBits: 16, timeHz: 1024, maxRevsPerSecond: 4 });

test('steady cadence of 90 rpm; nothing before two events', () => {
	const c = crank();
	expect(c.perMinute(0)).toBeUndefined();
	c.push(100, 0, 0);
	expect(c.perMinute(10)).toBeUndefined();
	// 90 rpm: one rev per 2/3 s = 682.67 ticks; two revs per 1365.33 ticks
	c.push(102, 1365, 1333);
	expect(c.perMinute(1400)).toBeCloseTo(90, 0);
	expect(c.takeRevs()).toBe(2);
	expect(c.takeRevs()).toBe(0);
	c.push(104, 2731, 2667);
	expect(c.perMinute(2700)).toBeCloseTo(90, 0);
});

test('a 16-bit crank counter rolls over', () => {
	const c = crank();
	c.push(65535, 1000, 0);
	c.push(1, 1000 + 1024, 1000);
	expect(c.takeRevs()).toBe(2);
	expect(c.perMinute(1000)).toBeCloseTo(120, 5);
});

test('a 32-bit wheel counter rolls over', () => {
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: 10 });
	w.push(4294967295, 0, 0);
	w.push(3, 2048, 1000);
	expect(w.takeRevs()).toBe(4);
	expect(w.perMinute(1000)).toBeCloseTo(240, 5);
});

test('the 16-bit event time rolls over', () => {
	const c = crank();
	c.push(10, 65000, 0);
	c.push(11, 488, 1000); // 1024 ticks later
	expect(c.takeRevs()).toBe(1);
	expect(c.perMinute(1000)).toBeCloseTo(60, 5);
});

test('wheel event time runs at 2048 Hz', () => {
	const w = new RevCounter({ revBits: 32, timeHz: 2048 });
	w.push(0, 0, 0);
	w.push(2, 2048, 1000);
	expect(w.perMinute(1000)).toBeCloseTo(120, 5);
});

test('coasting: a repeated event keeps the rate for 3 s, then reads 0', () => {
	const c = crank();
	c.push(0, 0, 0);
	c.push(1, 1024, 1000);
	expect(c.perMinute(1000)).toBeCloseTo(60, 5);
	c.push(1, 1024, 2000); // sensor repeats its last event
	expect(c.perMinute(2000)).toBeCloseTo(60, 5);
	c.push(1, 1024, 3999);
	expect(c.perMinute(3999)).toBeCloseTo(60, 5);
	expect(c.perMinute(4000)).toBe(0);
	c.push(1, 1024, 5000);
	expect(c.perMinute(5000)).toBe(0);
	expect(c.takeRevs()).toBe(1);
	// pedalling again
	c.push(2, 1024 + 2048, 6000);
	expect(c.perMinute(6000)).toBeCloseTo(30, 5);
});

test('a reset counter adds no distance', () => {
	// wheel, 2105 mm; 100 km/h = 13.19 rev/s
	const maxRps = 100 / 3.6 / 2.105;
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: maxRps });
	w.push(1000, 0, 0);
	w.push(1005, 2048, 1000);
	expect(w.takeRevs()).toBe(5);
	// the sensor power-cycled: counter restarts low, backwards beyond any roll-over explanation
	w.push(3, 4096, 2000);
	expect(w.takeRevs()).toBe(0);
	expect(w.perMinute(2000)).toBeUndefined();
	// counting resumes from the new baseline
	w.push(8, 6144, 3000);
	expect(w.takeRevs()).toBe(5);
	expect(w.perMinute(3000)).toBeCloseTo(300, 5);
});

test('a jump beyond the speed bound is a reset (event time explains it)', () => {
	const maxRps = 100 / 3.6 / 2.105;
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: maxRps });
	w.push(1000, 0, 0);
	w.push(1100, 2048, 1000); // 100 revs in 1 s = 211 m/s
	expect(w.takeRevs()).toBe(0);
	expect(w.perMinute(1000)).toBeUndefined();
	w.push(1110, 4096, 2000);
	expect(w.takeRevs()).toBe(10);
});

test('reconnect across a gap: wall-clock time bounds the delta', () => {
	const maxRps = 100 / 3.6 / 2.105;
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: maxRps });
	w.push(1000, 0, 0);
	w.push(1010, 2048, 1000);
	w.takeRevs();
	// a 60 s drop: the sensor kept counting; 60 s of event time wraps past 16 bits only after 32 s, so event time
	// alone cannot explain the delta. 600 revs in 60 s = 10 rev/s (about 76 km/h): within the bound.
	w.push(1610, (2048 + 60 * 2048) % 65536, 61000);
	expect(w.takeRevs()).toBe(600);
	// another 60 s drop with a delta that implies over 100 km/h on the wall clock: re-baseline, no distance
	w.push(1610 + 1000, (2048 + 120 * 2048) % 65536, 121000);
	expect(w.takeRevs()).toBe(0);
	expect(w.perMinute(121000)).toBeUndefined();
});

test('a crank counter that goes faster than 240 rpm is a reset', () => {
	const c = crank();
	c.push(0, 0, 0);
	c.push(10, 1024, 1000); // 10 rev/s
	expect(c.takeRevs()).toBe(0);
	expect(c.perMinute(1000)).toBeUndefined();
});

test('with no bound given, only the roll-over explanation applies', () => {
	const c = new RevCounter({ revBits: 16, timeHz: 1024 });
	c.push(0, 0, 0);
	c.push(500, 1024, 1000);
	expect(c.takeRevs()).toBe(500);
	c.push(100, 2048, 2000); // backwards by 400: not a roll-over
	expect(c.takeRevs()).toBe(0);
});

test('a stop with repeated packets, then one revolution, counts it and gives a rate', () => {
	for (const stopS of [10, 40, 70]) {
		const c = crank();
		c.push(0, 0, 0);
		c.push(1, 1024, 1000);
		c.takeRevs();
		for (let s = 2; s <= stopS; s++) c.push(1, 1024, s * 1000); // the sensor repeats its last event
		expect(c.perMinute(stopS * 1000), `${stopS} s`).toBe(0);
		const now = (stopS + 1) * 1000;
		c.push(2, (1024 + (stopS + 1) * 1024) % 65536, now);
		expect(c.takeRevs(), `${stopS} s`).toBe(1);
		expect(c.perMinute(now), `${stopS} s`).toBeGreaterThan(0);
	}
});

test('a power-meter wheel (2048 Hz) stopped for 40 s, then one revolution', () => {
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: 13 });
	w.push(500, 0, 0);
	w.push(501, 2048, 1000);
	w.takeRevs();
	for (let s = 2; s <= 40; s++) w.push(501, 2048, s * 1000);
	w.push(502, (2048 + 41 * 2048) % 65536, 41000);
	expect(w.takeRevs()).toBe(1);
	expect(w.perMinute(41000)).toBeGreaterThan(0);
});

test('event time that outruns the wall clock is a reset', () => {
	const c = crank();
	c.push(0, 0, 0);
	c.push(1, 10 * 1024, 1000); // 10 s of event time in 1 s of wall time
	expect(c.takeRevs()).toBe(0);
	expect(c.perMinute(1000)).toBeUndefined();
});

test('event time within the trusted window with a plausible delta counts', () => {
	const c = crank();
	c.push(0, 0, 0);
	c.push(1, 1024, 1000);
	c.takeRevs();
	c.push(3, 1024 + 2 * 1024, 3100); // 2 revs in 2 s of event time, 2.1 s of wall time
	expect(c.takeRevs()).toBe(2);
	expect(c.perMinute(3100)).toBeCloseTo(60, 5);
});

test('fast but legitimate: wheel at 95 km/h, crank at 170 rpm', () => {
	const circumferenceM = 2.105;
	const w = new RevCounter({ revBits: 32, timeHz: 2048, maxRevsPerSecond: 100 / 3.6 / circumferenceM });
	w.push(0, 0, 0);
	const revsPerS = 95 / 3.6 / circumferenceM; // 12.54
	w.push(12, 2048, 1000);
	expect(w.takeRevs()).toBe(12);
	expect(w.perMinute(1000)).toBeCloseTo(12 * 60, 5);
	expect(revsPerS).toBeLessThan(100 / 3.6 / circumferenceM);
	const c = crank();
	c.push(0, 0, 0);
	c.push(17, 6 * 1024, 6000); // 17 revs in 6 s = 170 rpm
	expect(c.takeRevs()).toBe(17);
	expect(c.perMinute(6000)).toBeCloseTo(170, 5);
});
