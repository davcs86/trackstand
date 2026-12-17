// End-to-end tests only (registry.ts loads it in a VITE_TRACKSTAND_E2E build): the sensors window.__trackstandFakes
// describes, each sending one notification a second with the page's clock (page.clock moves it).
import type { Writable } from 'svelte/store';
import { FakeSensor, type ScriptStep } from './fake';
import type { Reading, Sensor } from './sensor';

/** What a test sets with page.addInitScript before the page loads. */
export type FakeConfig = { wheelRevsPerS?: number; cadence?: number; hr?: number; power?: number };

const TICKS_PER_S = 1024;
const now = () => performance.timeOrigin + performance.now();

type Fake = { sensor: FakeSensor; script: ScriptStep[]; reading: (elapsedS: number) => Reading };

export function install(list: Writable<Sensor[]>): void {
	const config = (window as { __trackstandFakes?: FakeConfig }).__trackstandFakes;
	if (!config) return;
	const fakes: Fake[] = [];
	const add = (id: string, name: string, kind: Sensor['kind'], reading: Fake['reading']) => {
		const script: ScriptStep[] = [];
		fakes.push({ sensor: new FakeSensor(id, name, kind, script), script, reading });
	};
	// A revolution counter and the time of its last revolution, 1/1024 s, as a CSC sensor reports them.
	const rev = (s: number, perS: number, bits: number) => {
		const revs = Math.floor(s * perS);
		return { revs: bits === 32 ? revs >>> 0 : revs & 0xffff, time: Math.round((revs / perS) * TICKS_PER_S) & 0xffff };
	};
	const { wheelRevsPerS, cadence, hr, power } = config;
	if (wheelRevsPerS !== undefined || cadence !== undefined)
		add('fake-csc', 'Fake speed and cadence', 'csc', (s) => ({
			...(wheelRevsPerS !== undefined && { wheel: rev(s, wheelRevsPerS, 32) }),
			...(cadence !== undefined && { crank: rev(s, cadence / 60, 16) })
		}));
	if (hr !== undefined) add('fake-hr', 'Fake heart rate', 'hr', () => ({ hr }));
	if (power !== undefined) add('fake-power', 'Fake power meter', 'power', () => ({ watts: power }));
	const started = now();
	setInterval(() => {
		const at = now();
		for (const f of fakes) {
			f.script.push([at, f.reading((at - started) / 1000)]);
			f.sensor.play(at);
		}
	}, 1000);
	list.set(fakes.map((f) => f.sensor));
}
