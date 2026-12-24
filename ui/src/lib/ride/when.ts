// Dates and times as every page of this app writes them: in the zone of the device that draws them, or in UTC.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n: number) => String(n).padStart(2, '0');

/** "08:08", of epoch milliseconds. */
export function clockTime(ms: number): string {
	const d = new Date(ms);
	return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

const DAY_MS = 86_400_000;

/** The instant as a Date whose UTC fields are the clock of the device's zone, or of UTC. */
const wall = (ms: number, zone?: 'UTC') => new Date(zone ? ms : ms - new Date(ms).getTimezoneOffset() * 60_000);

/**
 * "08:08" today, "Yesterday 08:08", "22 Dec, 08:08" this year, "22 Dec 2025" before; ms and now are epoch milliseconds.
 * In UTC, for a page the server draws, " UTC" follows. The kit's `when` is this rule from its next version on.
 */
export function when(ms: number, now: number, zone?: 'UTC'): string {
	const [at, today] = [wall(ms, zone), wall(now, zone)];
	const utc = zone ? ' UTC' : '';
	const time = `${at.toISOString().slice(11, 16)}${utc}`;
	const days = Math.floor(today.getTime() / DAY_MS) - Math.floor(at.getTime() / DAY_MS);
	if (days === 0) return time;
	if (days === 1) return `Yesterday ${time}`;
	const day = `${at.getUTCDate()} ${SHORT[at.getUTCMonth()]}`;
	const [year, thisYear] = [at.getUTCFullYear(), today.getUTCFullYear()];
	if (year < thisYear) return `${day} ${year}${utc}`;
	return `${day}${year === thisYear ? '' : ` ${year}`}, ${time}`;
}

/** How old figures are, for a line of its own: "Updated just now", "Updated 40 seconds ago", then minutes. */
export function updatedAgo(ageMs: number): string {
	const s = Math.floor(ageMs / 1000);
	if (s < 10) return 'Updated just now';
	if (s < 60) return `Updated ${s} seconds ago`;
	const min = Math.floor(s / 60);
	return `Updated ${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
}
