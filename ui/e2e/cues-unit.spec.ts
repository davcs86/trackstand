import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { expect, test } from '@playwright/test';
import { CueRulesSchema, ReadoutMetric, type CueRules } from '../src/lib/gen/trackstand/v1/profile_pb';
import { RideSummarySchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { createTone, SPEECH_LIMIT_MS, speaker, type SpeechSynthesisLike } from '../src/lib/ride/cue-audio';
import { parseCues } from '../src/lib/ride/cue-form';
import { createCueEngine, type CueContext } from '../src/lib/ride/cues';
import type { LiveFigures } from '../src/lib/ride/recorder';

// The cue engine (design § 5), the browser adapters it is given and the settings form's parsing, with fakes and a
// fake clock: no browser, no speech.

const FLOORS = [95, 114, 133, 152, 171];
const METRIC: CueContext = { units: 'metric', zoneFloors: FLOORS };
const IMPERIAL: CueContext = { units: 'imperial', zoneFloors: FLOORS };
const rules = (r: MessageInitShape<typeof CueRulesSchema>) => create(CueRulesSchema, { distanceEvery: 5, timeEveryMin: 10, readoutEveryMin: 5, ...r });

type Fig = { min?: number; sec?: number; distanceM?: number; avgSpeed?: number; hr?: number; speed?: number; cadence?: number; power?: number };
function figures(f: Fig): LiveFigures {
	return {
		elapsedMs: ((f.min ?? 0) * 60 + (f.sec ?? 0)) * 1000,
		sample: create(SampleSchema, { hr: f.hr, speed: f.speed, cadence: f.cadence, power: f.power }),
		summary: create(RideSummarySchema, { distanceM: f.distanceM ?? 0, hasDistance: f.distanceM !== undefined, avgSpeed: f.avgSpeed ?? 0 }),
		samples: []
	};
}

/** An engine on a clock the test moves; speak records the text and waits for the test to finish it. */
function rig() {
	let clock = 1_000_000;
	const said: string[] = [];
	const pending: { resolve: () => void; reject: () => void }[] = [];
	let tones = 0;
	let autoFinish = true;
	const engine = createCueEngine({
		now: () => clock,
		tone: () => void tones++,
		speak: (text) => {
			said.push(text);
			if (autoFinish) return Promise.resolve();
			return new Promise<void>((resolve, reject) => pending.push({ resolve, reject }));
		}
	});
	return {
		engine,
		said,
		pending,
		tones: () => tones,
		hold: () => (autoFinish = false),
		advance: (ms: number) => (clock += ms),
		/** Lets the promise callbacks run. */
		settle: () => new Promise<void>((r) => setTimeout(r, 0))
	};
}

test('distance every N: one cue on each crossing, the units are the rider\'s', async () => {
	const t = rig();
	const r = rules({ distanceOn: true, distanceEvery: 10 });
	t.engine.evaluate(figures({ distanceM: 9_900 }), r, METRIC);
	expect(t.said).toEqual([]);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 32, distanceM: 10_020, avgSpeed: 5.2 }), r, METRIC);
	expect(t.said).toEqual(['10 kilometres. 32 minutes. Average 18.7 kilometres per hour.']);
	await t.settle();
	t.advance(1000);
	t.engine.evaluate(figures({ min: 33, distanceM: 10_100, avgSpeed: 5.2 }), r, METRIC);
	expect(t.said).toHaveLength(1);
});

test('distance in miles, singular and a long ride', async () => {
	const t = rig();
	const r = rules({ distanceOn: true, distanceEvery: 1 });
	t.engine.evaluate(figures({ distanceM: 1_500 }), r, IMPERIAL);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 65, distanceM: 1_700, avgSpeed: 8.94 }), r, IMPERIAL);
	expect(t.said).toEqual(['1 mile. 1 hour 5 minutes. Average 20 miles per hour.']);
});

test('a ride resumed at 12 km does not announce the 10 km already behind it', () => {
	const t = rig();
	const r = rules({ distanceOn: true, distanceEvery: 5 });
	t.engine.evaluate(figures({ min: 40, distanceM: 12_000 }), r, METRIC);
	expect(t.said).toEqual([]);
});

