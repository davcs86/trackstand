<script lang="ts">
	import { create, fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
	import { timestampMs } from '@bufbuild/protobuf/wkt';
	import { Alert, AlertDialog, Button, Card, EmptyState, FormActions, Page, PageHeader, Spinner } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { Units } from '../../../lib/gen/trackstand/v1/profile_pb.js';
	import {
		ListRidesResponseSchema,
		RideKind,
		RideSummarySchema,
		type RideSummary
	} from '../../../lib/gen/trackstand/v1/rides_pb.js';
	import { offline, type Offline } from '../../../lib/offline/client.js';
	import { isStranded, isUploaded, pruneFinished, resend, type RideRow } from '../../../lib/ride/chunks.js';
	import { kindWord } from '../../../lib/ride/history.js';
	import { ELSEWHERE, rideLock, type RideLock } from '../../../lib/ride/lock.js';
	import { keptProfile } from '../../../lib/ride/profile-sync.js';
	import { rideSession } from '../../../lib/ride/session.js';
	import { deleteRide } from '../../../lib/ride/shares.js';
	import { formatDistance, formatDuration, type Units as UnitName } from '../../../lib/ride/units.js';
	import { deviceZone, when } from '../../../lib/ride/when.js';

	// What this phone holds (design § 6): rides not uploaded yet, with "Send again" and "Delete from this phone" once
	// the server refused or keeps failing one or nothing would send it, and the last 20 finished summaries, refreshed
	// from the server online.
	const SHOWN = 20;
	/** No cause: the shell's alert gives it (PATTERNS P15). */
	const FAILED = 'Couldn’t save.';
	const NOT_READ = 'Couldn’t read the rides on this phone.';

	/**
	 * failed: only "Send again" uploads it; open: the ride this page's recorder is recording or paused, which is finished
	 * before it is resent or deleted; elsewhere: the ride another tab records or pauses.
	 */
	type Pending = { row: RideRow; failed: boolean; open: boolean; elsewhere: boolean };
	type Done = { id: string; name: string; kind: RideKind; startedAt: number; summary?: RideSummary };

	// Raw: rideSession tells stores apart by identity, and a proxy of this one would begin another session.
	let o = $state.raw<Offline>();
	let ready = $state(false);
	let pending = $state<Pending[]>([]);
	let done = $state<Done[]>([]);
	let units = $state<UnitName>('metric');
	let busy = $state(false);
	let failure = $state<string>();
	let deleting = $state<RideRow>();
	let askDelete = $state(false);
	/** Whether another tab held the ride lock at the last load. */
	let held = false;
	/** This page's own hold on the lock while it changes a ride left open. The session's hold is its ride's alone. */
	let mine: RideLock | undefined;

	/** A hold of this page's own is not another tab's. */
	const heldElsewhere = async (opened: Offline) =>
		(await rideSession(opened).lock.elsewhere()) && ((await mine?.elsewhere()) ?? true);

	/** Finished rides from the server not held here are kept as summaries: the newest 20 stay (chunks.ts pruneFinished). */
	async function refreshFromServer(opened: Offline): Promise<void> {
		if (navigator.onLine === false) return;
		let rides;
		try {
			const res = await fetch('/api/rides/recent', {
				credentials: 'same-origin',
				headers: { accept: 'application/json' },
				signal: AbortSignal.timeout(5_000)
			});
			if (!res.ok) return;
			rides = fromJson(ListRidesResponseSchema, (await res.json()) as JsonValue, { ignoreUnknownFields: true }).rides;
		} catch {
			return;
		}
		const kept = await opened.store.list<RideRow>('rides');
		const held = new Set(kept.map((r) => r.id));
		const names = new Map(rides.map((r) => [r.id, r.name]));
		const renamed = kept.filter((r) => r.state === 'finished' && names.has(r.id) && names.get(r.id) !== r.name);
		const rows: RideRow[] = rides
			.filter((r) => !held.has(r.id))
			.map((r) => ({
				id: r.id,
				kind: r.kind,
				name: r.name,
				startedAt: r.startedAt ? timestampMs(r.startedAt) : 0,
				...(r.endedAt && { endedAt: timestampMs(r.endedAt) }),
				settings: {},
				state: 'finished',
				summary: toJson(RideSummarySchema, r.summary ?? create(RideSummarySchema))
			}));
		if (rows.length === 0 && renamed.length === 0) return;
		await opened.store.write((tx) => {
			rows.forEach((r) => tx.put('rides', r));
			renamed.forEach((r) => tx.put('rides', { ...r, name: names.get(r.id) }));
		});
		await pruneFinished(opened.store, SHOWN);
	}

	async function load(opened: Offline): Promise<void> {
		const kept = await keptProfile(opened.store);
		units = kept?.profile.units === Units.IMPERIAL ? 'imperial' : 'metric';
		const rows = (await opened.store.list<RideRow>('rides')).sort((a, b) => b.startedAt - a.startedAt);
		const session = rideSession(opened);
		const open = session.openRide();
		// A ride being recorded is always the newest one left open.
		held = await heldElsewhere(opened);
		const elsewhere = held ? rows.find((r) => r.state !== 'finished')?.id : undefined;
		const nextPending: Pending[] = [];
		const nextDone: Done[] = [];
		for (const row of rows) {
			if (await isUploaded(opened.store, row)) {
				nextDone.push({
					id: row.id,
					name: row.name,
					kind: row.kind,
					startedAt: row.startedAt,
					summary: row.summary === undefined ? undefined : fromJson(RideSummarySchema, row.summary, { ignoreUnknownFields: true })
				});
				continue;
			}
			const refused = (await opened.store.entries({ group: row.id, states: ['refused', 'stuck'] })).length > 0;
			const failed = refused || (await isStranded(opened.store, row));
			nextPending.push({ row, failed, open: row.id === open, elsewhere: row.id === elsewhere });
		}
		pending = nextPending;
		done = nextDone.slice(0, SHOWN);
		if (failure === NOT_READ) failure = undefined;
	}
	const read = (opened: Offline) => load(opened).catch(() => void (failure = NOT_READ));

	$effect(() => {
		let gone = false;
		let unsubscribe: (() => void) | undefined;
		offline().then(
			async (opened) => {
				if (gone || 'reason' in opened) return;
				o = opened;
				await read(opened);
				ready = true;
				await refreshFromServer(opened).catch(() => undefined);
				if (!gone) await read(opened);
				if (gone) return;
				// Each upload, refusal or discard changes what is pending.
				const reload = () => void read(opened);
				const stops = [opened.outbox.status.subscribe(reload), rideSession(opened).recorder.state.subscribe(reload)];
				// Nothing tells this tab that another one began or ended a ride: it asks.
				const watch = setInterval(async () => {
					if ((await heldElsewhere(opened)) !== held) reload();
				}, 1000);
				unsubscribe = () => {
					clearInterval(watch);
					stops.forEach((stop) => stop());
				};
			},
			() => undefined
		);
		return () => {
			gone = true;
			unsubscribe?.();
		};
	});

	/** Runs `fn` on a ride no tab records: one left open is locked meanwhile, so that no tab, this one too, resumes it. */
	async function change(opened: Offline, row: RideRow, fn: () => Promise<void>) {
		const open = rideSession(opened).openRide();
		// The list was drawn before the ride went on by itself on this page.
		if (open === row.id) return read(opened);
		const guard = row.state !== 'finished' && open === undefined;
		mine = guard ? rideLock(opened.identity.userId) : undefined;
		if (mine && !(await mine.take())) return read(opened);
		try {
			await fn();
		} finally {
			mine?.release();
		}
		await read(opened);
	}

	async function sendAgain(row: RideRow) {
		if (!o || busy) return;
		const { store, outbox } = o;
		busy = true;
		failure = undefined;
		try {
			await change(o, row, () => resend(store, row.id));
			void outbox.kick();
		} catch {
			failure = FAILED;
		} finally {
			busy = false;
		}
	}

	async function deleteChosen() {
		const row = deleting;
		if (!o || !row || busy) return;
		const { store } = o;
		busy = true;
		failure = undefined;
		try {
			await change(o, row, () => deleteRide(store, row.id));
		} catch {
			failure = FAILED;
		} finally {
			busy = false;
			deleting = undefined;
			askDelete = false;
		}
	}

	const title = (ride: { name: string; kind: RideKind; startedAt: number }) =>
		`${ride.name || kindWord(ride.kind)}, ${when(ride.startedAt, Date.now(), deviceZone())}`;
	function figures(summary: RideSummary | undefined): string {
		if (!summary) return '';
		const parts = [formatDuration(summary.elapsedS)];
		if (summary.hasDistance) parts.unshift(formatDistance(summary.distanceM, units));
		return parts.join(' · ');
	}
	const stateWord = (row: RideRow) =>
		row.state === 'recording' ? 'Recording' : row.state === 'paused' ? 'Paused' : 'Finished';
</script>

<svelte:head>
	<title>On this phone · {appName}</title>
</svelte:head>

<Page.Root>
	<PageHeader title="On this phone" />
	{#if failure}
		<Alert.Root variant="destructive">
			<Alert.Description>{failure}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if !ready}
		<Spinner />
	{:else if failure === NOT_READ && pending.length === 0 && done.length === 0}
		<!-- Whether there are any is not known. -->
	{:else if pending.length === 0 && done.length === 0}
		<EmptyState title="No rides on this phone yet">
			<Button href="/ride">Start a ride</Button>
		</EmptyState>
	{:else}
		<Page.Main>
			<section aria-labelledby="pending" class="grid gap-3">
				<h2 id="pending" class="text-(length:--font-size-section) font-(--heading-weight)">Waiting to upload</h2>
				{#if pending.length === 0}
					<p class="text-muted-foreground">Every ride on this phone is uploaded.</p>
				{:else}
					<ul class="grid gap-2">
						{#each pending as { row, failed, open, elsewhere } (row.id)}
							<li>
								<Card.Root tier="summary">
									<Card.Header>
										<Card.Title level={3}>{title(row)}</Card.Title>
										<Card.Description>
											{failed ? 'Not uploaded' : 'On this phone only'} · {stateWord(row)}
											{#if row.summary !== undefined}
												· {figures(fromJson(RideSummarySchema, row.summary, { ignoreUnknownFields: true }))}
											{/if}
										</Card.Description>
									</Card.Header>
									{#if failed && open}
										<Card.Content>
											<a href="/ride" class="inline-flex min-h-11 items-center font-semibold underline">Finish this ride first</a>
										</Card.Content>
									{:else if failed && elsewhere}
										<Card.Content>{ELSEWHERE}</Card.Content>
									{:else if failed}
										<Card.Footer>
											<FormActions class="w-full">
												<Button variant="outline" disabled={busy} onclick={() => sendAgain(row)}>Send again</Button>
												<Button
													variant="outline"
													disabled={busy}
													onclick={() => {
														deleting = row;
														askDelete = true;
													}}
												>
													Delete from this phone
												</Button>
											</FormActions>
										</Card.Footer>
									{/if}
								</Card.Root>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</Page.Main>
		<Page.Aside>
			<section aria-labelledby="recent" class="grid gap-3">
				<h2 id="recent" class="text-(length:--font-size-section) font-(--heading-weight)">Recent rides</h2>
				{#if done.length === 0}
					<p class="text-muted-foreground">No uploaded rides on this phone yet.</p>
				{:else}
					<ul class="grid gap-2">
						{#each done as ride (ride.id)}
							<li>
								<a
									href="/history/{ride.id}"
									class="block min-h-14 rounded-(--radius-card-summary) border bg-card px-3.5 py-2.5 text-card-foreground hover:bg-accent"
								>
									<h3 class="font-(--control-weight)">{title(ride)}</h3>
									<p class="text-muted-foreground text-sm">{figures(ride.summary)}</p>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</Page.Aside>
	{/if}
</Page.Root>

<AlertDialog.Root bind:open={askDelete}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this ride from this phone?</AlertDialog.Title>
			<AlertDialog.Description>
				It was not uploaded, so it is gone for good: nothing of it is on your account.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<Button variant="destructive" disabled={busy} onclick={deleteChosen}>Delete from this phone</Button>
			<AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
