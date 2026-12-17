// The sensors the ride screen records from. Adding a Bluetooth sensor comes with Task 11 (after the phone probe):
// until then the list is empty. A build with VITE_TRACKSTAND_E2E=1 (pnpm test:e2e) adds the end-to-end tests' fakes;
// any other build leaves the branch, and the module it loads, out.
import { writable, type Readable } from 'svelte/store';
import type { Sensor } from './sensor';

const list = writable<Sensor[]>([]);

export const sensors: Readable<Sensor[]> = { subscribe: list.subscribe };

if (import.meta.env.VITE_TRACKSTAND_E2E === '1') void import('./e2e-fakes').then((m) => m.install(list));
