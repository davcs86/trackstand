// Dates and times as every page of this app writes them: in the zone of the device that draws them, or in UTC.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n: number) => String(n).padStart(2, '0');

/** "08:08", of epoch milliseconds. */
export function clockTime(ms: number): string {
	const d = new Date(ms);
	return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "22 Dec 2026, 08:08", of epoch milliseconds; in UTC, for a page the server draws, "22 Dec 2026, 07:08 UTC". */
export function when(ms: number, zone?: 'UTC'): string {
	const d = new Date(ms);
	if (zone === 'UTC')
		return `${d.getUTCDate()} ${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
	return `${d.getDate()} ${SHORT[d.getMonth()]} ${d.getFullYear()}, ${clockTime(ms)}`;
}

/** How old figures are, for a line of its own: "Updated just now", "Updated 40 seconds ago", then minutes. */
export function updatedAgo(ageMs: number): string {
	const s = Math.floor(ageMs / 1000);
	if (s < 10) return 'Updated just now';
	if (s < 60) return `Updated ${s} seconds ago`;
	const min = Math.floor(s / 60);
	return `Updated ${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
}
