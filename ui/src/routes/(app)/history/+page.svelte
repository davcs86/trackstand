<script lang="ts">
	import { Button, Card, Collapsible, EmptyState, Page, PageHeader, readerZone, Table, when, zoneLine } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { kindWord } from '../../../lib/ride/history.js';
	import { formatDistance, formatDuration } from '../../../lib/ride/units.js';
	import WaitingRides from '../../../lib/ride/WaitingRides.svelte';

	let { data } = $props();

	// The server does not know the rider's time zone: it draws UTC, and one line says so without JavaScript; the
	// page then draws the rider's own.
	const zone = readerZone();

	function detail(ride: (typeof data.rides)[number]): string {
		const parts = [when(ride.startedAt, Date.now(), zone.current ?? 'UTC')];
		if (ride.recording || !ride.summary) parts.push('Not finished or not fully uploaded');
		else {
			if (ride.summary.hasDistance) parts.push(formatDistance(ride.summary.distanceM, data.units));
			parts.push(formatDuration(ride.summary.elapsedS));
		}
		return parts.join(' · ');
	}

	const groups = $derived(
		[
			{ title: 'By week', rows: data.weeks },
			{ title: 'By month', rows: data.months }
		].filter((g) => g.rows.length > 0)
	);
</script>

<svelte:head><title>History · {appName}</title></svelte:head>

{#snippet table(group: (typeof groups)[number])}
	<Table.Root label="Totals {group.title.toLowerCase()}">
		<Table.Header>
			<Table.Row>
				<Table.Head class="px-1.5 first:pl-0">Period</Table.Head>
				<Table.Head class="px-1.5">Rides</Table.Head>
				<Table.Head class="px-1.5">Distance</Table.Head>
				<Table.Head class="px-1.5 last:pr-0">Moving</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each group.rows as t (t.period)}
				<Table.Row>
					<Table.Head scope="row" class="px-1.5 whitespace-normal first:pl-0">{t.label}</Table.Head>
					<Table.Cell class="px-1.5 tabular-nums">{t.rideCount}</Table.Cell>
					<Table.Cell class="px-1.5 whitespace-nowrap tabular-nums">{formatDistance(t.distanceM, data.units, 1)}</Table.Cell>
					<Table.Cell class="px-1.5 tabular-nums last:pr-0">{formatDuration(t.movingS)}</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
{/snippet}

<Page.Root>
	<PageHeader title="History" />
	<Page.Main>
		<WaitingRides />
		{#if data.first && data.months.length > 0}
			<!-- One column: the newest totals above the list, and the tables that stand beside it on a wide screen. -->
			<div class="grid grid-cols-[minmax(0,1fr)] gap-3 xl:hidden">
				<dl class="grid grid-cols-2 gap-3">
					{#each data.now as t (t.title)}
						<div class="grid content-start gap-1">
							<dt class="text-(length:--font-size-secondary-sm) text-muted-foreground">{t.title}</dt>
							<dd class="tabular-nums">
								<span class="font-(--heading-weight)">{formatDistance(t.distanceM, data.units, 1)}</span>
								<span class="block text-(length:--font-size-secondary-sm) text-muted-foreground">{formatDuration(t.movingS)}</span>
							</dd>
						</div>
					{/each}
				</dl>
				<p class="text-(length:--font-size-secondary-sm) text-muted-foreground">Weeks and months in UTC</p>
				<Collapsible.Root>
					<Collapsible.Trigger>All totals</Collapsible.Trigger>
					<Collapsible.Content class="grid grid-cols-[minmax(0,1fr)] gap-3 pb-3.5">
						{#each groups as group (group.title)}
							<div>
								<h2 class="font-(--heading-weight)">{group.title}</h2>
								{@render table(group)}
							</div>
						{/each}
					</Collapsible.Content>
				</Collapsible.Root>
			</div>
		{/if}
		{#if data.rides.length === 0}
			{#if data.first}
				<EmptyState title="No rides yet" description="A ride you record is listed here once it is uploaded.">
					<Button href="/ride">Start a ride</Button>
				</EmptyState>
			{:else}
				<EmptyState title="No older rides" />
			{/if}
		{:else}
			<section class="grid grid-cols-[minmax(0,1fr)] gap-3" aria-labelledby="rides-title">
				<h2 id="rides-title" class="text-(length:--font-size-section) font-(--heading-weight)">Rides</h2>
				<noscript><p class="text-(length:--font-size-secondary-sm) text-muted-foreground">{zoneLine('UTC', zone.current)}</p></noscript>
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
	</Page.Main>
	{#if data.first}
		<Page.Aside class="hidden">
			{#each groups as group (group.title)}
				<Card.Root tier="summary">
					<Card.Header>
						<Card.Title level={2}>{group.title}</Card.Title>
						<Card.Description>Weeks and months in UTC</Card.Description>
					</Card.Header>
					<Card.Content>{@render table(group)}</Card.Content>
				</Card.Root>
			{/each}
		</Page.Aside>
	{/if}
</Page.Root>
