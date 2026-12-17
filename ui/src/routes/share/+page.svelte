<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { untrack } from 'svelte';
	import { Alert, Card, PageHeader } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../lib/app.js';
	import TrackMap from '../../lib/components/TrackMap.svelte';
	import { kindWord } from '../../lib/ride/history.js';
	import { formatDistance, formatDuration, formatSpeed } from '../../lib/ride/units.js';

	// A ride in progress as its link shows it (design § 9): the rider's name, the latest figures, and with location the
	// visible stretch of the track. It refreshes every 5 s by this script, and every 15 s by the <noscript> meta refresh
	// without it. The server renders times in UTC; once the script runs they are the viewer's own.
	let { data } = $props();

	const REFETCH_MS = 5_000;
	const NO_SIGNAL_MS = 30_000;

	// The server's clock until the script runs, so the first render matches the server's.
	let now = $state(untrack(() => data.renderedAt));
	let timeZone = $state<string | undefined>('UTC');

	$effect(() => {
		now = Date.now();
		timeZone = undefined;
		const tick = setInterval(() => (now = Date.now()), 1000);
		const refetch = setInterval(() => void invalidateAll(), REFETCH_MS);
		return () => {
			clearInterval(tick);
			clearInterval(refetch);
		};
	});

	const s = $derived(data.snapshot);
	const age = $derived(data.snapshotAt === undefined ? undefined : Math.max(0, now - data.snapshotAt));
	const silent = $derived(!data.finished && age !== undefined && age > NO_SIGNAL_MS);
	const hhmm = (ms: number) =>
		new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(ms);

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
	<title>{data.riderName}'s ride · {appName}</title>
	<noscript><meta http-equiv="refresh" content={String(data.refreshS)} /></noscript>
</svelte:head>

<main class="mx-auto grid max-w-[448px] gap-4.5 p-4">
	<PageHeader title="{data.riderName}'s ride" description="{kindWord(data.kind)}, shared while it is ridden" />

	{#if data.finished}
		<Alert.Root>
			<Alert.Description>The ride has finished.</Alert.Description>
		</Alert.Root>
	{:else if silent && data.snapshotAt !== undefined}
		<Alert.Root>
			<Alert.Description>No signal from the rider since {hhmm(data.snapshotAt)}</Alert.Description>
		</Alert.Root>
	{/if}

	<Card.Root tier="summary">
		<Card.Header>
			<Card.Title level={2}>Now</Card.Title>
			<Card.Description>
				{#if age === undefined}
					Waiting for the rider's first figures
				{:else}
					updated {Math.round(age / 1000)} seconds ago
				{/if}
			</Card.Description>
		</Card.Header>
		{#if figures.length > 0}
			<Card.Content>
				<dl class="grid grid-cols-2 gap-3">
					{#each figures as [label, value] (label)}
						<div class="grid gap-1">
							<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{label}</dt>
							<dd class="font-(--heading-weight) tabular-nums">{value}</dd>
						</div>
					{/each}
				</dl>
			</Card.Content>
		{/if}
	</Card.Root>

	{#if data.withLocation}
		<section aria-labelledby="track" class="grid gap-2">
			<h2 id="track" class="text-(length:--font-size-section) font-(--heading-weight)">Track</h2>
			{#if data.track.length > 0}
				<TrackMap points={data.track} tileUrl={data.tileUrl} rider />
			{:else}
				<p>No part of the track can be shown yet: its start and its end are hidden.</p>
			{/if}
		</section>
	{/if}
</main>