test('time every N minutes says the ride time, then the distance when there is one', async () => {
	const t = rig();
	const r = rules({ timeOn: true, timeEveryMin: 30 });
	t.engine.evaluate(figures({ min: 29, sec: 59 }), r, METRIC);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 30, sec: 1 }), r, METRIC);
	expect(t.said).toEqual(['30 minutes.']);
	await t.settle();
	t.advance(1000);
	t.engine.evaluate(figures({ min: 60, distanceM: 21_000 }), r, METRIC);
	expect(t.said.at(-1)).toBe('1 hour. 21 kilometres.');
});

test('a rule that is off says nothing, and says nothing at once when it is turned on mid-ride', () => {
	const t = rig();
	t.engine.evaluate(figures({ min: 31, distanceM: 20_000 }), rules({}), METRIC);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 32, distanceM: 20_100 }), rules({ distanceOn: true, timeOn: true }), METRIC);
	expect(t.said).toEqual([]);
});

test('zone change is spoken after 10 s in the new zone; a 9 s excursion says nothing', async () => {
	const t = rig();
	const r = rules({ zoneOn: true });
	const at = (hr: number) => {
		t.engine.evaluate(figures({ hr }), r, METRIC);
		t.advance(1000);
	};
	at(120); // zone 2, the baseline
	for (let i = 0; i < 9; i++) at(140); // zone 3 for 9 s
	at(120);
	await t.settle();
	expect(t.said).toEqual([]);
	for (let i = 0; i < 11; i++) at(140);
	expect(t.said).toEqual(['Zone 3']);
	await t.settle();
	for (let i = 0; i < 12; i++) at(100); // down to zone 1
	expect(t.said).toEqual(['Zone 3', 'Zone 1']);
	await t.settle();
	for (let i = 0; i < 12; i++) at(80); // below zone 1
	expect(t.said.at(-1)).toBe('Below zone 1');
});

test('zone: no heart rate, no floors or the rule off says nothing', () => {
	const t = rig();
	for (let i = 0; i < 30; i++) {
		t.engine.evaluate(figures({}), rules({ zoneOn: true }), METRIC);
		t.engine.evaluate(figures({ hr: 140 }), rules({ zoneOn: true }), { units: 'metric', zoneFloors: [] });
		t.engine.evaluate(figures({ hr: i < 15 ? 100 : 160 }), rules({}), METRIC);
		t.advance(1000);
	}
	expect(t.said).toEqual([]);
});

test('sensor loss and return are spoken by kind of sensor, only when the rule is on', async () => {
	const t = rig();
	t.engine.sensorLost('Heart rate'); // no rules yet: nothing
	t.engine.evaluate(figures({}), rules({ sensorOn: true }), METRIC);
	t.engine.sensorLost('Heart rate');
	await t.settle();
	t.engine.sensorBack('Heart rate');
	await t.settle();
	expect(t.said).toEqual(['Heart rate sensor lost', 'Heart rate sensor back']);
	t.engine.evaluate(figures({}), rules({ sensorOn: false }), METRIC);
	t.engine.sensorLost('Power');
	expect(t.said).toHaveLength(2);
});

test('readout every N minutes says the chosen metrics that have a value, in the rider\'s units', async () => {
	const t = rig();
	const r = rules({
		readoutOn: true,
		readoutEveryMin: 5,
		readoutMetrics: [ReadoutMetric.SPEED, ReadoutMetric.HEART_RATE, ReadoutMetric.CADENCE, ReadoutMetric.POWER]
	});
	t.engine.evaluate(figures({ min: 4, hr: 140, speed: 8, cadence: 90, power: 200 }), r, METRIC);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 5, hr: 140, speed: 8, cadence: 90, power: 200 }), r, METRIC);
	expect(t.said).toEqual(['Speed 28.8 kilometres per hour. Heart rate 140. Cadence 90. Power 200 watts.']);
	await t.settle();
	// Metric order is the rule's; a metric with no value is left out; none at all says nothing.
	const only = rules({ readoutOn: true, readoutEveryMin: 5, readoutMetrics: [ReadoutMetric.POWER, ReadoutMetric.SPEED] });
	t.engine.evaluate(figures({ min: 9, speed: 8 }), only, IMPERIAL);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 10, speed: 8 }), only, IMPERIAL);
	expect(t.said.at(-1)).toBe('Speed 17.9 miles per hour.');
	await t.settle();
	t.engine.evaluate(figures({ min: 14 }), only, METRIC);
	t.engine.evaluate(figures({ min: 15 }), only, METRIC);
	expect(t.said).toHaveLength(2);
});

