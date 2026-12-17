// Bluetooth characteristic packets to numbers. Pure; little-endian; a packet shorter than its flags demand throws a
// RangeError and the caller drops it.

export type RevData = { revs: number; time: number };

function need(v: DataView, n: number): void {
	if (v.byteLength < n) throw new RangeError(`packet is ${v.byteLength} bytes, its flags need ${n}`);
}

/** Heart Rate Measurement (0x2A37): flag bit 0 selects a uint16 value. */
export function parseHeartRate(v: DataView): number {
	need(v, 1);
	const wide = (v.getUint8(0) & 0x01) !== 0;
	need(v, wide ? 3 : 2);
	return wide ? v.getUint16(1, true) : v.getUint8(1);
}

/** CSC Measurement (0x2A5B): wheel uint32 + uint16, crank uint16 + uint16; event time in 1/1024 s. */
export function parseCsc(v: DataView): { wheel?: RevData; crank?: RevData } {
	need(v, 1);
	const flags = v.getUint8(0);
	const out: { wheel?: RevData; crank?: RevData } = {};
	let o = 1;
	if (flags & 0x01) {
		need(v, o + 6);
		out.wheel = { revs: v.getUint32(o, true), time: v.getUint16(o + 4, true) };
		o += 6;
	}
	if (flags & 0x02) {
		need(v, o + 4);
		out.crank = { revs: v.getUint16(o, true), time: v.getUint16(o + 2, true) };
	}
	return out;
}

/**
 * Cycling Power Measurement (0x2A63) up to the crank data; the rest is ignored. Wheel event time is 1/2048 s, crank
 * 1/1024 s. Bits 1 and 3 are reference/source flags with no data.
 */
export function parsePower(v: DataView): { watts: number; wheel?: RevData; crank?: RevData } {
	need(v, 4);
	const flags = v.getUint16(0, true);
	const out: { watts: number; wheel?: RevData; crank?: RevData } = { watts: v.getInt16(2, true) };
	let o = 4;
	if (flags & 0x01) need(v, (o += 1)); // pedal power balance
	if (flags & 0x04) need(v, (o += 2)); // accumulated torque
	if (flags & 0x10) {
		need(v, o + 6);
		out.wheel = { revs: v.getUint32(o, true), time: v.getUint16(o + 4, true) };
		o += 6;
	}
	if (flags & 0x20) {
		need(v, o + 4);
		out.crank = { revs: v.getUint16(o, true), time: v.getUint16(o + 2, true) };
	}
	return out;
}
