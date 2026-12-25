<script lang="ts">
	import { fitTrack, legendOf, type TrackInput, type TrackOf } from '../ride/track.js';

	// A ride's track as an SVG line (design § 7), fitted to the box, north up: a filled circle where the line begins, a
	// square where it ends (shape, not colour, tells them apart), a scale bar. It is the whole picture whenever there is
	// no map.
	// of: a shared ride's line may begin after the ride's start, so its circle is only the first point shown.
	let {
		points,
		units = 'metric',
		label = 'Track of the ride, north up',
		of = 'ride'
	}: { points: TrackInput[]; units?: 'metric' | 'imperial'; label?: string; of?: TrackOf } = $props();

	const W = 360;
	const H = 280;
	const fit = $derived(fitTrack(points, { w: W, h: H }, units));
	const barY = H - 12;
	/** North and the scale only where the picture has room for them: not in a small tile of the dashboard. */
	const MARKS = 'hidden @min-[max(6rem,180px)]:block';
</script>

<div role="img" aria-label={label} class="@container relative">
	<svg viewBox="0 0 {W} {H}" class="w-full rounded-lg border bg-card">
		<path
			data-track
			d={fit.d}
			fill="none"
			stroke-width="3"
			stroke-linejoin="round"
			stroke-linecap="round"
			class="stroke-primary"
		/>
		{#if fit.gaps}<path d={fit.gaps} fill="none" stroke-width="2" stroke-dasharray="7 6" class="stroke-primary" />{/if}
		<circle cx={fit.start[0]} cy={fit.start[1]} r="6" class="fill-primary stroke-card" stroke-width="2" />
		<rect x={fit.end[0] - 6} y={fit.end[1] - 6} width="12" height="12" class="fill-card stroke-primary" stroke-width="3" />
		{#if fit.scaleBar.px > 0}
			<line x1="12" x2={12 + fit.scaleBar.px} y1={barY} y2={barY} class="stroke-foreground {MARKS}" stroke-width="2" />
		{/if}
	</svg>
	<!-- Text of the page, not of the picture, which would scale it. The scale stands above its bar. -->
	<div class="text-(length:--font-size-meta-sm) leading-4 text-muted-foreground {MARKS}">
		<span class="absolute top-1 right-2">N ↑</span>
		{#if fit.scaleBar.px > 0}<span class="absolute bottom-[6%] left-[3.3333%]">{fit.scaleBar.label}</span>{/if}
	</div>
</div>
<p class="mt-1 text-muted-foreground text-sm wrap-anywhere">{legendOf(of, points)}</p>
