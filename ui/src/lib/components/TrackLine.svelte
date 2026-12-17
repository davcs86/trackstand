<script lang="ts">
	import { fitTrack, type TrackInput } from '../ride/track.js';

	// A ride's track as an SVG line (design § 7), fitted to the box, north up: a filled circle at the start, a square
	// at the end (shape, not colour, tells them apart), a scale bar. It is the whole picture whenever there is no map.
	// rider: a shared ride's visible stretch, whose first point is not the start: only the square, for the rider.
	let {
		points,
		units = 'metric',
		label = 'Track of the ride, north up',
		rider = false
	}: { points: TrackInput[]; units?: 'metric' | 'imperial'; label?: string; rider?: boolean } = $props();

	const W = 360;
	const H = 280;
	const fit = $derived(fitTrack(points, { w: W, h: H }, units));
	const barY = H - 12;
</script>

<svg viewBox="0 0 {W} {H}" role="img" aria-label={label} class="w-full rounded-lg border bg-card">
	<path
		data-track
		d={fit.d}
		fill="none"
		stroke-width="3"
		stroke-linejoin="round"
		stroke-linecap="round"
		class="stroke-primary"
	/>
	{#if !rider}<circle cx={fit.start[0]} cy={fit.start[1]} r="6" class="fill-primary stroke-card" stroke-width="2" />{/if}
	<rect x={fit.end[0] - 6} y={fit.end[1] - 6} width="12" height="12" class="fill-card stroke-primary" stroke-width="3" />
	<text x={W - 10} y="20" text-anchor="end" font-size="12" class="fill-muted-foreground">N ↑</text>
	{#if fit.scaleBar.px > 0}
		<line x1="12" x2={12 + fit.scaleBar.px} y1={barY} y2={barY} class="stroke-foreground" stroke-width="2" />
		<text x={12 + fit.scaleBar.px + 6} y={barY + 4} font-size="12" class="fill-muted-foreground">{fit.scaleBar.label}</text>
	{/if}
</svg>
<p class="mt-1 text-muted-foreground text-sm">
	{rider ? 'Square: the rider, shown behind where they are.' : 'Start: circle. End: square.'}
</p>
