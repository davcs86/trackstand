<script lang="ts">
	import { Alert, Button, Card, Checkbox, Field, FormErrorSummary, Input, PageHeader } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import { READOUT_METRICS } from '../../../lib/ride/cue-form.js';

	// Settings (design § 3): the cue section. Units, wheel, zones and auto-pause join it later. A plain form post, so it
	// works without JavaScript; the page then shows what the API holds.
	let { data, form } = $props();

	const errors = $derived(form?.errors ?? {});
	// A refused form shows what was typed; otherwise what is stored.
	const typed = $derived(form?.values as Record<string, string | string[]> | undefined);
	const on = (field: string, stored: boolean) => (typed ? typed[field] !== undefined : stored);
	const value = (field: string, stored: number) => (typed && typeof typed[field] === 'string' ? typed[field] : String(stored));
	const metric = (m: string) => (typed ? (typed.readout_metric as string[] | undefined)?.includes(m) === true : (data.cues.readoutMetrics as string[]).includes(m));
	const unitWord = $derived(data.units === 'imperial' ? 'miles' : 'kilometres');
	const summary = $derived(
		(['distance_every', 'time_every_min', 'readout_every_min', 'readout_metric'] as const).flatMap((field) =>
			errors[field] ? [{ field, message: errors[field] }] : []
		)
	);
</script>

<svelte:head><title>Settings · {appName}</title></svelte:head>

<PageHeader title="Settings" />

<div class="grid gap-4 xl:mx-auto xl:w-[448px]">
	{#if form?.saved}
		<Alert.Root><Alert.Description>Saved.</Alert.Description></Alert.Root>
	{/if}
	{#if form?.stale}
		<Alert.Root variant="destructive"><Alert.Description>{form.stale}</Alert.Description></Alert.Root>
	{/if}
	<FormErrorSummary errors={summary} title="Check the fields with a message." />

	<!-- The key restarts the form when the stored settings change, so a stale save shows the new values. -->
	{#key data.version}
		<form method="POST" action="?/cues" novalidate class="grid gap-4">
			<input type="hidden" name="version" value={data.version} />
			<Card.Root>
				<Card.Header>
					<Card.Title level={2}>Spoken cues</Card.Title>
					<Card.Description>Each cue is said in the phone's own voice while you ride. They state facts only.</Card.Description>
				</Card.Header>
				<Card.Content class="flex flex-col gap-3.5">
					<Checkbox name="distance_on" checked={on('distance_on', data.cues.distanceOn)}>Distance</Checkbox>
					<Field id="distance_every" label="Distance: every ({unitWord})" error={errors.distance_every}>
						{#snippet children(control)}
							<Input {...control} name="distance_every" inputmode="numeric" autocomplete="off" value={value('distance_every', data.cues.distanceEvery)} />
						{/snippet}
					</Field>

					<Checkbox name="time_on" checked={on('time_on', data.cues.timeOn)}>Time</Checkbox>
					<Field id="time_every_min" label="Time: every (minutes)" error={errors.time_every_min}>
						{#snippet children(control)}
							<Input {...control} name="time_every_min" inputmode="numeric" autocomplete="off" value={value('time_every_min', data.cues.timeEveryMin)} />
						{/snippet}
					</Field>

					<Checkbox name="zone_on" checked={on('zone_on', data.cues.zoneOn)}>Heart-rate zone changes</Checkbox>
					<Checkbox name="sensor_on" checked={on('sensor_on', data.cues.sensorOn)}>A sensor lost or back</Checkbox>

					<Checkbox name="readout_on" checked={on('readout_on', data.cues.readoutOn)}>Readout</Checkbox>
					<Field id="readout_every_min" label="Readout: every (minutes)" error={errors.readout_every_min}>
						{#snippet children(control)}
							<Input {...control} name="readout_every_min" inputmode="numeric" autocomplete="off" value={value('readout_every_min', data.cues.readoutEveryMin)} />
						{/snippet}
					</Field>
					<fieldset class="grid gap-1" aria-describedby={errors.readout_metric ? 'readout_metric-error' : undefined}>
						<legend class="text-(length:--font-size-secondary-sm) text-muted-foreground">Readout says</legend>
						{#each READOUT_METRICS as m (m.value)}
							<Checkbox name="readout_metric" value={m.value} checked={metric(m.value)}>{m.label}</Checkbox>
						{/each}
						{#if errors.readout_metric}
							<p id="readout_metric-error" class="text-(length:--font-size-meta) font-semibold text-destructive">{errors.readout_metric}</p>
						{/if}
					</fieldset>
				</Card.Content>
				<Card.Footer class="grid grid-cols-[repeat(auto-fit,minmax(9.375rem,1fr))] gap-2">
					<Button type="submit">Save</Button>
				</Card.Footer>
			</Card.Root>
		</form>
	{/key}
</div>
