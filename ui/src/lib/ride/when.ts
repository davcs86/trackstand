// What the kit's date functions leave to this app: the zone of the device, and an age.

/** The zone of the device that draws the page. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** How old figures are, for a line of its own: "Updated just now", "Updated 40 seconds ago", then minutes. */
export function updatedAgo(ageMs: number): string {
	const s = Math.floor(ageMs / 1000);
	if (s < 10) return 'Updated just now';
	if (s < 60) return `Updated ${s} seconds ago`;
	const min = Math.floor(s / 60);
	return `Updated ${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
}
