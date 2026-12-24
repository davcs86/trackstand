// The settings forms (design § 3, § 9) as the parts of the Profile the API stores. Bounds are the proto's; each message
// names the field it is shown on, and the API's own validation stays the last word.
import { create } from '@bufbuild/protobuf';
import { TimestampSchema, type Timestamp } from '@bufbuild/protobuf/wkt';
import { ViolationsSchema } from '../gen/buf/validate/validate_pb';
import { Units, type Profile } from '../gen/trackstand/v1/profile_pb';

export type Errors = Record<string, string>;

/** The proto's protovalidate bounds (profile.proto) the forms check; e2e/profile-bounds-unit.spec.ts ties each to the descriptor. */
export const BOUNDS = {
	wheelMm: { min: 1000, max: 3000 },
	maxHr: { min: 100, max: 230 },
	zones: 5,
	hideM: { min: 0, max: 5000 },
	linkExpiryH: { min: 1, max: 24 }
} as const;

const WHOLE = /^\d+$/;
/** A whole number in [min, max] posted as `field`, else undefined. */
function whole(form: FormData, field: string, min: number, max: number): number | undefined {
	const raw = String(form.get(field) ?? '').trim();
	return WHOLE.test(raw) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : undefined;
}

export function parseWheel(form: FormData): { wheelMm: number; errors: Errors } {
	const wheelMm = whole(form, 'wheel_mm', BOUNDS.wheelMm.min, BOUNDS.wheelMm.max);
	return wheelMm === undefined
		? { wheelMm: 0, errors: { wheel_mm: `Enter a whole number from ${BOUNDS.wheelMm.min} to ${BOUNDS.wheelMm.max}` } }
		: { wheelMm, errors: {} };
}

const KM_PER_MILE = 1.609344;
/** The distance cue interval after a change of units: the same distance, in whole units within the proto's 1 to 100. */
const convert = (every: number, to: Units) =>
	Math.min(100, Math.max(1, Math.round(to === Units.IMPERIAL ? every / KM_PER_MILE : every * KM_PER_MILE)));

export function parseUnits(form: FormData, current: Profile): { units: Units; distanceEvery: number; errors: Errors } {
	const chosen = { metric: Units.METRIC, imperial: Units.IMPERIAL }[String(form.get('units'))];
	const every = current.cues?.distanceEvery ?? 5;
	if (chosen === undefined) return { units: current.units, distanceEvery: every, errors: { units: 'Choose metric or imperial' } };
	return { units: chosen, distanceEvery: chosen === current.units ? every : convert(every, chosen), errors: {} };
}

/** The zone floors for a maximum heart rate: 50, 60, 70, 80 and 90 %, rounded. */
export const zonesFromMax = (max: number) => [0.5, 0.6, 0.7, 0.8, 0.9].map((p) => Math.round(max * p));

export const ZONES = [1, 2, 3, 4, 5] as const;

export function parseHeartRate(form: FormData): { maxHr: number; zoneFloors: number[]; errors: Errors } {
	const errors: Errors = {};
	const maxHr = whole(form, 'max_hr', BOUNDS.maxHr.min, BOUNDS.maxHr.max);
	if (maxHr === undefined) errors.max_hr = `Enter a whole number from ${BOUNDS.maxHr.min} to ${BOUNDS.maxHr.max}`;
	const zoneFloors = ZONES.map((z) => whole(form, `zone_floor_${z}`, 0, 1000));
	zoneFloors.forEach((f, i) => {
		if (f === undefined) errors[`zone_floor_${i + 1}`] = 'Enter a whole number of beats per minute';
	});
	zoneFloors.forEach((f, i) => {
		const before = zoneFloors[i - 1];
		if (i > 0 && f !== undefined && before !== undefined && f <= before) errors[`zone_floor_${i + 1}`] = 'Each zone must start above the one before';
	});
	return { maxHr: maxHr ?? 0, zoneFloors: zoneFloors.map((f) => f ?? 0), errors };
}

export const parseAutoPause = (form: FormData) => form.get('auto_pause') !== null;

export function parsePrivacy(form: FormData): { privacy: { startHideM: number; endHideM: number; linkExpiryH: number }; errors: Errors } {
	const errors: Errors = {};
	const metres = `Enter a whole number of metres from ${BOUNDS.hideM.min} to ${BOUNDS.hideM.max}`;
	const startHideM = whole(form, 'start_hide_m', BOUNDS.hideM.min, BOUNDS.hideM.max);
	const endHideM = whole(form, 'end_hide_m', BOUNDS.hideM.min, BOUNDS.hideM.max);
	const linkExpiryH = whole(form, 'link_expiry_h', BOUNDS.linkExpiryH.min, BOUNDS.linkExpiryH.max);
	if (startHideM === undefined) errors.start_hide_m = metres;
	if (endHideM === undefined) errors.end_hide_m = metres;
	if (linkExpiryH === undefined) errors.link_expiry_h = `Enter a whole number of hours from ${BOUNDS.linkExpiryH.min} to ${BOUNDS.linkExpiryH.max}`;
	return { privacy: { startHideM: startHideM ?? 0, endHideM: endHideM ?? 0, linkExpiryH: linkExpiryH ?? 0 }, errors };
}

/** A refused field's line in its card's summary: the field's name, then what it takes. */
export function summaryLine(name: string, message: string): string {
	const rule = message.replace(/^Enter /, '');
	return `${name}: ${rule[0].toLowerCase()}${rule.slice(1)}`;
}

export const STALE = 'Your settings were changed on another device. Check this card and save again.';

/** updated_at as one form field: the version an edit starts from; empty for a rider who never saved. */
export const versionOf = (t: Timestamp | undefined) => (t ? `${t.seconds}:${t.nanos}` : '');
export function versionFrom(raw: unknown): Timestamp | undefined {
	const m = /^(\d+):(\d+)$/.exec(String(raw ?? ''));
	return m ? create(TimestampSchema, { seconds: BigInt(m[1]), nanos: Number(m[2]) }) : undefined;
}

/** The API refused the save because the stored profile is newer than the one the form started from. */
export const isStale = (err: unknown) => (err as { rawMessage?: unknown } | null)?.rawMessage === 'stale_profile';

// Connect's Code.InvalidArgument and Code.FailedPrecondition: this module reaches the browser and the app does not
// depend on @connectrpc/connect directly, so the refusal is read by its code.
const INVALID_ARGUMENT = 3;
const FAILED_PRECONDITION = 9;

/**
 * The form-level message for an API refusal of a save (not the stale one, which isStale answers first): the field the
 * API named when it did, else the fact. undefined for any other error, which stays unexpected.
 */
export function refusalMessage(err: unknown): string | undefined {
	const e = err as { code?: unknown; findDetails?: (schema: typeof ViolationsSchema) => { violations: { field?: { elements: { fieldName?: string }[] } }[] }[] } | null;
	if (e?.code !== INVALID_ARGUMENT && e?.code !== FAILED_PRECONDITION) return undefined;
	let field: string | undefined;
	try {
		const path = e.findDetails?.(ViolationsSchema)[0]?.violations[0]?.field?.elements.map((x) => x.fieldName).join('.');
		field = path || undefined;
	} catch {
		field = undefined;
	}
	return `These settings couldn’t be saved: ${field ? `the server refused ${field.replaceAll('_', ' ')}` : 'the server refused them'}.`;
}
