<script lang="ts">
	import { Button, Field, Input } from '@hom3lab/tenant-kit-ui';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import CardAnswer from '../ride/CardAnswer.svelte';
	import { CardForm } from '../ride/card-form.svelte.js';
	import SaveProblem from '../ride/SaveProblem.svelte';

	// Sharing privacy (design § 9): what a share link hides and how long a new one lives. Sent in place, or as a plain
	// form post without JavaScript; the account page hands it what the section's load and its own action returned.
	let { data, form = undefined }: { data: any; form?: any } = $props(); // eslint-disable-line @typescript-eslint/no-explicit-any

	const card = untrack(() => new CardForm('Sharing privacy', () => form ?? undefined));
	const errors = $derived(card.answer?.errors ?? {});
</script>

<form method="POST" action="?/privacy.save" novalidate class="grid gap-4" use:enhance={card.submit}>
	<input type="hidden" name="version" value={data.version} />
	<CardAnswer
		{card}
		fields={{ start_hide_m: 'Hide from the start', end_hide_m: 'Hide before the end', link_expiry_h: 'A new link lasts' }}
	/>
	<p class="text-(length:--font-size-secondary-sm) text-muted-foreground">
		A share link never draws the first and last stretch of your ride. 0 turns that end’s hiding off. The distances are read when
		the page is drawn, so tightening them applies to links already out. The expiry is fixed when a link is minted.
	</p>
	<Field id="start_hide_m" label="Hide from the start (m)" error={errors.start_hide_m}>
		{#snippet children(control)}
			<Input {...control} name="start_hide_m" inputmode="numeric" autocomplete="off" value={card.value('start_hide_m', data.startHideM)} />
		{/snippet}
	</Field>
	<Field id="end_hide_m" label="Hide before the end (m)" error={errors.end_hide_m}>
		{#snippet children(control)}
			<Input {...control} name="end_hide_m" inputmode="numeric" autocomplete="off" value={card.value('end_hide_m', data.endHideM)} />
		{/snippet}
	</Field>
	<Field id="link_expiry_h" label="A new link lasts (hours)" error={errors.link_expiry_h}>
		{#snippet children(control)}
			<Input {...control} name="link_expiry_h" inputmode="numeric" autocomplete="off" value={card.value('link_expiry_h', data.linkExpiryH)} />
		{/snippet}
	</Field>
	<SaveProblem told={card.failure} />
	<Button type="submit" variant="outline" size="sm" class="justify-self-start">Save</Button>
</form>
