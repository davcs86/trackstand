<script lang="ts">
	import { Alert, FormErrorSummary } from '@hom3lab/tenant-kit-ui';
	import type { CardForm } from './card-form.svelte.js';
	import { summaryLine } from './profile-form.js';

	// The answer of one settings card, at the top of the card. fields names each field as its summary line does.
	let { card, fields = {} }: { card: CardForm; fields?: Record<string, string> } = $props();

	const errors = $derived(
		Object.entries(fields).flatMap(([field, name]) => {
			const message = card.answer?.errors?.[field];
			return message ? [{ field, message: summaryLine(name, message) }] : [];
		})
	);
	const refusal = $derived(card.answer?.refused ?? card.answer?.stale);
</script>

{#if card.answer?.saved}
	<Alert.Root><Alert.Description>Saved.</Alert.Description></Alert.Root>
{/if}
{#if refusal}
	<Alert.Root variant="destructive"><Alert.Description>{refusal}</Alert.Description></Alert.Root>
{/if}
<FormErrorSummary {errors} title="Check the fields with a message." />
