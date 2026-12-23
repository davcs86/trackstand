// Display formatting. Values are stored metric (metres, m/s); these only render.

export type Units = 'metric' | 'imperial';

const M_PER_MILE = 1609.344;

/** "12.35 km" or "7.67 mi": two decimals, unless said otherwise. */
export function formatDistance(metres: number, units: Units, decimals = 2): string {
	return units === 'imperial' ? `${(metres / M_PER_MILE).toFixed(decimals)} mi` : `${(metres / 1000).toFixed(decimals)} km`;
}

/** "36.0 km/h" or "22.4 mph": one decimal. */
export function formatSpeed(metresPerSecond: number, units: Units): string {
	return units === 'imperial'
		? `${((metresPerSecond * 3600) / M_PER_MILE).toFixed(1)} mph`
		: `${(metresPerSecond * 3.6).toFixed(1)} km/h`;
}

/** "1:02:05": hours, minutes and seconds of a duration in seconds. */
export function formatDuration(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	const two = (n: number) => String(n).padStart(2, '0');
	return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** "120 m" or "394 ft": whole units. */
export function formatAscent(metres: number, units: Units): string {
	return units === 'imperial' ? `${Math.round(metres * 3.28084)} ft` : `${Math.round(metres)} m`;
}
