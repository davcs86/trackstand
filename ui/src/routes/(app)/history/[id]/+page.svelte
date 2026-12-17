<script lang="ts">
	import { enhance } from '$app/forms';
	import { AlertDialog, Alert, Button, Card, Field, Input, PageHeader } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../../lib/app.js';
	import Chart from '../../../../lib/components/Chart.svelte';
	import TrackMap from '../../../../lib/components/TrackMap.svelte';
	import { RideKind } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
	import { kindWord, whenUtc } from '../../../../lib/ride/history.js';
	import { formatDistance, formatDuration, formatSpeed } from '../../../../lib/ride/units.js';

	let { data, form } = $props();

	const title = $derived(data.name || kindWord(data.kind));
	const units = $derived(data.units);
	const answer = $derived(form?.action === 'rename' ? form : undefined);
	const confirming = $derived(form?.action === 'delete' && form.confirm === true);
	let asking = $state(false);

	// Display units: km/h or mph, from the metres per second the charts carry.
	const speedUnit = $derived(units === 'imperial' ? 'mph' : 'km/h');
	const toDisplay = (v: number) => (units === 'imperial' ? (v * 3600) / 1609.344 : v * 3.6);

	const figures = $derived.by(() => {
		const s = data.summary;
		if (!s) return [];
		const rows: [string, string][] = [];
		if (s.hasDistance) rows.push(['Distance', formatDistance(s.distanceM, units)]);
		rows.push(['Time', formatDuration(s.elapsedS)], ['Moving time', formatDuration(s.movingS)]);
		if (s.hasDistance) rows.push(['Average speed', formatSpeed(s.avgSpeed, units)], ['Top speed', formatSpeed(s.maxSpeed, units)]);
		if (s.hasHr) rows.push(['Heart rate', `${s.avgHr} avg, ${s.maxHr} max bpm`]);
		if (s.hasCadence) rows.push(['Cadence', `${s.avgCadence} avg, ${s.maxCadence} max rpm`]);
		if (s.hasPower) rows.push(['Power', `${s.avgPower} avg, ${s.maxPower} max W`], ['Energy', `${Math.round(s.energyKj)} kJ`]);
		if (s.hasAscent) rows.push(['Ascent', units === 'imperial' ? `${Math.round(s.ascentM * 3.28084)} ft` : `${Math.round(s.ascentM)} m`]);
		return rows;
	});

	// A chart is drawn only for a metric the ride has.
	const charts = $derived(
		[
			{ title: 'Speed', unit: speedUnit, decimals: 1, value: (p: (typeof data.chart)[number]) => (p.speed === undefined ? undefined : toDisplay(p.speed)) },
			{ title: 'Heart rate', unit: 'bpm', decimals: 0, value: (p: (typeof data.chart)[number]) => p.hr },
			{ title: 'Cadence', unit: 'rpm', decimals: 0, value: (p: (typeof data.chart)[number]) => p.cadence },
			{ title: 'Power', unit: 'W', decimals: 0, value: (p: (typeof data.chart)[number]) => p.power }
		]
			.map((c) => ({ ...c, points: data.chart.map((p) => ({ t: p.t, v: c.value(p) })) }))
			.filter((c) => c.points.some((p) => p.v !== undefined))
	);
</script>

<svelte:head><title>{title} · {appName}</title></svelte:head>

<PageHeader
	{title}
	description="{kindWord(data.kind)}, {whenUtc(data.startedAt)}"
	back={{ href: '/history', label: 'History' }}
/>

<div class="grid gap-4.5 xl:mx-auto xl:w-[920px] xl:grid-cols-[448px_448px] xl:gap-x-6">
	<div class="contents xl:flex xl:flex-col xl:gap-4.5">
		{#if data.recording || !data.summary}
			<Alert.Root>
				<Alert.Description>This ride is not finished, or its last part has not been uploaded yet.</Alert.Description>
			</Alert.Root>
		{:else}
			<Card.Root tier="summary">
				<Card.Header><Card.Title level={2}>Summary</Card.Title></Card.Header>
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
			</Card.Root>
		{/if}

		{#if data.kind === RideKind.ROUTE && data.track.length > 0}
			<Card.Root tier="summary">
				<Card.Header><Card.Title level={2}>Track</Card.Title></Card.Header>
				<Card.Content><TrackMap points={data.track} {units} tileUrl={data.tileUrl} /></Card.Content>
			</Card.Root>
		{/if}

		<Card.Root tier="summary">
			<Card.Header><Card.Title level={2}>Name</Card.Title></Card.Header>
			<Card.Content class="flex flex-col gap-3.5">
				{#if answer?.renamed}
					<Alert.Root><Alert.Description>Renamed.</Alert.Description></Alert.Root>
				{/if}
				<form method="POST" action="?/rename" class="flex flex-col gap-3.5" novalidate use:enhance>
					<Field label="Name" error={answer?.errors?.name}>
						{#snippet children(control)}
							<Input {...control} name="name" autocomplete="off" value={answer?.name ?? data.name} />
						{/snippet}
					</Field>
					<div class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
						<Button type="submit" variant="outline">Rename</Button>
					</div>
				</form>
			</Card.Content>
		</Card.Root>

		{#if confirming}
			<Card.Root class="max-w-md" role="group" aria-labelledby="confirm-delete">
				<Card.Header>
					<Card.Title id="confirm-delete">Delete this ride?</Card.Title>
					<Card.Description>The ride, its readings and its share links are removed. This cannot be undone.</Card.Description>
				</Card.Header>
				<Card.Content>
					<form method="POST" action="?/delete" class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
						<input type="hidden" name="confirmed" value="yes" />
						<Button type="submit" variant="destructive">Delete</Button>
						<Button href="?" variant="outline">Cancel</Button>
					</form>
				</Card.Content>
			</Card.Root>
		{:else}
			<!-- Without JavaScript this posts and comes back asking; with it, the dialog below asks first. -->
			<form
				method="POST"
				action="?/delete"
				onsubmit={(e) => {
					e.preventDefault();
					asking = true;
				}}
			>
				<Button type="submit" variant="outline">Delete</Button>
			</form>
		{/if}
	</div>

	<div class="contents xl:flex xl:flex-col xl:gap-4.5">
		{#each charts as chart (chart.title)}
			<Chart title={chart.title} unit={chart.unit} points={chart.points} decimals={chart.decimals} />
		{/each}
	</div>
</div>

<AlertDialog.Root bind:open={asking}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this ride?</AlertDialog.Title>
			<AlertDialog.Description>
				The ride, its readings and its share links are removed. This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<form method="POST" action="?/delete" use:enhance>
				<input type="hidden" name="confirmed" value="yes" />
				<Button type="submit" variant="destructive">Delete</Button>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
