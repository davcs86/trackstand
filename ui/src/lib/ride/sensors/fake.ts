// A sensor that plays a script, for tests: readings, and drops and returns of the connection.
import { writable } from 'svelte/store';
import type { Reading, Sensor, SensorKind, SensorState } from './sensor';

export type ScriptStep = [atMs: number, event: Reading | 'drop' | 'return'];

export class FakeSensor implements Sensor {
	private readonly st = writable<SensorState>('connected');
	readonly state = { subscribe: this.st.subscribe };
	private readonly listeners = new Set<(r: Reading, nowMs: number) => void>();
	private next = 0;
	private lost = false;

	constructor(
		readonly id: string,
		readonly name: string,
		readonly kind: SensorKind,
		private readonly script: ScriptStep[]
	) {}

	onReading(fn: (r: Reading, nowMs: number) => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	/** Plays every step due at or before nowMs, in order; a reading while dropped is not delivered. */
	play(nowMs: number): void {
		while (this.next < this.script.length && this.script[this.next][0] <= nowMs) {
			const [at, event] = this.script[this.next++];
			if (event === 'drop' || event === 'return') {
				this.lost = event === 'drop';
				this.st.set(this.lost ? 'lost' : 'connected');
			} else if (!this.lost) {
				for (const fn of this.listeners) fn(event, at);
			}
		}
	}

	async close(): Promise<void> {
		this.listeners.clear();
		this.st.set('lost');
	}
}
