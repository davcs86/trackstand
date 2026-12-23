import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { expect, test } from '@playwright/test';
import { get, writable } from 'svelte/store';
import { CueRulesSchema, type CueRules } from '../src/lib/gen/trackstand/v1/profile_pb';
import { RideSummarySchema, SampleSchema } from '../src/lib/gen/trackstand/v1/rides_pb';
import { createCueRunner } from '../src/lib/ride/cue-runner';
import type { LiveFigures, Pause, RecorderState } from '../src/lib/ride/recorder';
import { FakeSensor, type ScriptStep } from '../src/lib/ride/sensors/fake';
import type { Sensor, SensorKind } from '../src/lib/ride/sensors/sensor';

// The ride screen's cue wiring: a recorder's state and figures and the sensors' states in, speech out, with fakes.

const rules = (r: MessageInitShape<typeof CueRulesSchema>) => create(CueRulesSchema, { distanceEvery: 5, timeEveryMin: 1, readoutEveryMin: 5, ...r });
const figures = (min: number): LiveFigures => ({
	elapsedMs: min * 60_000,
	sample: create(SampleSchema, {}),
	summary: create(RideSummarySchema, {}),
	samples: []
});

function rig(cueRules: CueRules | undefined = rules({ timeOn: true, sensorOn: true })) {
	let clock = 1_000_000;
	const said: string[] = [];
	let cancels = 0;
	let primed = 0;
	let tones = 0;
	const state = writable<RecorderState>('idle');
	const figs = writable<LiveFigures>(figures(0));
	const paused = writable<Pause | undefined>(undefined);
	const list = writable<Sensor[]>([]);
	const scripts = new Map<string, ScriptStep[]>();
	const runner = createCueRunner({
		now: () => clock,
		state,
		figures: figs,
		paused,
		sensors: list,
		rules: () => cueRules,
		context: () => ({ units: 'metric', zoneFloors: [] }),
		speaker: {
			speak: (text) => {
				said.push(text);
				return Promise.resolve();
			},
			cancel: () => void cancels++
		},
		tone: { prime: () => void primed++, play: () => void tones++ }
	});
	const sensor = (id: string, kind: SensorKind) => {
		const script: ScriptStep[] = [];
		scripts.set(id, script);
		const s = new FakeSensor(id, id, kind, script);
		list.update((l) => [...l, s]);
		return s;
	};
	return {
		runner,
		said,
		state,
		figs,
		paused,
		sensor,
		script: (id: string) => scripts.get(id)!,
		cancels: () => cancels,
		primed: () => primed,
		pass: (ms: number) => (clock += ms),
		tick: (min: number) => {
			clock += 1000;
			figs.set(figures(min));
		},
		settle: () => new Promise<void>((r) => setTimeout(r, 0))
	};
}

test('Start: "Ride started" is spoken inside the call, and the tone is primed there', () => {
	const t = rig();
	t.runner.begin('Ride started');
	expect(t.said).toEqual(['Ride started']);
	expect(t.primed()).toBe(1);
});

test('a ride that did not start: said after "Ride started", nothing is followed any more, and mute still holds', async () => {
	const t = rig();
	t.runner.begin('Ride started');
	t.runner.fail('Ride not started');
	await t.settle();
	expect(t.said).toEqual(['Ride started', 'Ride not started']);
	t.state.set('recording');
	t.tick(0);
	t.tick(1);
	await t.settle();
	expect(t.said).toHaveLength(2);

	t.runner.setMuted(true);
	t.runner.begin('Ride started');
	t.runner.fail('Ride not started');
	await t.settle();
	expect(t.said).toHaveLength(2);
});

test('figures are evaluated while recording only: not before, not while paused', async () => {
	const t = rig();
	t.runner.begin();
	t.figs.set(figures(0));
	t.state.set('recording');
	t.tick(0);
	t.tick(1); // a minute: the time rule speaks
	expect(t.said).toEqual(['1 minute.']);
	await t.settle();
	t.state.set('paused');
	t.tick(2);
	t.pass(180_000); // three minutes of pause: no figures arrive
	t.state.set('recording');
	t.tick(4);
	expect(t.said).toHaveLength(1); // the minutes passed in the pause were consumed on the way, not spoken late
});

