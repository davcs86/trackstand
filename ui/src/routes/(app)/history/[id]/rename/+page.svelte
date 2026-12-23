<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button, Field, FormCancel, FormFrame, Input, PageHeader, savedAs } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../../../lib/app.js';

	// Rename ride: in a sheet over the ride with JavaScript, this page without it.
	let { data, form } = $props();
	const ride = $derived(`/history/${data.id}`);
</script>

<FormFrame documentTitle="Rename ride · {appName}">
	{#snippet chrome()}
		<PageHeader title="Rename ride" back={{ href: ride, label: 'Ride' }} />
	{/snippet}
	<form method="POST" action="{ride}/rename?/rename" class="flex flex-col gap-3.5" novalidate use:enhance={savedAs('Ride renamed')}>
		<Field label="Name" error={form?.error}>
			{#snippet children(control)}
				<Input {...control} name="name" autocomplete="off" value={form?.name ?? data.name} />
			{/snippet}
		</Field>
		<div class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
			<Button type="submit" size="lg">Rename</Button>
			<FormCancel href={ride} />
		</div>
	</form>
</FormFrame>