test('cues never overlap: the next one starts when the one speaking ends, or fails', async () => {
	const t = rig();
	t.hold();
	t.engine.evaluate(figures({}), rules({ sensorOn: true }), METRIC);
	t.engine.sensorLost('Heart rate');
	t.engine.sensorLost('Power');
	t.engine.sensorBack('Heart rate');
	expect(t.said).toEqual(['Heart rate sensor lost']);
	t.pending[0].resolve();
	await t.settle();
	expect(t.said).toEqual(['Heart rate sensor lost', 'Power sensor lost']);
	t.pending[1].reject(); // an error also lets the next one go
	await t.settle();
	expect(t.said).toEqual(['Heart rate sensor lost', 'Power sensor lost', 'Heart rate sensor back']);
	expect(t.pending).toHaveLength(3);
});

test('stale cues are dropped: one older than 10 s when its turn comes is not spoken', async () => {
	const t = rig();
	t.hold();
	t.engine.evaluate(figures({}), rules({ sensorOn: true }), METRIC);
	t.engine.sensorLost('Heart rate');
	t.engine.sensorLost('Power'); // waits behind the first
	t.engine.sensorLost('Cadence'); // so does this one
	t.advance(10_500);
	t.engine.sensorBack('Speed'); // fresh: queued at 10.5 s
	t.pending[0].resolve();
	await t.settle();
	// Both waiting cues are 10.5 s old: dropped. The fresh one is spoken.
	expect(t.said).toEqual(['Heart rate sensor lost', 'Speed sensor back']);
	// Exactly 10 s is not older than 10 s.
	t.pending[1].resolve();
	await t.settle();
	t.engine.sensorLost('Power'); // speaks at once
	t.engine.sensorLost('Cadence'); // waits
	t.advance(10_000);
	t.pending[2].resolve();
	await t.settle();
	expect(t.said.at(-1)).toBe('Cadence sensor lost');
});

test('after a hidden page the cues that matured meanwhile are dropped, once, and not repeated', async () => {
	const t = rig();
	const r = rules({ distanceOn: true, distanceEvery: 5, timeOn: true, timeEveryMin: 1 });
	t.engine.evaluate(figures({ min: 0, sec: 50, distanceM: 4_900 }), r, METRIC);
	t.advance(135_000); // the page was hidden for 135 s
	t.engine.evaluate(figures({ min: 3, sec: 5, distanceM: 5_100 }), r, METRIC);
	expect(t.said).toEqual([]);
	t.advance(1000);
	t.engine.evaluate(figures({ min: 3, sec: 6, distanceM: 5_130 }), r, METRIC);
	expect(t.said).toEqual([]); // the crossings were consumed, not queued again
	await t.settle();
	// Back to a tick a second: the next minute is spoken, the 5 km already consumed is not.
	for (let sec = 7; sec <= 59; sec++) {
		t.advance(1000);
		t.engine.evaluate(figures({ min: 3, sec, distanceM: 5_130 }), r, METRIC);
	}
	t.advance(1000);
	t.engine.evaluate(figures({ min: 4, sec: 0, distanceM: 6_000 }), r, METRIC);
	expect(t.said).toEqual(['4 minutes. 6 kilometres.']);
});

test('a zone held while the page was hidden is not credited: the 10 s start again', async () => {
	const t = rig();
	const r = rules({ zoneOn: true });
	t.engine.evaluate(figures({ hr: 120 }), r, METRIC);
	t.advance(1000);
	t.engine.evaluate(figures({ hr: 140 }), r, METRIC);
	t.advance(60_000);
	t.engine.evaluate(figures({ hr: 140 }), r, METRIC);
	expect(t.said).toEqual([]);
	t.advance(10_000);
	t.engine.evaluate(figures({ hr: 140 }), r, METRIC);
	expect(t.said).toEqual(['Zone 3']);
});

