<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { AlertDialog, Alert, Button, Card, PageHeader } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../../lib/app.js';
	import Chart from '../../../../lib/components/Chart.svelte';
	import TrackMap from '../../../../lib/components/TrackMap.svelte';
	import { RideKind } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
	import { kindWord } from '../../../../lib/ride/history.js';
	import { tellLate } from '../../../../lib/ride/late-answer.js';
	import RideFigures from '../../../../lib/ride/RideFigures.svelte';
	import { when } from '../../../../lib/ride/when.js';

	let { data, form } = $props();

	const title = $derived(data.name || kindWord(data.kind));
	const units = $derived(data.units);
	const confirming = $derived(form?.action === 'delete' && form.confirm === true);
	let asking = $state(false);
	// On this page still, the dialog closed or not, the answer leads to History: the ride is gone.
	const submitDelete: SubmitFunction =
		({ action }) =>
		(done) =>
			location.pathname === action.pathname
				? done.update()
				: tellLate(done.result, { saved: 'Ride deleted', notSaved: 'Ride not deleted.' });

	// Display units: km/h or mph, from the metres per second the charts carry.
	const speedUnit = $derived(units === 'imperial' ? 'mph' : 'km/h');
	const toDisplay = (v: number) => (units === 'imperial' ? (v * 3600) / 1609.344 : v * 3.6);

	// A chart is drawn only for a metric the ride has. Its average and highest are the summary's: the drawn points are
	// thinned, and would give others.
	type Point = (typeof data.chart)[number];
	const charts = $derived.by(() => {
		const s = data.summary;
		return [
			{
				title: 'Speed',
				unit: speedUnit,
				decimals: 1,
				value: (p: Point) => (p.speed === undefined ? undefined : toDisplay(p.speed)),
				figures: s?.hasDistance ? { average: toDisplay(s.avgSpeed), highest: toDisplay(s.maxSpeed), moving: true } : undefined
			},
			{
				title: 'Heart rate',
				unit: 'bpm',
				decimals: 0,
				value: (p: Point) => p.hr,
				figures: s?.hasHr ? { average: s.avgHr, highest: s.maxHr } : undefined
			},
			{
				title: 'Cadence',
				unit: 'rpm',
				decimals: 0,
				value: (p: Point) => p.cadence,
				figures: s?.hasCadence ? { average: s.avgCadence, highest: s.maxCadence } : undefined
			},
			{
				title: 'Power',
				unit: 'W',
				decimals: 0,
				value: (p: Point) => p.power,
				figures: s?.hasPower ? { average: s.avgPower, highest: s.maxPower } : undefined
			}
		]
			.map((c) => ({ ...c, points: data.chart.map((p) => ({ t: p.t, v: c.value(p) })) }))
			.filter((c) => c.points.some((p) => p.v !== undefined));
	});
</script>

<svelte:head><title>{title} · {appName}</title></svelte:head>

<PageHeader
	{title}
	description="{kindWord(data.kind)}, {when(data.startedAt, 'UTC')}"
	back={{ href: '/history', label: 'History' }}
>
	{#snippet actions()}
		<Button href="/history/{data.id}/rename" variant="outline" data-drawer="Rename ride" data-drawer-focus="name">Rename</Button>
	{/snippet}
</PageHeader>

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
					<RideFigures summary={data.summary} {units} />
				</Card.Content>
			</Card.Root>
		{/if}

		{#if data.kind === RideKind.ROUTE && data.track.length > 0}
			<Card.Root tier="summary">
				<Card.Header><Card.Title level={2}>Track</Card.Title></Card.Header>
				<Card.Content><TrackMap points={data.track} {units} tileUrl={data.tileUrl} /></Card.Content>
			</Card.Root>
		{/if}
	</div>

	<div class="contents xl:flex xl:flex-col xl:gap-4.5">
		{#each charts as chart (chart.title)}
			<Chart title={chart.title} unit={chart.unit} points={chart.points} decimals={chart.decimals} figures={chart.figures} />
		{/each}
	</div>

	<div class="xl:col-span-2">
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
				action="?/delete#confirm-delete"
				onsubmit={(e) => {
					e.preventDefault();
					asking = true;
				}}
			>
				<Button type="submit" variant="outline">Delete</Button>
			</form>
		{/if}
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
			<form method="POST" action="?/delete" class="contents" use:enhance={submitDelete}>
				<input type="hidden" name="confirmed" value="yes" />
				<Button type="submit" variant="destructive">Delete</Button>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
