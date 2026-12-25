// Dates and times as every page of this app writes them: in the zone of the device that draws them, or in UTC.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n: number) => String(n).padStart(2, '0');

/** "08:08", of epoch milliseconds. */
export function clockTime(ms: number): string {
	const d = new Date(ms);
	return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

const DAY_MS = 86_400_000;

/** The zone of the device that draws the page. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// Slow to make, and a list asks for many times of one zone.
const formats = new Map<string, Intl.DateTimeFormat>();

/** The instant as a Date whose UTC fields are the calendar and the clock of the zone. */
function wall(ms: number, zone: string): Date {
	let format = formats.get(zone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
		formats.set(zone, format);
	}
	const at = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
	return new Date(Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute));
}

/**
 * "08:08" today, "Yesterday 08:08", "22 Dec, 08:08" this year; before, "31 Dec 2025, 08:08" at most 30 days back and
 * "22 Nov 2025" beyond. ms and now are epoch milliseconds. The kit's `when` is this rule from version 1.9.0 on.
 */
export function when(ms: number, now: number, zone: string): string {
	const [at, today] = [wall(ms, zone), wall(now, zone)];
	const time = at.toISOString().slice(11, 16);
	const days = Math.floor(today.getTime() / DAY_MS) - Math.floor(at.getTime() / DAY_MS);
	if (days === 0) return time;
	if (days === 1) return `Yesterday ${time}`;
	const [year, thisYear] = [at.getUTCFullYear(), today.getUTCFullYear()];
	const day = `${at.getUTCDate()} ${SHORT[at.getUTCMonth()]}${year === thisYear ? '' : ` ${year}`}`;
	return year < thisYear && days > 30 ? day : `${day}, ${time}`;
}

/** `when` on a page the server draws: without the device's zone it is in UTC, and a time says so. A day alone does not. */
export function whenDrawn(ms: number, now: number, zone: string | undefined): string {
	const words = when(ms, now, zone ?? 'UTC');
	return zone === undefined && words.includes(':') ? `${words} UTC` : words;
}

/** How old figures are, for a line of its own: "Updated just now", "Updated 40 seconds ago", then minutes. */
export function updatedAgo(ageMs: number): string {
	const s = Math.floor(ageMs / 1000);
	if (s < 10) return 'Updated just now';
	if (s < 60) return `Updated ${s} seconds ago`;
	const min = Math.floor(s / 60);
	return `Updated ${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
}