test('a speech failure plays a tone and the queue goes on', async () => {
	const t = rig();
	t.hold();
	t.engine.evaluate(figures({}), rules({ sensorOn: true }), METRIC);
	t.engine.sensorLost('Heart rate');
	t.engine.sensorLost('Power');
	t.pending[0].reject();
	await t.settle();
	expect(t.tones()).toBe(1);
	expect(t.said).toEqual(['Heart rate sensor lost', 'Power sensor lost']);
	// speak throwing at once is a failure too, and a tone that throws is not fatal.
	const calls: string[] = [];
	const engine = createCueEngine({
		now: () => 0,
		speak: () => {
			throw new Error('no speech');
		},
		tone: () => {
			calls.push('tone');
			throw new Error('no audio');
		}
	});
	engine.announce('Ride started');
	engine.announce('Again');
	expect(calls).toEqual(['tone', 'tone']);
});

test('mute silences output, drops what is queued, and keeps evaluating so unmuting dumps no backlog', async () => {
	const t = rig();
	t.hold();
	const r = rules({ distanceOn: true, distanceEvery: 5, sensorOn: true });
	t.engine.evaluate(figures({ distanceM: 4_900 }), r, METRIC);
	t.engine.sensorLost('Heart rate'); // speaking
	t.engine.sensorLost('Power'); // queued
	t.engine.mute(true);
	t.pending[0].resolve();
	await t.settle();
	expect(t.said).toEqual(['Heart rate sensor lost']); // the queued one was dropped
	t.advance(1000);
	t.engine.evaluate(figures({ min: 20, distanceM: 5_100, avgSpeed: 4 }), r, METRIC); // 5 km passes while muted
	t.engine.sensorBack('Heart rate');
	t.engine.announce('Ride started');
	expect(t.said).toHaveLength(1);
	t.engine.mute(false);
	await t.settle();
	expect(t.said).toHaveLength(1); // nothing dumped
	t.advance(1000);
	t.engine.evaluate(figures({ min: 40, distanceM: 5_300, avgSpeed: 4 }), r, METRIC);
	expect(t.said).toHaveLength(1); // the 5 km was consumed while muted
	t.engine.evaluate(figures({ min: 50, distanceM: 10_050, avgSpeed: 4 }), r, METRIC);
	expect(t.said.at(-1)).toBe('10 kilometres. 50 minutes. Average 14.4 kilometres per hour.');
});

test('a failure while muted plays no tone', async () => {
	const t = rig();
	t.hold();
	t.engine.announce('Ride started');
	t.engine.mute(true);
	t.pending[0].reject();
	await t.settle();
	expect(t.tones()).toBe(0);
});

test('announce speaks inside the call that makes it (the Start tap)', () => {
	const t = rig();
	t.engine.announce('Ride started');
	expect(t.said).toEqual(['Ride started']);
});

// ---- the browser adapters

type Utt = { text: string; onend?: () => void; onerror?: (e: { error: string }) => void };

function synthWith(on: (u: Utt) => void): SpeechSynthesisLike & { cancelled: number } {
	return {
		cancelled: 0,
		speak(u) {
			on(u as unknown as Utt);
		},
		cancel() {
			this.cancelled++;
		}
	} as SpeechSynthesisLike & { cancelled: number };
}
const make = (text: string) => ({ text }) as unknown as SpeechSynthesisUtterance;

test('speaker resolves when the utterance ends and rejects when it fails', async () => {
	const ok = speaker(synthWith((u) => u.onend?.()), make);
	await ok.speak('hello');
	const bad = speaker(synthWith((u) => u.onerror?.({ error: 'synthesis-failed' })), make);
	await expect(bad.speak('hello')).rejects.toThrow('synthesis-failed');
});

test('speaker: a cancelled or interrupted utterance is not a failure; one that never ends is, after the limit', async () => {
	await speaker(synthWith((u) => u.onerror?.({ error: 'canceled' })), make).speak('x');
	await speaker(synthWith((u) => u.onerror?.({ error: 'interrupted' })), make).speak('x');
	const stuck = speaker(synthWith(() => undefined), make, 20);
	await expect(stuck.speak('x')).rejects.toThrow('did not finish');
	const synth = synthWith(() => undefined);
	speaker(synth, make).cancel();
	expect(synth.cancelled).toBe(1);
});

