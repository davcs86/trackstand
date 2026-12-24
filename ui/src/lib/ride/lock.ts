// One page records a person's ride at a time (design § 3): it holds a Web Lock, as the kit's outbox does, and the browser
// frees the lock when the page is closed, reloaded or crashes.
import { appName } from '../app';

export const ELSEWHERE = 'This ride is being recorded in another tab.';

export interface RideLock {
	/** False while another page holds the lock. True without a lock where the browser has none: that ride is unguarded. */
	take(): Promise<boolean>;
	release(): void;
	/** Whether this page holds the lock, so that no other page has the ride. Never true where the browser has none. */
	holds(): boolean;
	/** Whether another page holds it now; asking never takes it, so it cannot refuse another page's take. */
	elsewhere(): Promise<boolean>;
}

/** The lock of userId's rides on this browser; each page makes its own. */
export function rideLock(userId: string, locks: LockManager | undefined = globalThis.navigator?.locks): RideLock {
	const name = `${appName}:ride:${userId}`;
	let letGo: (() => void) | undefined;
	let taking: Promise<boolean> | undefined;
	// The last request, settled once the browser has the lock back: until then a query still lists this page.
	let finished: Promise<unknown> = Promise.resolve();

	async function request(manager: LockManager): Promise<boolean> {
		await finished;
		return new Promise<boolean>((resolve) => {
			finished = manager
				.request(name, { ifAvailable: true }, (lock) => {
					resolve(lock !== null);
					return lock === null ? undefined : new Promise<void>((free) => (letGo = free));
				})
				.catch(() => resolve(true));
		});
	}

	return {
		async take() {
			if (!locks || letGo) return true;
			taking ??= request(locks).finally(() => (taking = undefined));
			return taking;
		},
		release() {
			letGo?.();
			letGo = undefined;
		},
		holds: () => letGo !== undefined,
		async elsewhere() {
			if (!locks || letGo) return false;
			await finished;
			try {
				const { held } = await locks.query();
				return !letGo && (held ?? []).some((l) => l.name === name);
			} catch {
				return false;
			}
		}
	};
}
