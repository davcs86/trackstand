// An in-memory stand-in for the kit's Store (fake-indexeddb is not a dependency): the same buffering semantics, its
// operations applied after the callback settles and all or nothing, the same entry checks, and IDBKeyRange.bound.
import { toJson, type JsonValue } from '@bufbuild/protobuf';
import { OfflineError, type Collections, type Entry, type Store, type WriteTx } from '@hom3lab/tenant-kit-ui/offline';

const MAX_ENTRY_BYTES = 48_000;

type Key = number | string | Key[];

function cmp(a: Key, b: Key): number {
	const rank = (k: Key) => (typeof k === 'number' ? 0 : typeof k === 'string' ? 1 : 2);
	if (rank(a) !== rank(b)) return rank(a) - rank(b);
	if (Array.isArray(a) && Array.isArray(b)) {
		for (let i = 0; i < Math.min(a.length, b.length); i++) {
			const c = cmp(a[i], b[i]);
			if (c !== 0) return c;
		}
		return a.length - b.length;
	}
	return a < b ? -1 : a > b ? 1 : 0;
}

type Range = { lower: Key; upper?: Key };

// Node has no IndexedDB: the recorder's ranges are built with this.
(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange ??= {
	bound: (lower: Key, upper: Key): Range => ({ lower, upper }),
	lowerBound: (lower: Key): Range => ({ lower })
};

export type Snapshot = { rows: Record<string, [Key, unknown][]>; outbox: Entry[]; seq: number };

type Op = { kind: 'put'; c: string; value: unknown } | { kind: 'delete'; c: string; key: Key } | { kind: 'enqueue'; entry: Entry };

export class FakeStore implements Store {
	private rows = new Map<string, Map<string, [Key, unknown]>>();
	private outbox: Entry[] = [];
	private seq = 0;
	/** Writes refused with storage_unavailable from the next one on. */
	broken = false;
	/** Called after each applied write, with its number from 1. */
	afterWrite?: (n: number) => void;
	writes = 0;

	constructor(
		private readonly collections: Collections,
		private readonly userId = 'u1',
		from?: Snapshot
	) {
		for (const name of Object.keys(collections)) this.rows.set(name, new Map());
		if (from) {
			for (const [name, list] of Object.entries(structuredClone(from.rows)))
				for (const [k, v] of list) this.rows.get(name)!.set(JSON.stringify(k), [k, v]);
			this.outbox = structuredClone(from.outbox);
			this.seq = from.seq;
		}
	}

	snapshot(): Snapshot {
		const rows: Snapshot['rows'] = {};
		for (const [name, m] of this.rows) rows[name] = [...m.values()];
		return structuredClone({ rows, outbox: this.outbox, seq: this.seq });
	}

	private table(name: string): Map<string, [Key, unknown]> {
		const t = this.rows.get(name);
		if (!t) throw new OfflineError('schema', `unknown collection ${name}`);
		return t;
	}

	private keyOf(name: string, value: unknown): Key {
		const path = this.collections[name].keyPath;
		const v = value as Record<string, Key>;
		return Array.isArray(path) ? path.map((p) => v[p]) : v[path];
	}

	private tx(ops: Op[], live: () => void): WriteTx {
		return {
			put: (c, value) => {
				live();
				this.table(c);
				ops.push({ kind: 'put', c, value: structuredClone(value) });
			},
			delete: (c, key) => {
				live();
				this.table(c);
				ops.push({ kind: 'delete', c, key: key as Key });
			},
			enqueue: (method, message, opts) => {
				live();
				const body: JsonValue = toJson(method.input, message);
				const entry: Entry = {
					id: `e${++this.seq}`,
					userId: this.userId,
					method: method.procedure,
					body,
					createdAt: new Date(0).toISOString(),
					state: 'waiting',
					attempts: 0,
					serverErrors: 0
				};
				if (opts?.group !== undefined) entry.group = opts.group;
				const { id, userId, createdAt } = entry;
				const size = new TextEncoder().encode(JSON.stringify({ id, userId, method: entry.method, body, createdAt })).length;
				if (size > MAX_ENTRY_BYTES) throw new OfflineError('too_large', `an entry is at most ${MAX_ENTRY_BYTES} bytes encoded`);
				ops.push({ kind: 'enqueue', entry });
				return entry.id;
			}
		};
	}

	private apply(ops: Op[]): void {
		for (const op of ops) {
			if (op.kind === 'put') this.table(op.c).set(JSON.stringify(this.keyOf(op.c, op.value)), [this.keyOf(op.c, op.value), op.value]);
			else if (op.kind === 'delete') this.table(op.c).delete(JSON.stringify(op.key));
			else this.outbox.push(op.entry);
		}
	}

	async write<T>(fn: (tx: WriteTx) => T | Promise<T>): Promise<T> {
		const ops: Op[] = [];
		let open = true;
		const live = () => {
			if (!open) throw new OfflineError('schema', 'the write transaction has finished');
		};
		let result: T;
		try {
			result = await fn(this.tx(ops, live));
		} finally {
			open = false;
		}
		await Promise.resolve();
		if (this.broken) throw new OfflineError('storage_unavailable', "this device's storage refused the request");
		this.apply(ops);
		this.afterWrite?.(++this.writes);
		return result;
	}

	async read<T>(collection: string, key: IDBValidKey): Promise<T | undefined> {
		return structuredClone(this.table(collection).get(JSON.stringify(key))?.[1]) as T | undefined;
	}

	async list<T>(collection: string, opts?: { index?: string; range?: IDBKeyRange; limit?: number }): Promise<T[]> {
		if (opts?.index) throw new Error('the fake store lists by key only');
		const range = opts?.range as unknown as Range | undefined;
		const all = [...this.table(collection).values()]
			.filter(([k]) => !range || (cmp(k, range.lower) >= 0 && (range.upper === undefined || cmp(k, range.upper) <= 0)))
			.sort(([a], [b]) => cmp(a, b))
			.map(([, v]) => structuredClone(v) as T);
		return opts?.limit ? all.slice(0, opts.limit) : all;
	}

	async entries(filter: { group?: string; states?: Entry['state'][] } = {}): Promise<Entry[]> {
		return structuredClone(this.outbox.filter((e) => matches(e, filter)));
	}

	async discard(filter: { group?: string; ids?: string[]; states?: Entry['state'][] }): Promise<number> {
		const before = this.outbox.length;
		this.outbox = this.outbox.filter((e) => !matches(e, filter));
		return before - this.outbox.length;
	}

	async destroy(): Promise<void> {
		for (const t of this.rows.values()) t.clear();
		this.outbox = [];
	}

	/** The outbox acknowledging an entry: its handler's operations and the entry's delete, in one write. */
	async acknowledge(
		id: string,
		handler?: (tx: WriteTx, entry: Entry, response: JsonValue) => void,
		response: JsonValue = {}
	): Promise<void> {
		const entry = this.outbox.find((e) => e.id === id);
		if (!entry) throw new Error(`no entry ${id}`);
		await this.write((tx) => handler?.(tx, structuredClone(entry), response));
		this.outbox = this.outbox.filter((e) => e.id !== id);
	}

	/** The outbox giving up on an entry after repeated server errors: it blocks the queue until retried. */
	stick(id: string): void {
		const entry = this.outbox.find((e) => e.id === id);
		if (!entry) throw new Error(`no entry ${id}`);
		entry.state = 'stuck';
	}

	/** The outbox recording the server's refusal of an entry, by the refusal's name. */
	refuse(id: string, name: string): void {
		const entry = this.outbox.find((e) => e.id === id);
		if (!entry) throw new Error(`no entry ${id}`);
		entry.state = 'refused';
		entry.refusal = { name };
	}
}

function matches(e: Entry, f: { group?: string; ids?: string[]; states?: Entry['state'][] }): boolean {
	return (
		(f.group === undefined || e.group === f.group) &&
		(f.ids === undefined || f.ids.includes(e.id)) &&
		(f.states === undefined || f.states.includes(e.state))
	);
}
