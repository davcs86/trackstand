<script lang="ts">
	import { Button, Checkbox, Field, Input, Page, PageHeader, RadioGroup } from '@hom3lab/tenant-kit-ui';
	import { appName } from '../../../lib/app.js';
	import type { CardAnswer } from '../../../lib/ride/card-form.svelte.js';
	import { READOUT_METRICS } from '../../../lib/ride/cue-form.js';
	import CueInterval from '../../../lib/ride/CueInterval.svelte';
	import { ZONES } from '../../../lib/ride/profile-form.js';
	import SettingsCard from '../../../lib/ride/SettingsCard.svelte';

	// Settings (design § 3, § 9): units, wheel, heart rate, auto-pause, sharing privacy and the cue section, each its own
	// form and action, sent in place. Without JavaScript they are plain posts; the page then shows what the API holds.
	let { data, form } = $props();

	// The answer of the section's own action, else nothing: another section's refusal is not shown here.
	const mine = (section: string) => (form?.section === section ? (form as CardAnswer) : undefined);
	// Derived, so that the choice is set again only when the stored one changes, not with every load.
	const units = $derived(data.units);
	const unitWord = $derived(units === 'imperial' ? 'miles' : 'kilometres');
	const said = (typed: CardAnswer['values'], m: string) =>
		typed ? typed.readout_metric?.includes(m) === true : (data.cues.readoutMetrics as string[]).includes(m);
</script>

<svelte:head><title>Settings · {appName}</title></svelte:head>

<Page.Root width="form">
	<PageHeader title="Settings" />

	<Page.Main>
		<SettingsCard
			section="units"
			title="Units"
			description="Changing them converts the distance cue’s interval, rounded to a whole number."
			version={data.version}
			form={mine('units')}
		>
			<RadioGroup.Root name="units" legend="Distances and speeds in" value={units}>
				<RadioGroup.Item value="metric">Metric</RadioGroup.Item>
				<RadioGroup.Item value="imperial">Imperial</RadioGroup.Item>
			</RadioGroup.Root>
		</SettingsCard>

		<SettingsCard
			section="wheel"
			id="wheel"
			title="Wheel"
			description="The rolling circumference of your wheel with its tyre. Saving it confirms it: a static ride asks for that before it starts."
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
				<!-- Enter presses a form's first submit button, so Save comes first too; it is rendered, as Safari asks. -->
				<button type="submit" class="sr-only" tabindex="-1" aria-hidden="true">Save</button>
				<Field id="max_hr" label="Maximum heart rate (bpm)" error={errors.max_hr}>
					{#snippet children(control)}
						<Input {...control} name="max_hr" inputmode="numeric" autocomplete="off" value={card.value('max_hr', data.maxHr)} />
					{/snippet}
				</Field>
				<Button type="submit" name="intent" value="fill" variant="outline" class="whitespace-normal">Set from maximum heart rate</Button>
				{#each ZONES as z (z)}
					<Field id="zone_floor_{z}" label="Zone {z} starts at (bpm)" error={errors[`zone_floor_${z}`]}>
						{#snippet children(control)}
							<Input {...control} name="zone_floor_{z}" inputmode="numeric" autocomplete="off" value={card.value(`zone_floor_${z}`, data.zoneFloors[z - 1])} />
						{/snippet}
					</Field>
				{/each}
			{/snippet}
		</SettingsCard>

		<SettingsCard section="autopause" title="Auto-pause" version={data.version} form={mine('autopause')}>
			{#snippet children(card)}
				<Checkbox name="auto_pause" checked={card.checked('auto_pause', data.autoPause)}>Pause automatically when stopped</Checkbox>
			{/snippet}
		</SettingsCard>

		{#if data.privacy}
			{@const privacy = data.privacy}
			<SettingsCard
				section="privacy"
				id="sharing-privacy"
				title="Sharing privacy"
				description="A share link never draws the first and last stretch of your ride. 0 turns that end’s hiding off. Up to twice the distance is hidden, so that a gap in the line doesn’t point to the place. A change of the two distances also counts for links you already sent. A change of the hours counts only for new links."
				version={data.version}
				form={mine('privacy')}
				fields={{ start_hide_m: 'Hide from the start', end_hide_m: 'Hide before the end', link_expiry_h: 'A new link lasts' }}
			>
				{#snippet children(card, errors)}
					<Field id="start_hide_m" label="Hide from the start (m)" error={errors.start_hide_m}>
						{#snippet children(control)}
							<Input {...control} name="start_hide_m" inputmode="numeric" autocomplete="off" value={card.value('start_hide_m', privacy.startHideM)} />
						{/snippet}
					</Field>
					<Field id="end_hide_m" label="Hide before the end (m)" error={errors.end_hide_m}>
						{#snippet children(control)}
							<Input {...control} name="end_hide_m" inputmode="numeric" autocomplete="off" value={card.value('end_hide_m', privacy.endHideM)} />
						{/snippet}
					</Field>
					<Field id="link_expiry_h" label="A new link lasts (hours)" error={errors.link_expiry_h}>
						{#snippet children(control)}
							<Input {...control} name="link_expiry_h" inputmode="numeric" autocomplete="off" value={card.value('link_expiry_h', privacy.linkExpiryH)} />
						{/snippet}
					</Field>
				{/snippet}
			</SettingsCard>
		{/if}
	</Page.Main>

	<Page.Aside>
		<SettingsCard
			section="cues"
			title="Spoken cues"
			description="Each cue is said in the phone’s own voice while you ride. They state facts only."
			version={data.version}
			form={mine('cues')}
			fields={{ distance_every: 'Distance', time_every_min: 'Time', readout_every_min: 'Speak my figures', readout_metric: 'My figures' }}
		>
			{#snippet children(card, errors)}
				<CueInterval
					name="distance_on"
					label="Distance"
					checked={card.checked('distance_on', data.cues.distanceOn)}
					field="distance_every"
					value={card.value('distance_every', data.cues.distanceEvery)}
					unit={unitWord}
					error={errors.distance_every}
				/>
				<CueInterval
					name="time_on"
					label="Time"
					checked={card.checked('time_on', data.cues.timeOn)}
					field="time_every_min"
					value={card.value('time_every_min', data.cues.timeEveryMin)}
					unit="minutes"
					error={errors.time_every_min}
				/>
				<Checkbox name="zone_on" checked={card.checked('zone_on', data.cues.zoneOn)}>Heart-rate zone changes</Checkbox>
				<Checkbox name="sensor_on" checked={card.checked('sensor_on', data.cues.sensorOn)}>A sensor lost or back</Checkbox>
				<CueInterval
					name="readout_on"
					label="Speak my figures"
					checked={card.checked('readout_on', data.cues.readoutOn)}
					field="readout_every_min"
					value={card.value('readout_every_min', data.cues.readoutEveryMin)}
					unit="minutes"
					error={errors.readout_every_min}
				/>
				<fieldset class="grid gap-1" aria-describedby={errors.readout_metric ? 'readout_metric-error' : undefined}>
					<legend class="text-(length:--font-size-secondary-sm) text-muted-foreground">My figures</legend>
					{#each READOUT_METRICS as m (m.value)}
						<Checkbox name="readout_metric" value={m.value} checked={said(card.typed, m.value)}>{m.label}</Checkbox>
					{/each}
					{#if errors.readout_metric}
						<p id="readout_metric-error" class="text-(length:--font-size-meta) font-semibold text-destructive">{errors.readout_metric}</p>
					{/if}
				</fieldset>
			{/snippet}
		</SettingsCard>
	</Page.Aside>
</Page.Root>
