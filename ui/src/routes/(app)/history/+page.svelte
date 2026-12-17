<script lang="ts">
	import { Button, Card, PageHeader, Table } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { kindWord, rideCount, whenUtc } from '../../../lib/ride/history.js';
	import { formatDistance, formatDuration } from '../../../lib/ride/units.js';

	let { data } = $props();

	function detail(ride: (typeof data.rides)[number]): string {
		const parts = [whenUtc(ride.startedAt)];
		if (ride.recording || !ride.summary) parts.push('Not finished or not fully uploaded');
		else {
			if (ride.summary.hasDistance) parts.push(formatDistance(ride.summary.distanceM, data.units));
			parts.push(formatDuration(ride.summary.elapsedS));
		}
		return parts.join(' · ');
	}
</script>

<svelte:head><title>History · {appName}</title></svelte:head>

<PageHeader title="History">
	{#snippet actions()}
		<Button href="/rides" variant="outline">On this phone</Button>
	{/snippet}
</PageHeader>

<div class="grid gap-4.5 xl:mx-auto xl:w-[920px] xl:grid-cols-[448px_448px] xl:gap-x-6">
	<div class="contents xl:flex xl:flex-col xl:gap-4.5">
		{#if data.rides.length === 0}
			<Card.Root class="border-dashed">
				<Card.Content>
					<p>{data.first ? 'No rides yet. A ride you record is listed here once it is uploaded.' : 'No older rides.'}</p>
				</Card.Content>
			</Card.Root>
		{:else}
			<section class="grid gap-3" aria-labelledby="rides-title">
				<h2 id="rides-title" class="text-(length:--font-size-title) font-(--heading-weight)">Rides</h2>
				<ul class="grid gap-2">
					{#each data.rides as ride (ride.id)}
						<li>
							<a
								href="/history/{ride.id}"
								class="block min-h-14 rounded-(--radius-card-summary) border bg-card px-3.5 py-2.5 text-card-foreground hover:bg-accent"
							>
								<span class="block font-(--control-weight)">{ride.name || kindWord(ride.kind)}</span>
								<span class="block text-muted-foreground text-sm">
									{detail(ride)}
								</span>
							</a>
						</li>
					{/each}
				</ul>
				<nav class="flex flex-wrap gap-2" aria-label="Pages of rides">
					{#if !data.first}<Button href="/history" variant="outline">Newest rides</Button>{/if}
					{#if data.next}<Button href="/history?after={encodeURIComponent(data.next)}" variant="outline">Older rides</Button>{/if}
				</nav>
			</section>
		{/if}
	</div>
	<div class="contents xl:flex xl:flex-col xl:gap-4.5">
		{#each [{ title: 'By week', rows: data.weeks }, { title: 'By month', rows: data.months }] as group (group.title)}
			{#if group.rows.length > 0}
				<Card.Root tier="summary">
					<Card.Header><Card.Title level={2}>{group.title}</Card.Title></Card.Header>
					<Card.Content>
						<Table.Root label="Totals {group.title.toLowerCase()}">
							<Table.Header>
								<Table.Row>
									<Table.Head>Period</Table.Head>
									<Table.Head>Rides</Table.Head>
									<Table.Head>Distance</Table.Head>
									<Table.Head>Moving</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each group.rows as t (t.period)}
									<Table.Row>
										<Table.Head scope="row">{t.label}</Table.Head>
										<Table.Cell>{rideCount(t.rideCount)}</Table.Cell>
										<Table.Cell>{formatDistance(t.distanceM, data.units)}</Table.Cell>
										<Table.Cell>{formatDuration(t.movingS)}</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</Card.Content>
				</Card.Root>
			{/if}
		{/each}
	</div>
</div>
