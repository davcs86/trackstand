// Keeps the screen on during a ride. The browser releases the lock when the page is hidden; it is asked for again on return.

export interface WakeLockSentinelLike {
	released: boolean;
	release(): Promise<void>;
}
export interface WakeLockLike {
	request(type: 'screen'): Promise<WakeLockSentinelLike>;
}
export interface DocumentLike {
	visibilityState: string;
	addEventListener(type: 'visibilitychange', fn: () => void): void;
	removeEventListener(type: 'visibilitychange', fn: () => void): void;
}

/** Holds the screen wake lock until the returned function is called. Unsupported or refused: the ride goes on without it. */
export function holdWakeLock(
	wakeLock: WakeLockLike | undefined = typeof navigator === 'undefined' ? undefined : (navigator as { wakeLock?: WakeLockLike }).wakeLock,
	doc: DocumentLike | undefined = typeof document === 'undefined' ? undefined : document
): () => void {
	let sentinel: WakeLockSentinelLike | undefined;
	let held = true;
	let pending = false;
	let logged = false;

	const acquire = async (): Promise<void> => {
		if (!wakeLock || !held || pending || (sentinel && !sentinel.released)) return;
		pending = true;
		try {
			const s = await wakeLock.request('screen');
			if (held) sentinel = s;
			else await s.release(); // released while the request was in flight
		} catch (e) {
			if (!logged) {
				logged = true;
				console.debug('wake lock not held:', e);
			}
		} finally {
			pending = false;
		}
	};
	const onVisible = () => {
		if (doc?.visibilityState === 'visible') void acquire();
	};

	if (!wakeLock) return () => undefined;
	doc?.addEventListener('visibilitychange', onVisible);
	void acquire();
	return () => {
		if (!held) return;
		held = false;
		doc?.removeEventListener('visibilitychange', onVisible);
		const s = sentinel;
		sentinel = undefined;
		void s?.release().catch(() => undefined);
	};
}
