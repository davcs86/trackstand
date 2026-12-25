import { expect, test } from '@playwright/test';
import { rideLock } from '../src/lib/ride/lock';

// The lock of the page that records a ride, against a stand-in for the browser's lock manager (one per browser).

type Held = { name: string; client: number; letGo: () => void };

/** Two or more pages of one browser: `client(n)` is page n's navigator.locks, `gone(n)` its close or crash. */
class Browser {
	held: Held[] = [];
	broken = false;
	client(n: number): LockManager {
		return {
			request: async (name: string, options: LockOptions, fn: (lock: Lock | null) => unknown) => {
				await Promise.resolve();
				if (this.broken) throw new DOMException('refused', 'SecurityError');
				if (!options.ifAvailable) throw new Error('the ride lock never waits');
				if (this.held.some((h) => h.name === name)) return fn(null);
				let free!: () => void;
				const closed = new Promise<void>((r) => (free = r));
				const mine: Held = { name, client: n, letGo: free };
				this.held.push(mine);
				await Promise.race([fn({ name, mode: 'exclusive' }), closed]);
				await Promise.resolve();
				this.held = this.held.filter((h) => h !== mine);
			},
			query: async () => {
				if (this.broken) throw new DOMException('refused', 'SecurityError');
				return { held: this.held.map((h) => ({ name: h.name, mode: 'exclusive' as const })), pending: [] };
			}
		} as unknown as LockManager;
	}
	gone(n: number): void {
		for (const h of this.held) if (h.client === n) h.letGo();
	}
}

const settle = () => new Promise<void>((r) => setImmediate(r));

test('one page at a time holds the ride lock; the other sees it, and takes it once it is let go', async () => {
	const browser = new Browser();
	const a = rideLock('u1', browser.client(1));
	const b = rideLock('u1', browser.client(2));
	expect(await a.elsewhere()).toBe(false);
	expect(await a.take()).toBe(true);
	expect(await a.elsewhere()).toBe(false);
	expect(await b.elsewhere()).toBe(true);
	expect(await b.take()).toBe(false);
	a.release();
	// Straight after the release, in the page that let go: not another page's, and free to take again.
	expect(await a.elsewhere()).toBe(false);
	expect(await a.take()).toBe(true);
	a.release();
	await settle();
	expect(await b.elsewhere()).toBe(false);
	expect(await b.take()).toBe(true);
	expect(await a.elsewhere()).toBe(true);
});

test('two pages that take it at once: one gets it, whichever asks twice keeps it', async () => {
	const browser = new Browser();
	const a = rideLock('u1', browser.client(1));
	const b = rideLock('u1', browser.client(2));
	expect(await Promise.all([a.take(), b.take(), a.take()])).toEqual([true, false, true]);
	expect(browser.held).toHaveLength(1);
});

test('a page that closes or crashes frees the lock', async () => {
	const browser = new Browser();
	const a = rideLock('u1', browser.client(1));
	const b = rideLock('u1', browser.client(2));
	expect(await a.take()).toBe(true);
	browser.gone(1);
	await settle();
	expect(await b.elsewhere()).toBe(false);
	expect(await b.take()).toBe(true);
});

test('another person\'s ride does not hold this one\'s', async () => {
	const browser = new Browser();
	expect(await rideLock('u1', browser.client(1)).take()).toBe(true);
	const other = rideLock('u2', browser.client(2));
	expect(await other.elsewhere()).toBe(false);
	expect(await other.take()).toBe(true);
});

test('a browser without locks, or one that refuses them, records a ride unguarded', async () => {
	// Not undefined: that would be the locks of this Node.
	const none = rideLock('u1', null as unknown as undefined);
	expect(await none.take()).toBe(true);
	expect(none.holds()).toBe(false);
	expect(await none.elsewhere()).toBe(false);
	none.release();
	const browser = new Browser();
	browser.broken = true;
	const refused = rideLock('u1', browser.client(1));
	expect(await refused.elsewhere()).toBe(false);
	expect(await refused.take()).toBe(true);
	expect(refused.holds()).toBe(false);
	refused.release();
});
