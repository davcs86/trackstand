<script lang="ts">
	import { Alert, Button, Field, FormErrorSummary, Input } from '@hom3lab/tenant-kit-ui';

	// Sharing privacy (design § 9): what a share link hides and how long a new one lives. A plain form post, so it works
	// without JavaScript; the account page hands it what the section's load and its own action returned.
	let { data, form = undefined }: { data: any; form?: any } = $props(); // eslint-disable-line @typescript-eslint/no-explicit-any

	const errors = $derived((form?.errors ?? {}) as Record<string, string>);
	const typed = $derived(form?.values as Record<string, string> | undefined);
	const value = (field: string, stored: number) => typed?.[field] ?? String(stored);
	const summary = $derived(
		(['start_hide_m', 'end_hide_m', 'link_expiry_h'] as const).flatMap((field) => (errors[field] ? [{ field, message: errors[field] }] : []))
	);
</script>

{#key data.version}
	<form method="POST" action="?/privacy.save" novalidate class="grid gap-4">
		<input type="hidden" name="version" value={data.version} />
		{#if form?.saved}
			<Alert.Root><Alert.Description>Saved.</Alert.Description></Alert.Root>
		{/if}
		{#if form?.refused}
			<Alert.Root variant="destructive"><Alert.Description>{form.refused}</Alert.Description></Alert.Root>
		{/if}
		{#if form?.stale}
			<Alert.Root variant="destructive"><Alert.Description>{form.stale}</Alert.Description></Alert.Root>
		{/if}
		<FormErrorSummary errors={summary} title="Check the fields with a message." />
		<p class="text-(length:--font-size-secondary-sm) text-muted-foreground">
			A share link never draws the first and last stretch of your ride. 0 turns that end's hiding off. The distances are read when
			the page is drawn, so tightening them applies to links already out. The expiry is fixed when a link is minted.
		</p>
		<Field id="start_hide_m" label="Hide from the start (m)" error={errors.start_hide_m}>
			{#snippet children(control)}
				<Input {...control} name="start_hide_m" inputmode="numeric" autocomplete="off" value={value('start_hide_m', data.startHideM)} />
			{/snippet}
		</Field>
		<Field id="end_hide_m" label="Hide before the end (m)" error={errors.end_hide_m}>
			{#snippet children(control)}
				<Input {...control} name="end_hide_m" inputmode="numeric" autocomplete="off" value={value('end_hide_m', data.endHideM)} />
			{/snippet}
		</Field>
		<Field id="link_expiry_h" label="A new link lasts (hours)" error={errors.link_expiry_h}>
			{#snippet children(control)}
				<Input {...control} name="link_expiry_h" inputmode="numeric" autocomplete="off" value={value('link_expiry_h', data.linkExpiryH)} />
			{/snippet}
		</Field>
		<Button type="submit">Save</Button>
	</form>
{/key}
