<script lang="ts">
	import { Button, Checkbox, Field, Input, PageHeader, RadioGroup } from '@hom3lab/tenant-kit-ui';
	import { tick } from 'svelte';
	import { appName } from '../../../lib/app.js';
	import { put, type CardAnswer } from '../../../lib/ride/card-form.svelte.js';
	import { READOUT_METRICS } from '../../../lib/ride/cue-form.js';
	import { ZONES } from '../../../lib/ride/profile-form.js';
	import SettingsCard from '../../../lib/ride/SettingsCard.svelte';

	// Settings (design § 3): units, wheel, heart rate, auto-pause and the cue section, each its own form and action, sent
	// in place. Without JavaScript they are plain posts; the page then shows what the API holds.
	let { data, form } = $props();

	// The answer of the section's own action, else nothing: another section's refusal is not shown here.
	const mine = (section: string) => (form?.section === section ? (form as CardAnswer) : undefined);
	// Derived, so that the choice is set again only when the stored one changes, not with every load.
	const units = $derived(data.units);
	const unitWord = $derived(units === 'imperial' ? 'miles' : 'kilometres');
	const said = (typed: CardAnswer['values'], m: string) =>
		typed ? typed.readout_metric?.includes(m) === true : (data.cues.readoutMetrics as string[]).includes(m);

	/** The converted distance is shown after a change of units, but not over an interval typed and not saved. */
	function keepDistance() {
		const field = document.getElementById('distance_every') as HTMLInputElement;
		const typed = field.value;
		const unsaved = typed !== String(data.cues.distanceEvery);
		return async () => {
			await tick();
			if (unsaved) put(field, typed);
		};
	}
</script>

<svelte:head><title>Settings · {appName}</title></svelte:head>

<PageHeader title="Settings" />

<div class="grid gap-4 xl:mx-auto xl:w-[448px]">
	<SettingsCard
		section="units"
		title="Units"
		description="Changing them converts the distance cue's interval, rounded to a whole number."
		version={data.version}
		form={mine('units')}
		around={keepDistance}
	>
		<RadioGroup.Root name="units" legend="Distances and speeds in" value={units}>
			<RadioGroup.Item value="metric">Metric</RadioGroup.Item>
			<RadioGroup.Item value="imperial">Imperial</RadioGroup.Item>
		</RadioGroup.Root>
	</SettingsCard>

	<SettingsCard
		section="wheel"
		title="Wheel"
		description="The rolling circumference of your wheel with its tyre. Saving it confirms it: a ride cannot start before."
		version={data.version}
		form={mine('wheel')}
		fields={{ wheel_mm: 'Wheel size' }}
	>
		{#snippet children(card, errors)}
			<Field id="wheel_mm" label="Wheel size (mm)" error={errors.wheel_mm}>
				{#snippet children(control)}
					<Input {...control} name="wheel_mm" inputmode="numeric" autocomplete="off" value={card.value('wheel_mm', data.wheelMm)} />
				{/snippet}
			</Field>
		{/snippet}
	</SettingsCard>

	<SettingsCard
		section="heart"
		title="Heart rate"
		description="Each zone starts at its floor, in beats per minute, and the floors rise."
		version={data.version}
		form={mine('heart')}
		fields={{ max_hr: 'Maximum heart rate', ...Object.fromEntries(ZONES.map((z) => [`zone_floor_${z}`, `Zone ${z}`])) }}
	>
		{#snippet children(card, errors)}
			<Field id="max_hr" label="Maximum heart rate (bpm)" error={errors.max_hr}>
				{#snippet children(control)}
					<Input {...control} name="max_hr" inputmode="numeric" autocomplete="off" value={card.value('max_hr', data.maxHr)} />
				{/snippet}
			</Field>
			{#each ZONES as z (z)}
				<Field id="zone_floor_{z}" label="Zone {z} starts at (bpm)" error={errors[`zone_floor_${z}`]}>
					{#snippet children(control)}
						<Input {...control} name="zone_floor_{z}" inputmode="numeric" autocomplete="off" value={card.value(`zone_floor_${z}`, data.zoneFloors[z - 1])} />
					{/snippet}
				</Field>
			{/each}
			<Button type="submit" name="intent" value="fill" variant="outline">Set from maximum heart rate</Button>
		{/snippet}
	</SettingsCard>

	<SettingsCard section="autopause" title="Auto-pause" version={data.version} form={mine('autopause')}>
		{#snippet children(card)}
			<Checkbox name="auto_pause" checked={card.checked('auto_pause', data.autoPause)}>Pause automatically when stopped</Checkbox>
		{/snippet}
	</SettingsCard>

	<SettingsCard
		section="cues"
		title="Spoken cues"
		description="Each cue is said in the phone's own voice while you ride. They state facts only."
		version={data.version}
		form={mine('cues')}
		fields={{ distance_every: 'Distance', time_every_min: 'Time', readout_every_min: 'Readout', readout_metric: 'Readout says' }}
	>
		{#snippet children(card, errors)}
			<Checkbox name="distance_on" checked={card.checked('distance_on', data.cues.distanceOn)}>Distance</Checkbox>
			<Field id="distance_every" label="Distance: every ({unitWord})" error={errors.distance_every}>
				{#snippet children(control)}
					<Input {...control} name="distance_every" inputmode="numeric" autocomplete="off" value={card.value('distance_every', data.cues.distanceEvery)} />
				{/snippet}
			</Field>

			<Checkbox name="time_on" checked={card.checked('time_on', data.cues.timeOn)}>Time</Checkbox>
			<Field id="time_every_min" label="Time: every (minutes)" error={errors.time_every_min}>
				{#snippet children(control)}
					<Input {...control} name="time_every_min" inputmode="numeric" autocomplete="off" value={card.value('time_every_min', data.cues.timeEveryMin)} />
				{/snippet}
			</Field>

			<Checkbox name="zone_on" checked={card.checked('zone_on', data.cues.zoneOn)}>Heart-rate zone changes</Checkbox>
			<Checkbox name="sensor_on" checked={card.checked('sensor_on', data.cues.sensorOn)}>A sensor lost or back</Checkbox>

			<Checkbox name="readout_on" checked={card.checked('readout_on', data.cues.readoutOn)}>Readout</Checkbox>
			<Field id="readout_every_min" label="Readout: every (minutes)" error={errors.readout_every_min}>
				{#snippet children(control)}
					<Input {...control} name="readout_every_min" inputmode="numeric" autocomplete="off" value={card.value('readout_every_min', data.cues.readoutEveryMin)} />
				{/snippet}
			</Field>
			<fieldset class="grid gap-1" aria-describedby={errors.readout_metric ? 'readout_metric-error' : undefined}>
				<legend class="text-(length:--font-size-secondary-sm) text-muted-foreground">Readout says</legend>
				{#each READOUT_METRICS as m (m.value)}
					<Checkbox name="readout_metric" value={m.value} checked={said(card.typed, m.value)}>{m.label}</Checkbox>
				{/each}
				{#if errors.readout_metric}
					<p id="readout_metric-error" class="text-(length:--font-size-meta) font-semibold text-destructive">{errors.readout_metric}</p>
				{/if}
			</fieldset>
		{/snippet}
	</SettingsCard>
</div>
