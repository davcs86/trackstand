<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { Alert, AlertDialog, Button, Card, FormActions, once, Page, PageHeader, readerZone, saveFailure, stillAt, Table, toast, when, zoneLine } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../../lib/app.js';
	import Chart from '../../../../lib/components/Chart.svelte';
	import TrackMap from '../../../../lib/components/TrackMap.svelte';
	import { RideKind } from '../../../../lib/gen/trackstand/v1/rides_pb.js';
	import { kindWord } from '../../../../lib/ride/history.js';
	import RideFigures from '../../../../lib/ride/RideFigures.svelte';
	import SaveProblem from '../../../../lib/ride/SaveProblem.svelte';
	import { formatDuration } from '../../../../lib/ride/units.js';
	import type { Told } from '../../../../lib/ride/told.js';

	let { data, form } = $props();

	const title = $derived(data.name || kindWord(data.kind));
	const units = $derived(data.units);
	const confirming = $derived(form?.action === 'delete' && form.confirm === true);
	let asking = $state(false);
	let failure = $state.raw<Told>();
	// The server does not know the rider's time zone: it draws UTC, and one line says so without JavaScript; the
	// page then draws the rider's own.
	const zone = readerZone();
	const started = $derived(`${kindWord(data.kind)}, ${when(data.startedAt, Date.now(), zone.current ?? 'UTC')}`);
	const name = $derived(data.name || started);

	const submitDelete = once(() => {
		const online = navigator.onLine;
		const here = stillAt();
		const deleted = `Ride deleted: ${name}`;
		failure = undefined;
		return async ({ result, update }) => {
			const failed = saveFailure(result, online);
			// Nothing is loaded again: the page of a deleted ride is a 404, and a second Delete of it counts as done.
			if (failed) {
				const told = failed.outcome === 'no-answer' ? { ...failed, sentence: 'Delete again to be sure.' } : failed;
				if (asking) failure = told;
				else toast.failure(told);
			} else {
				toast(deleted);
				if (await here()) await goto('/history');
				else await update();
			}
		};
	});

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

<Page.Root>
	<PageHeader
		{title}
		description={started}
		back={{ href: '/history', label: 'History' }}
	>
		{#snippet actions()}
			<Button href="/history/{data.id}/rename" variant="outline" data-drawer="Rename ride" data-drawer-focus="name">Rename</Button>
		{/snippet}
	</PageHeader>

	<Page.Main>
		<noscript><p class="text-(length:--font-size-secondary) text-muted-foreground">{zoneLine('UTC', zone.current)}</p></noscript>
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

		{#if data.zones.length > 0}
			<Card.Root tier="summary">
				<Card.Header>
					<Card.Title level={2}>Time in heart-rate zones</Card.Title>
					<Card.Description>
						From the zones in your <a href="/settings" class="font-semibold underline">settings</a> when you rode. Seconds below zone 1 or
						without a heart rate are left out.
					</Card.Description>
				</Card.Header>
				<Card.Content>
					<Table.Root label="Time in heart-rate zones">
						<Table.Header>
							<Table.Row>
								<Table.Head class="px-1.5 first:pl-0">Zone</Table.Head>
								<Table.Head class="px-1.5 last:pr-0">Time</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.zones as z (z.zone)}
								<Table.Row>
									<Table.Head scope="row" class="px-1.5 py-2.5 whitespace-normal first:pl-0">
										<!-- One under the other where text at 200 % leaves no room beside the time. -->
										<span class="flex flex-wrap gap-x-4 tabular-nums"><span>Zone {z.zone}</span> <span class="font-normal">{z.bpm}</span></span>
									</Table.Head>
									<Table.Cell class="px-1.5 tabular-nums last:pr-0">{formatDuration(z.seconds)}</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</Card.Content>
			</Card.Root>
		{/if}

		{#if data.kind === RideKind.ROUTE && data.track.length > 0}
			<Card.Root tier="summary">
				<Card.Header><Card.Title level={2}>Track</Card.Title></Card.Header>
				<Card.Content><TrackMap points={data.track} {units} tileUrl={data.tileUrl} /></Card.Content>
			</Card.Root>
		{/if}
	</Page.Main>

	<Page.Aside>
		{#each charts as chart (chart.title)}
			<Chart title={chart.title} unit={chart.unit} points={chart.points} decimals={chart.decimals} figures={chart.figures} />
		{/each}
	</Page.Aside>

	<div>
		{#if confirming}
			<Card.Root class="max-w-md" role="group" aria-labelledby="confirm-delete">
				<Card.Header>
					<Card.Title id="confirm-delete">Delete this ride?</Card.Title>
					<Card.Description>The ride, its readings and its share links are removed. This cannot be undone.</Card.Description>
				</Card.Header>
				<Card.Content>
					<form method="POST" action="?/delete">
						<input type="hidden" name="confirmed" value="yes" />
						<FormActions>
							<Button type="submit" variant="destructive">Delete</Button>
							<Button href="?" variant="outline">Cancel</Button>
						</FormActions>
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
					failure = undefined;
					asking = true;
				}}
			>
				<Button type="submit" variant="outline">Delete</Button>
			</form>
		{/if}
	</div>
</Page.Root>

<AlertDialog.Root bind:open={asking}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete this ride?</AlertDialog.Title>
			<AlertDialog.Description>
				The ride, its readings and its share links are removed. This cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<form method="POST" action="?/delete" class="grid gap-3.5" use:enhance={submitDelete}>
			<input type="hidden" name="confirmed" value="yes" />
			<SaveProblem told={failure} />
			<AlertDialog.Footer>
				<Button type="submit" variant="destructive">Delete</Button>
				<!-- In a form a button without a type submits it: Cancel would delete the ride. -->
				<AlertDialog.Cancel type="button">Cancel</AlertDialog.Cancel>
			</AlertDialog.Footer>
		</form>
	</AlertDialog.Content>
</AlertDialog.Root>
