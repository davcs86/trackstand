<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { untrack } from 'svelte';
	import { Alert, Card, clock, PageHeader, readerZone, zoneLine } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../lib/app.js';
	import TrackMap from '../../lib/components/TrackMap.svelte';
	import { kindWord } from '../../lib/ride/history.js';
	import { formatDistance, formatDuration, formatSpeed } from '../../lib/ride/units.js';
	import { updatedAgo } from '../../lib/ride/when.js';

	// A ride in progress as its link shows it (design § 9): the rider's name, the latest figures, and with location the
	// visible stretch of the track. It refreshes every 5 s by this script, and every 15 s by the <noscript> meta refresh
	// without it. A refresh that fails keeps what is shown and the next one tries again; only a link that has ended
	// (404) turns the page into the 404 page. Ages are measured on the server's clock (an offset taken at each read), and
	// "No signal" only from an answer, so neither a viewer's wrong clock nor their lost connection can fake it. The
	// server renders times in UTC, and one line says so without the script; with it they are in the viewer's zone.
	let { data } = $props();

	const REFETCH_MS = 5_000;
	const NO_SIGNAL_MS = 30_000;
	// One refresh lost on the way is not worth a sentence.
	const FAILED_REFRESHES = 2;

	let view = $state(untrack(() => data));
	// Server time minus the viewer's clock; 0 until the script runs, so the first render matches the server's.
	let skew = $state(0);
	let now = $state(untrack(() => data.renderedAt));
	const zone = readerZone();
	let offline = $state(false);
	let failed = $state(0);

	// A new load (a navigation, or the 404 check below) replaces what the refresh kept.
	$effect(() => {
		view = data;
		skew = data.renderedAt - Date.now();
		failed = 0;
	});

	let asking = false;
	async function refresh() {
		if (asking || navigator.onLine === false) return;
		asking = true;
		try {
			const res = await fetch(location.pathname + location.search, { headers: { accept: 'application/json' }, cache: 'no-store' });
			if (res.status === 404) await invalidateAll();
			else if (res.ok) {
				const next = (await res.json()) as Omit<typeof data, 'refreshS'>;
				view = { ...next, refreshS: view.refreshS };
				skew = next.renderedAt - Date.now();
				failed = 0;
			} else failed++;
		} catch {
			// No answer: keep what is shown; the next refresh tries again.
			failed++;
		} finally {
			asking = false;
		}
	}

	$effect(() => {
		now = Date.now();
		offline = navigator.onLine === false;
		const tick = setInterval(() => (now = Date.now()), 1000);
		const refetch = setInterval(() => void refresh(), REFETCH_MS);
		return () => {
			clearInterval(tick);
			clearInterval(refetch);
		};
	});

	const s = $derived(view.snapshot);
	const age = $derived(view.snapshotAt === undefined ? undefined : Math.max(0, now + skew - view.snapshotAt));
	const silent = $derived(view.snapshotAt !== undefined && view.renderedAt - view.snapshotAt > NO_SIGNAL_MS);
	const paused = $derived(view.finished ? undefined : view.pausedSince);
	const hhmm = (ms: number) => clock(ms, zone.current ?? 'UTC');

	const from = $derived(view.snapshotAt === undefined ? '' : `These figures are from ${hhmm(view.snapshotAt)}.`);
	// One notice: what the viewer's own connection does comes before what the rider's did.
	const notice = $derived.by(() => {
		if (view.finished) return 'The ride has finished.';
		if (offline) return `You are offline. ${from}`;
		if (failed >= FAILED_REFRESHES) return `${from} The page could not be refreshed and tries again.`;
		if (paused && view.snapshotAt !== undefined)
			return `Paused since ${hhmm(paused)}${silent ? `. Last heard from at ${hhmm(view.snapshotAt)}.` : ''}`;
		if (silent && view.snapshotAt !== undefined) return `No signal from the rider since ${hhmm(view.snapshotAt)}`;
		return undefined;
	});
	const finishedAt = $derived(view.finishedAt === undefined ? '' : ` ${hhmm(view.finishedAt)}`);
	// Of a finished ride the header has the time, of any other the notice.
	const timed = $derived(view.finished ? finishedAt !== '' : notice !== undefined);

	const figures = $derived.by(() => {
		if (!s) return [];
		const rows: [string, string][] = [['Ride time', formatDuration(s.rideTimeS)]];
		if (s.distanceM !== undefined) rows.push(['Distance', formatDistance(s.distanceM, 'metric')]);
		if (s.speed !== undefined) rows.push(['Speed', formatSpeed(s.speed, 'metric')]);
		if (s.hr !== undefined) rows.push(['Heart rate', `${s.hr} bpm`]);
		if (s.cadence !== undefined) rows.push(['Cadence', `${s.cadence} rpm`]);
		if (s.power !== undefined) rows.push(['Power', `${s.power} W`]);
		return rows;
	});
</script>

<svelte:head>
	<title>{view.riderName}’s ride · {appName}</title>
	<noscript><meta http-equiv="refresh" content={String(data.refreshS)} /></noscript>
</svelte:head>

<svelte:window
	onoffline={() => (offline = true)}
	ononline={() => {
		offline = false;
		void refresh();
	}}
/>

<main class="mx-auto grid max-w-[448px] gap-4.5 p-4">
	<PageHeader
		title="{view.riderName}’s ride"
		description="{kindWord(view.kind)}, {view.finished ? `finished${finishedAt}` : 'shared while it is ridden'}"
	/>

	{#if notice}
		<Alert.Root>
			<Alert.Description>{notice}</Alert.Description>
		</Alert.Root>
	{/if}
	{#if timed}
		<noscript><p class="text-(length:--font-size-secondary) text-muted-foreground">{zoneLine('UTC', zone.current)}</p></noscript>
	{/if}

	<Card.Root tier="summary">
		<Card.Header>
			<Card.Title level={2}>{view.finished ? 'Ride' : paused || silent ? 'Last figures' : 'Now'}</Card.Title>
			{#if !view.finished}
				<Card.Description>
					{age === undefined ? 'Waiting for the rider’s first figures' : updatedAgo(age)}
				</Card.Description>
			{/if}
		</Card.Header>
		{#if figures.length > 0}
			<Card.Content class="grid gap-3">
				<dl class="grid grid-cols-2 gap-3">
					{#each figures as [label, value] (label)}
						<div class="grid gap-1">
							<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{label}</dt>
							<dd class="font-(--heading-weight) tabular-nums">{value}</dd>
						</div>
					{/each}
				</dl>
				{#if view.withLocation && s?.distanceM !== undefined}
					<p class="text-(length:--font-size-secondary) text-muted-foreground">The distance is that of the line shown.</p>
				{/if}
			</Card.Content>
		{/if}
	</Card.Root>

	{#if view.withLocation}
		<section aria-labelledby="track" class="grid gap-2">
			<h2 id="track" class="text-(length:--font-size-section) font-(--heading-weight)">Track</h2>
			{#if view.track.length > 0}
				<TrackMap points={view.track} tileUrl={view.tileUrl} of={view.finished ? 'finished' : 'rider'} />
			{:else if view.noTrack === 'no position yet'}
				<p>No position yet. The track appears once the phone has one.</p>
			{:else if view.noTrack === 'no fix'}
				<p>This ride has no track.</p>
			{:else if view.noTrack === 'hidden'}
				<p>No part of the track can be shown: its start and its end are hidden.</p>
			{:else}
				<p>No part of the track can be shown yet: its start and its end are hidden.</p>
			{/if}
		</section>
	{/if}
</main>
