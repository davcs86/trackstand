// The ride screen's cues: follows the recorder's figures and state and the sensors' states, speaks through a cue engine
// made for each ride, and owns the mute switch (kept across rides). Browser objects are handed in (cue-audio.ts).
import { get, writable, type Readable } from 'svelte/store';
import type { CueRules } from '../gen/trackstand/v1/profile_pb';
import { createCueEngine, type CueContext, type CueEngine } from './cues';
import type { LiveFigures, Pause, RecorderState } from './recorder';
import type { Sensor } from './sensors/sensor';

export type CueRunnerDeps = {
	now: () => number;
	state: Readable<RecorderState>;
	figures: Readable<LiveFigures>;
	paused: Readable<Pause | undefined>;
	sensors: Readable<Sensor[]>;
	/** The rules of the profile kept on this phone; none yet, no cues. */
	rules: () => CueRules | undefined;
	context: () => CueContext;
	speaker: { speak(text: string): Promise<void>; cancel(): void };
	tone: { prime(): void; play(): void };
};

/** What a spoken cue calls a sensor: its kind, and for a speed and cadence sensor the halves it has sent. */
export function sensorLabel(kind: Sensor['kind'], sent: { wheel: boolean; crank: boolean }): string {
	if (kind === 'hr') return 'Heart rate';
	if (kind === 'power') return 'Power';
	if (sent.wheel && sent.crank) return 'Speed and cadence';
	return sent.wheel ? 'Speed' : sent.crank ? 'Cadence' : 'Speed or cadence';
}

type Watched = { previous: string | undefined; lost: boolean; wheel: boolean; crank: boolean };

/** What a ride paused by hand says, on the screen and once aloud, when its rider rides on. */
export const MOVING_ON = 'You are moving. Resume?';

export function createCueRunner(d: CueRunnerDeps) {
	const muted = writable(false);
	let engine: CueEngine | undefined;
	let stops: (() => void)[] = [];

	function end(): void {
		for (const stop of stops) stop();
		stops = [];
		engine?.mute(true); // drops what is queued; the engine is not used again
		engine = undefined;
	}

	/** Follows one ride. `announcement` is spoken inside this call, so call it from the tap that starts the ride. */
	function begin(announcement?: string): void {
		end();
		const mine = createCueEngine({ speak: d.speaker.speak, tone: d.tone.play, now: d.now });
		mine.mute(get(muted));
		engine = mine;
		d.tone.prime();
		if (announcement) mine.announce(announcement);
		const recording = () => get(d.state) === 'recording';

		// The values a store hands over on subscribing describe the ride before this one: skipped.
		let firstState = true;
		stops.push(
			d.state.subscribe((s) => {
				if (firstState) firstState = false;
				else if (s === 'finished' || s === 'store_lost') end();
			})
		);

		let firstFigures = true;
		stops.push(
			d.figures.subscribe((f) => {
				if (firstFigures) firstFigures = false;
				else if (recording()) {
					const rules = d.rules();
					if (rules) mine.evaluate(f, rules, d.context());
				}
			})
		);

		let told: number | undefined;
		stops.push(
			d.paused.subscribe((p) => {
				if (!p?.moving || told === p.since) return;
				told = p.since;
				mine.announce(MOVING_ON);
			})
		);

		const watched = new Map<string, Watched>();
		let sensorStops: (() => void)[] = [];
		const watch = (sensor: Sensor) => {
			const w = watched.get(sensor.id) ?? { previous: undefined, lost: false, wheel: false, crank: false };
			watched.set(sensor.id, w);
			const label = () => sensorLabel(sensor.kind, w);
			sensorStops.push(
				sensor.onReading((r) => {
					w.wheel ||= r.wheel !== undefined;
					w.crank ||= r.crank !== undefined;
				}),
				sensor.state.subscribe((st) => {
					const previous = w.previous;
					w.previous = st;
					if (previous === undefined || !recording()) return;
					if (st === 'lost' && previous !== 'lost') {
						w.lost = true;
						mine.sensorLost(label());
					} else if (st === 'connected' && w.lost) {
						w.lost = false;
						mine.sensorBack(label());
					}
				})
			);
		};
		stops.push(
			d.sensors.subscribe((list) => {
				for (const stop of sensorStops) stop();
				sensorStops = [];
				list.forEach(watch);
			}),
			() => sensorStops.forEach((stop) => stop())
		);
	}

	/** The ride `begin` announced did not begin: `announcement` is spoken after that one, and nothing is followed. */
	function fail(announcement: string): void {
		for (const stop of stops) stop();
		stops = [];
		engine?.announce(announcement);
	}

	return {
		begin,
		fail,
		/** The mute switch's pressed state. */
		muted: { subscribe: muted.subscribe } as Readable<boolean>,
		setMuted(on: boolean): void {
			muted.set(on);
			engine?.mute(on);
			if (on) d.speaker.cancel();
		}
	};
}
