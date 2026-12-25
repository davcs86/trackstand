// What the kit's date functions leave to this app: the zone of the device, the word UTC, and an age.

/** The zone of the device that draws the page. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Words of the kit's `when` on a page the server draws: without the reader's zone they are in UTC, and a time says so. */
export const orUtc = (words: string, zone: string | undefined) => (zone === undefined && words.includes(':') ? `${words} UTC` : words);

/** How old figures are, for a line of its own: "Updated just now", "Updated 40 seconds ago", then minutes. */
export function updatedAgo(ageMs: number): string {
	const s = Math.floor(ageMs / 1000);
	if (s < 10) return 'Updated just now';
	if (s < 60) return `Updated ${s} seconds ago`;
	const min = Math.floor(s / 60);
	return `Updated ${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
}
