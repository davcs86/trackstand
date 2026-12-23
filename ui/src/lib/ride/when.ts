// Dates and times as every page of this app writes them, in the zone of the device that draws them.
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const two = (n: number) => String(n).padStart(2, '0');

/** "08:08", of epoch milliseconds. */
export function clockTime(ms: number): string {
	const d = new Date(ms);
	return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "22 Dec 2026, 08:08", of epoch milliseconds. */
export function when(ms: number): string {
	const d = new Date(ms);
	return `${d.getDate()} ${SHORT[d.getMonth()]} ${d.getFullYear()}, ${clockTime(ms)}`;
}
