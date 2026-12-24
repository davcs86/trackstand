<script lang="ts">
	import { Button, Card } from '@hom3lab/tenant-kit-ui';
	import { untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import CardAnswer from './CardAnswer.svelte';
	import { CardForm, type CardAnswer as Answer } from './card-form.svelte.js';
	import SaveProblem from './SaveProblem.svelte';

	// One card of Settings: its own form, action and answer. form is the page's answer when it is this card's.
	let {
		section,
		id,
		title,
		description,
		version,
		form,
		fields,
		children
	}: {
		section: string;
		/** Where a link leads to this card. */
		id?: string;
		title: string;
		description?: string;
		version: string;
		form?: Answer;
		fields?: Record<string, string>;
		children: Snippet<[CardForm, Record<string, string>]>;
	} = $props();

	const card = untrack(() => new CardForm(title, () => form));
</script>

<form {id} method="POST" action="?/{section}" novalidate use:enhance={card.submit}>
	<input type="hidden" name="version" value={version} />
	<Card.Root>
		<Card.Header>
			<Card.Title level={2}>{title}</Card.Title>
			{#if description}<Card.Description>{description}</Card.Description>{/if}
		</Card.Header>
		<Card.Content class="flex flex-col gap-3.5">
			<CardAnswer {card} {fields} />
			{@render children(card, card.answer?.errors ?? {})}
			<SaveProblem told={card.failure} />
		</Card.Content>
		<Card.Footer>
			<Button type="submit" variant="outline" size="sm">Save</Button>
		</Card.Footer>
	</Card.Root>
</form>