test('a sensor lost and back is spoken once each, by kind, whatever the sensor is called', async () => {
	const t = rig();
	const hr = t.sensor('strap-1', 'hr');
	const csc = t.sensor('csc-7', 'csc');
	t.runner.begin();
	t.state.set('recording');
	t.tick(0); // the engine knows the rules from the first tick
	t.script('csc-7').push([10, { crank: { revs: 1, time: 10 } }]);
	csc.play(10);
	t.script('strap-1').push([20, 'drop'], [30, 'return']);
	hr.play(20);
	await t.settle();
	hr.play(30);
	await t.settle();
	t.script('csc-7').push([40, 'drop'], [50, 'return']);
	csc.play(40);
	await t.settle();
	csc.play(50);
	await t.settle();
	expect(t.said).toEqual(['Heart rate sensor lost', 'Heart rate sensor back', 'Cadence sensor lost', 'Cadence sensor back']);
});

test('a speed-and-cadence sensor is named for the halves it has sent; a power meter is Power', async () => {
	const t = rig();
	const both = t.sensor('both', 'csc');
	const none = t.sensor('none', 'csc');
	const pm = t.sensor('pm', 'power');
	t.runner.begin();
	t.state.set('recording');
	t.tick(0);
	t.script('both').push([1, { wheel: { revs: 1, time: 1 }, crank: { revs: 1, time: 1 } }], [2, 'drop']);
	t.script('none').push([2, 'drop']);
	t.script('pm').push([2, 'drop']);
	for (const [s, name] of [
		[both, 'Speed and cadence'],
		[none, 'Speed or cadence'],
		[pm, 'Power']
	] as const) {
		s.play(2);
		await t.settle();
		expect(t.said.at(-1)).toBe(`${name} sensor lost`);
	}
});

test('a sensor lost while paused is not spoken, nor its return', async () => {
	const t = rig();
	const hr = t.sensor('strap-1', 'hr');
	t.runner.begin();
	t.state.set('recording');
	t.state.set('paused');
	t.script('strap-1').push([1, 'drop'], [2, 'return']);
	hr.play(1);
	hr.play(2);
	await t.settle();
	expect(t.said).toEqual([]);
});

test('finishing, or losing the store, ends the cues; the next ride\'s Start begins them again', async () => {
	const t = rig();
	t.runner.begin('Ride started');
	t.state.set('recording');
	t.tick(0);
	t.tick(1);
	await t.settle();
	t.state.set('finished');
	t.tick(2);
	t.tick(3);
	expect(t.said).toEqual(['Ride started', '1 minute.']);
	// The second Start: the recorder still says 'finished' until its write lands; that must not end the new cues.
	t.runner.begin('Ride started');
	await t.settle();
	t.state.set('recording');
	t.tick(0);
	t.tick(1);
	expect(t.said.slice(2)).toEqual(['Ride started', '1 minute.']);
	await t.settle();
	t.state.set('store_lost');
	t.tick(2);
	expect(t.said).toHaveLength(4);
});

test('mute: silences the ride, cancels what is being said, holds across rides, and the pressed state is a store', async () => {
	const t = rig();
	t.runner.begin('Ride started');
	await t.settle();
	t.state.set('recording');
	t.runner.setMuted(true);
	expect(get(t.runner.muted)).toBe(true);
	expect(t.cancels()).toBe(1);
	t.tick(0);
	t.tick(1);
	expect(t.said).toEqual(['Ride started']);
	t.runner.setMuted(false);
	t.tick(2);
	expect(t.said.at(-1)).toBe('2 minutes.');
	// Muted before Start: the Start tap says nothing either.
	t.state.set('finished');
	t.runner.setMuted(true);
	const before = t.said.length;
	t.runner.begin('Ride started');
	expect(t.said).toHaveLength(before);
});

test('no rules kept yet: nothing is evaluated, nothing breaks', () => {
	const t = rig(undefined);
	t.runner.begin();
	t.state.set('recording');
	t.tick(5);
	expect(t.said).toEqual([]);
});

test('a rider moving in a pause made by hand hears it once a pause, whatever rules are on, unless cues are muted', () => {
	const t = rig(rules({}));
	t.runner.begin();
	const pause = (since: number, moving: boolean) => t.paused.set({ auto: false, since, moving });
	t.state.set('paused');
	pause(1, false);
	expect(t.said).toEqual([]);
	pause(1, true);
	expect(t.said).toEqual(['You are moving. Resume?']);
	pause(1, false);
	pause(1, true);
	expect(t.said).toHaveLength(1);
	t.paused.set(undefined);
	t.runner.setMuted(true);
	pause(2, true);
	expect(t.said).toHaveLength(1);
});
