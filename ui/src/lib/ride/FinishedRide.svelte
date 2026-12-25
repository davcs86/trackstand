<script lang="ts">
	import { fromJson } from '@bufbuild/protobuf';
	import { Button, Card } from '@hom3lab/tenant-kit-ui';
	import { RideSummarySchema } from '../gen/trackstand/v1/rides_pb.js';
	import type { Offline } from '../offline/client.js';
	import { isUploaded, type RideRow } from './chunks.js';
	import { kindWord } from './history.js';
	import RideFigures from './RideFigures.svelte';
	import type { Units } from './units.js';
	import { deviceZone, when } from './when.js';

	// The ride just finished on this page: its figures, whether it has reached the server, and its own page once it has.
	let { o, id, units }: { o: Offline; id: string; units: Units } = $props();

	let row = $state.raw<RideRow>();
	let sent = $state<'waiting' | 'uploaded' | 'refused'>('waiting');
	const status = $derived(o.outbox.status);
	const summary = $derived(
		row?.summary === undefined ? undefined : fromJson(RideSummarySchema, row.summary, { ignoreUnknownFields: true })
	);

	async function load({ store }: Offline, ride: string) {
		const found = await store.read<RideRow>('rides', ride);
		if (!found) return;
		const failed = (await store.entries({ group: ride, states: ['refused', 'stuck'] })).length > 0;
		sent = failed ? 'refused' : (await isUploaded(store, found)) ? 'uploaded' : 'waiting';
		row = found;
	}

	// The outbox moves with each part that is sent or refused.
	$effect(() => o.outbox.status.subscribe(() => void load(o, id).catch(() => undefined)));
</script>

{#if row}
	<Card.Root tier="summary">
		<Card.Header>
			<Card.Title level={2}>{row.name || kindWord(row.kind)}, {when(row.startedAt, Date.now(), deviceZone())}</Card.Title>
			<Card.Description>
				{#if sent === 'uploaded'}
					Uploaded
				{:else if sent === 'waiting' && $status.state === 'sign_in'}
					Saved on this phone.
					<a href="/login?next=%2Frides" class="font-semibold underline">Sign in to sync</a>
				{:else}
					{sent === 'refused' ? 'Not uploaded.' : 'Saved on this phone. It will be sent when you’re back online.'}
					<a href="/rides" class="font-semibold underline">On this phone</a>
				{/if}
			</Card.Description>
		</Card.Header>
		{#if summary}
			<Card.Content><RideFigures {summary} {units} /></Card.Content>
		{/if}
		{#if sent === 'uploaded'}
			<Card.Footer><Button href="/history/{id}" variant="outline">See this ride</Button></Card.Footer>
		{/if}
	</Card.Root>
{/if}
