<script lang="ts">
	import type { Map as LeafletMap } from 'leaflet';
	import { segmentsOf } from '../ride/map.js';
	import type { TrackInput } from '../ride/track.js';
	import TrackLine from './TrackLine.svelte';

	// A ride's track on OpenStreetMap tiles (design § 7), in place of the drawn line once a tile has loaded. Without
	// JavaScript, without a tile URL, or when a tile fails, the drawn line stays (with a sentence for the failure).
	// Leaflet is imported only when there is a tile URL; tiles are asked for only for the view, never ahead of it.
	let {
		points,
		units = 'metric',
		tileUrl
	}: { points: TrackInput[]; units?: 'metric' | 'imperial'; tileUrl: string } = $props();

	let container: HTMLDivElement | undefined = $state();
	let phase: 'line' | 'map' | 'failed' = $state('line');

	const COPYRIGHT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
	const COLOR = '#1d4ed8';

	$effect(() => {
		const el = container;
		const template = tileUrl;
		const track = points;
		if (!el || template === '' || track.length === 0) return;
		let map: LeafletMap | undefined;
		let gone = false;
		phase = 'line';
		(async () => {
			const [leaflet] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
			if (gone) return;
			const L = leaflet.default ?? leaflet;
			const m = (map = L.map(el, { attributionControl: false }));
			L.control.attribution({ prefix: false }).addAttribution(COPYRIGHT).addTo(m);
			// keepBuffer 0: nothing beyond the tiles in view; no cache-busting parameter is added to the URL.
			const tiles = L.tileLayer(template, { keepBuffer: 0, maxZoom: 19, updateWhenIdle: true, updateWhenZooming: false });
			tiles.once('tileload', () => {
				if (gone) return;
				phase = 'map';
				m.invalidateSize();
			});
			tiles.on('tileerror', () => {
				if (gone) return;
				m.remove();
				map = undefined;
				phase = 'failed';
			});
			tiles.addTo(m);
			for (const s of segmentsOf(track)) L.polyline(s, { color: COLOR, weight: 4, interactive: false }).addTo(m);
			const start = track[0];
			const end = track.at(-1)!;
			L.circleMarker([start.lat, start.lon], { radius: 7, color: '#fff', weight: 2, fillColor: COLOR, fillOpacity: 1, interactive: false }).addTo(m);
			L.circleMarker([end.lat, end.lon], { radius: 7, color: COLOR, weight: 4, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(m);
			m.fitBounds(L.latLngBounds(track.map((p) => [p.lat, p.lon] as [number, number])), { padding: [16, 16], maxZoom: 17 });
		})();
		return () => {
			gone = true;
			map?.remove();
		};
	});
</script>

<div class="relative">
	{#if phase !== 'map'}
		<TrackLine {points} {units} />
	{/if}
	{#if phase === 'failed'}
		<p class="mt-1 text-muted-foreground text-sm">The map couldn't load.</p>
	{/if}
	{#if tileUrl !== '' && phase !== 'failed'}
		<!-- Sized from the start so Leaflet can fit the track; hidden until a tile has loaded. -->
		<div
			bind:this={container}
			role="region"
			aria-label="Map of the ride"
			class={phase === 'map' ? 'aspect-[360/280] w-full overflow-hidden rounded-lg border' : 'pointer-events-none invisible absolute aspect-[360/280] w-full'}
		></div>
		{#if phase === 'map'}
			<p class="mt-1 text-muted-foreground text-sm">Start: filled dot. End: open dot.</p>
		{/if}
	{/if}
</div>
