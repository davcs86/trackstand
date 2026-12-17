<script lang="ts">
	import { create, fromJson, toJson, type JsonValue } from '@bufbuild/protobuf';
	import { timestampMs } from '@bufbuild/protobuf/wkt';
	import { AlertDialog, Alert, Button, Card, PageHeader, Spinner } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { Units } from '../../../lib/gen/trackstand/v1/profile_pb.js';
	import {
		ListRidesResponseSchema,
		RideKind,
		RideSummarySchema,
		type RideSummary
	} from '../../../lib/gen/trackstand/v1/rides_pb.js';
	import { offline, type Offline } from '../../../lib/offline/client.js';
	import { isUploaded, pruneFinished, resend, sampleRange, type RideRow, type SampleRow } from '../../../lib/ride/chunks.js';
	import { keptProfile } from '../../../lib/ride/profile-sync.js';
	import { rideSession } from '../../../lib/ride/session.js';
	import { sharesOf } from '../../../lib/ride/shares.js';
	import { formatDistance, formatDuration, type Units as UnitName } from '../../../lib/ride/units.js';

	// What this phone holds (design § 6): rides not uploaded yet, with "Send again" and "Delete from this phone" once
	// the server refused or keeps failing one, and the last 20 finished summaries, refreshed from the server online.
	const SHOWN = 20;
	const STORAGE = "Couldn't save. This device's storage is not available to this app.";

	/** open: the ride this page's recorder is recording or paused, which is finished before it is resent or deleted. */
	type Pending = { row: RideRow; failed: boolean; open: boolean };
	type Done = { id: string; kind: RideKind; startedAt: number; summary?: RideSummary };

	let o = $state<Offline>();
	let ready = $state(false);
	let pending = $state<Pending[]>([]);
	let done = $state<Done[]>([]);
	let units = $state<UnitName>('metric');
	let busy = $state(false);
	let failure = $state<string>();
	let deleting = $state<RideRow>();
	let askDelete = $state(false);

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
		const held = new Set((await opened.store.list<RideRow>('rides')).map((r) => r.id));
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
		if (rows.length === 0) return;
		await opened.store.write((tx) => rows.forEach((r) => tx.put('rides', r)));
		await pruneFinished(opened.store, SHOWN);
	}

	async function load(opened: Offline): Promise<void> {
		const rows = (await opened.store.list<RideRow>('rides')).sort((a, b) => b.startedAt - a.startedAt);
		const open = rideSession(opened.store).openRide();
		const nextPending: Pending[] = [];
		const nextDone: Done[] = [];
		for (const row of rows) {
			if (await isUploaded(opened.store, row)) {
				nextDone.push({
					id: row.id,
					kind: row.kind,
					startedAt: row.startedAt,
					summary: row.summary === undefined ? undefined : fromJson(RideSummarySchema, row.summary, { ignoreUnknownFields: true })
				});
				continue;
			}
			const failed = (await opened.store.entries({ group: row.id, states: ['refused', 'stuck'] })).length > 0;
			nextPending.push({ row, failed, open: row.id === open });
		}
		pending = nextPending;
		done = nextDone.slice(0, SHOWN);
	}

	$effect(() => {
		let gone = false;
		let unsubscribe: (() => void) | undefined;
		offline().then(
			async (opened) => {
				if (gone || 'reason' in opened) return;
				o = opened;
				try {
					const kept = await keptProfile(opened.store);
					units = kept?.profile.units === Units.IMPERIAL ? 'imperial' : 'metric';
					await load(opened);
					ready = true;
					await refreshFromServer(opened);
					if (!gone) await load(opened);
				} catch {
					failure = STORAGE;
					ready = true;
				}
				if (gone) return;
				// Each upload, refusal or discard changes what is pending.
				const reload = () => void load(opened).catch(() => undefined);
				const stops = [opened.outbox.status.subscribe(reload), rideSession(opened.store).recorder.state.subscribe(reload)];
				unsubscribe = () => stops.forEach((stop) => stop());
			},
			() => undefined
		);
		return () => {
			gone = true;
			unsubscribe?.();
		};
	});

	async function sendAgain(row: RideRow) {
		if (!o || busy) return;
		busy = true;
		failure = undefined;
		try {
			await resend(o.store, row.id);
			await load(o);
			void o.outbox.kick();
		} catch {
			failure = STORAGE;
		} finally {
			busy = false;
		}
	}

	async function deleteRide() {
		const row = deleting;
		if (!o || !row || busy) return;
		busy = true;
		failure = undefined;
		try {
			const samples = await o.store.list<SampleRow>('samples', { range: sampleRange(row.id) });
			const shares = await sharesOf(o.store, row.id);
			await o.store.discard({ group: row.id });
			await o.store.write((tx) => {
				for (const s of samples) tx.delete('samples', [s.rideId, s.i]);
				for (const s of shares) tx.delete('shares', s.id);
				tx.delete('rides', row.id);
			});
			await load(o);
		} catch {
			failure = STORAGE;
		} finally {
			busy = false;
			deleting = undefined;
			askDelete = false;
		}
	}

	const kindWord = (k: RideKind) => (k === RideKind.ROUTE ? 'Route ride' : 'Static ride');
	const when = (ms: number) => new Date(ms).toLocaleString();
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

<PageHeader title="On this phone" />

<div class="grid gap-6">
	{#if failure}
		<Alert.Root variant="destructive">
			<Alert.Description>{failure}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if !ready}
		<Spinner />
	{:else}
		<section aria-labelledby="pending" class="grid gap-3">
			<h2 id="pending" class="text-(length:--font-size-section) font-(--heading-weight)">Waiting to upload</h2>
			{#if pending.length === 0}
				<p class="text-muted-foreground">Every ride on this phone is uploaded.</p>
			{:else}
				<ul class="grid gap-2">
					{#each pending as { row, failed, open } (row.id)}
						<li>
							<Card.Root tier="summary">
								<Card.Header>
									<Card.Title level={3}>{kindWord(row.kind)}, {when(row.startedAt)}</Card.Title>
									<Card.Description>
										{failed ? 'Not uploaded' : 'On this phone only'} · {stateWord(row)}
										{#if row.summary !== undefined}
											· {figures(fromJson(RideSummarySchema, row.summary, { ignoreUnknownFields: true }))}
										{/if}
									</Card.Description>
								</Card.Header>
								{#if failed && open}
									<Card.Content>Finish the ride first.</Card.Content>
								{:else if failed}
									<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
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
									</Card.Footer>
								{/if}
							</Card.Root>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section aria-labelledby="recent" class="grid gap-3">
			<h2 id="recent" class="text-(length:--font-size-section) font-(--heading-weight)">Recent rides</h2>
			{#if done.length === 0}
				<p class="text-muted-foreground">No uploaded rides on this phone yet.</p>
			{:else}
				<ul class="grid gap-2">
					{#each done as ride (ride.id)}
						<li>
							<Card.Root tier="item">
								<Card.Header>
									<Card.Title level={3}>{kindWord(ride.kind)}, {when(ride.startedAt)}</Card.Title>
									<Card.Description>{figures(ride.summary)}</Card.Description>
								</Card.Header>
							</Card.Root>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>

<AlertDialog.Root bind:open={askDelete}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this ride from this phone?</AlertDialog.Title>
			<AlertDialog.Description>
				It was not uploaded, so it is gone for good: nothing of it is on your account.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
			<Button variant="destructive" disabled={busy} onclick={deleteRide}>Delete from this phone</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
