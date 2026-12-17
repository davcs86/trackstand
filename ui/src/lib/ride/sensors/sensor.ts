// What the recorder sees of a sensor, whatever carries it: Web Bluetooth (ble.ts) or a script (fake.ts).
import type { Readable } from 'svelte/store';
import type { RevData } from './parse';

export type SensorKind = 'hr' | 'csc' | 'power';
export type SensorState = 'connected' | 'connecting' | 'lost';

/** One parsed notification: hr from a heart-rate strap, wheel and crank from CSC, watts and either from a power meter. */
export type Reading = { hr?: number; watts?: number; wheel?: RevData; crank?: RevData };

export interface Sensor {
	id: string;
	name: string;
	kind: SensorKind;
	state: Readable<SensorState>;
	/** nowMs is the notification's arrival time. Returns the unsubscribe. */
	onReading(fn: (r: Reading, nowMs: number) => void): () => void;
	close(): Promise<void>;
}