test('speaker: an utterance that never ends is cancelled at the limit, so the next cue is spoken', async () => {
	expect(SPEECH_LIMIT_MS).toBe(15_000);
	let first = true;
	const synth = synthWith((u) => {
		if (first) first = false; // the engine hangs on the first utterance and never fires onend
		else u.onend?.();
	});
	const s = speaker(synth, make, 20);
	await expect(s.speak('hung')).rejects.toThrow('did not finish');
	expect(synth.cancelled).toBe(1);
	await s.speak('next');
	expect(synth.cancelled).toBe(1);
});

test('tone: a short oscillator beep of about 200 ms on one reused context', () => {
	const log: string[] = [];
	let contexts = 0;
	const makeContext = () => {
		contexts++;
		return {
			currentTime: 5,
			state: 'suspended',
			destination: {},
			resume: () => {
				log.push('resume');
				return Promise.resolve();
			},
			createOscillator: () => ({
				type: '',
				frequency: { value: 0 },
				connect: () => undefined,
				start: (at: number) => log.push(`start ${at}`),
				stop: (at: number) => log.push(`stop ${at}`)
			}),
			createGain: () => ({ gain: { value: 0 }, connect: () => undefined })
		};
	};
	const tone = createTone(makeContext as never);
	tone.prime();
	tone.play();
	tone.play();
	expect(contexts).toBe(1);
	expect(log).toEqual(['resume', 'resume', 'start 5', 'stop 5.2', 'resume', 'start 5', 'stop 5.2']);
	// No audio support: neither throws.
	const none = createTone(() => {
		throw new Error('unsupported');
	});
	expect(() => none.prime()).not.toThrow();
	expect(() => none.play()).not.toThrow();
});

// ---- the settings form

function form(fields: Record<string, string | string[]>): FormData {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
	return f;
}

test('the settings form: every rule, on or off, with its interval and metrics', () => {
	const current = rules({});
	const { cues, errors } = parseCues(
		form({
			distance_on: 'on',
			distance_every: '10',
			time_on: 'on',
			time_every_min: '15',
			zone_on: 'on',
			sensor_on: 'on',
			readout_on: 'on',
			readout_every_min: '3',
			readout_metric: ['speed', 'power']
		}),
		current
	);
	expect(errors).toEqual({});
	expect(cues).toMatchObject({
		distanceOn: true,
		distanceEvery: 10,
		timeOn: true,
		timeEveryMin: 15,
		zoneOn: true,
		sensorOn: true,
		readoutOn: true,
		readoutEveryMin: 3,
		readoutMetrics: [ReadoutMetric.SPEED, ReadoutMetric.POWER]
	});
	// An unticked box is off, and a blank interval on an off rule keeps the stored one.
	const off = parseCues(form({ distance_every: '', time_every_min: '20' }), current);
	expect(off.errors).toEqual({});
	expect(off.cues).toMatchObject({ distanceOn: false, distanceEvery: 5, timeOn: false, timeEveryMin: 20, zoneOn: false });
});

test('the settings form refuses what the API would, in words', () => {
	const { errors } = parseCues(
		form({ distance_on: 'on', distance_every: '0', time_on: 'on', time_every_min: '1.5', readout_on: 'on', readout_every_min: '61' }),
		rules({})
	);
	expect(errors).toEqual({
		distance_every: 'Enter a whole number from 1 to 100',
		time_every_min: 'Enter a whole number from 1 to 120',
		readout_every_min: 'Enter a whole number from 1 to 60',
		readout_metric: 'Choose at least one value to read out'
	});
	// A bad value is refused even on a rule that is off: it would otherwise be stored.
	expect(parseCues(form({ distance_every: '500' }), rules({})).errors).toEqual({ distance_every: 'Enter a whole number from 1 to 100' });
	expect(parseCues(form({ readout_on: 'on', readout_every_min: '5', readout_metric: ['bogus'] }), rules({})).errors.readout_metric).toBeDefined();
});
