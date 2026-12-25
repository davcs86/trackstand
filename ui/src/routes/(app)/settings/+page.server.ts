import { clone, create } from '@bufbuild/protobuf';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { error, fail } from '@sveltejs/kit';
import { CueRulesSchema, PrivacySchema, ProfileSchema, Units, type Profile } from '../../../lib/gen/trackstand/v1/profile_pb.js';
import { parseCues, READOUT_METRICS } from '../../../lib/ride/cue-form.js';
import {
	isStale,
	parseAutoPause,
	parseHeartRate,
	parsePrivacy,
	parseUnits,
	parseWheel,
	refusalMessage,
	STALE,
	versionFrom,
	versionOf,
	zonesFromMax,
	ZONES,
	type Errors
} from '../../../lib/ride/profile-form.js';
import { rides } from '../../../lib/server/json.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Sharing privacy (design § 9) is for people who can share. */
const canShare = async (event: { locals: App.Locals }) =>
	(await event.locals.user)?.permissions.includes('share:write') ?? false;

export const load: PageServerLoad = async (event) => {
	const shares = await canShare(event);
	try {
		const { profile } = await rides(event).getProfile({});
		const cues = profile?.cues;
		return {
			version: versionOf(profile?.updatedAt),
			units: profile?.units === Units.IMPERIAL ? ('imperial' as const) : ('metric' as const),
			wheelMm: profile?.wheelMm ?? 2105,
			maxHr: profile?.maxHr ?? 190,
			zoneFloors: profile && profile.zoneFloors.length === 5 ? profile.zoneFloors : zonesFromMax(190),
			autoPause: profile?.autoPause ?? true,
			cues: {
				distanceOn: cues?.distanceOn ?? false,
				distanceEvery: cues?.distanceEvery ?? 5,
				timeOn: cues?.timeOn ?? false,
				timeEveryMin: cues?.timeEveryMin ?? 10,
				zoneOn: cues?.zoneOn ?? false,
				sensorOn: cues?.sensorOn ?? false,
				readoutOn: cues?.readoutOn ?? false,
				readoutEveryMin: cues?.readoutEveryMin ?? 5,
				readoutMetrics: READOUT_METRICS.filter((m) => cues?.readoutMetrics.includes(m.metric)).map((m) => m.value)
			},
			privacy: shares
				? {
						startHideM: profile?.privacy?.startHideM ?? 500,
						endHideM: profile?.privacy?.endHideM ?? 500,
						linkExpiryH: profile?.privacy?.linkExpiryH ?? 24
					}
				: undefined
		};
	} catch (err) {
		throw toHttpError(err);
	}
};

/** What one section's parse gives: the profile changed, or the field errors to show. */
type Parsed = { errors: Errors; apply: (p: Profile) => void };

/**
 * Saves one section: the rest of the profile is saved as the API holds it, as one SaveProfile from the version the form
 * started from. Straight to the API: this page is online and server-rendered, so no outbox, and the phone's local
 * profile is refetched at its next online start.
 */
async function save(event: RequestEvent, section: string, parse: (form: FormData, current: Profile) => Parsed) {
	const form = await event.request.formData();
	const api = rides(event);
	let current;
	try {
		current = (await api.getProfile({})).profile ?? create(ProfileSchema);
	} catch (err) {
		throw toHttpError(err);
	}
	const { errors, apply } = parse(form, current);
	if (Object.keys(errors).length > 0) return fail(400, { section, errors, values: Object.fromEntries(entries(form)) });
	const profile = clone(ProfileSchema, current);
	apply(profile);
	try {
		await api.saveProfile({ profile, baseUpdatedAt: versionFrom(form.get('version')) });
	} catch (err) {
		// The page is rendered again with what the API holds.
		if (isStale(err)) return fail(409, { section, stale: STALE });
		// A refusal of the values themselves is shown in the section; anything else stays an error page.
		const refused = refusalMessage(err);
		if (refused) return fail(400, { section, refused, values: Object.fromEntries(entries(form)) });
		throw toHttpError(err);
	}
	return { section, saved: true };
}

export const actions: Actions = {
	cues: (event) =>
		save(event, 'cues', (form, current) => {
			const { cues, errors } = parseCues(form, current.cues ?? create(CueRulesSchema));
			return { errors, apply: (p) => void (p.cues = cues) };
		}),

	// Changing units converts the distance cue interval so it keeps its meaning.
	units: (event) =>
		save(event, 'units', (form, current) => {
			const { units, distanceEvery, errors } = parseUnits(form, current);
			return {
				errors,
				apply: (p) => {
					p.units = units;
					p.cues = clone(CueRulesSchema, p.cues ?? create(CueRulesSchema));
					p.cues.distanceEvery = distanceEvery;
				}
			};
		}),

	// One field; saving it is the rider's confirmation of the wheel (the ride screen asks a static ride for it before Start).
	wheel: (event) =>
		save(event, 'wheel', (form) => {
			const { wheelMm, errors } = parseWheel(form);
			return {
				errors,
				apply: (p) => {
					p.wheelMm = wheelMm;
					p.wheelConfirmed = true;
				}
			};
		}),

	heart: async (event) => {
		// "Set from maximum heart rate" fills the floors and shows them again, unsaved and editable.
		const peek = (await event.request.clone().formData()) as FormData;
		if (peek.get('intent') === 'fill') {
			const max = Number(peek.get('max_hr'));
			const values: Record<string, string> = Object.fromEntries(entries(peek)) as Record<string, string>;
			if (!/^\d+$/.test(String(peek.get('max_hr'))) || max < 100 || max > 230) {
				return fail(400, { section: 'heart', errors: { max_hr: 'Enter a whole number from 100 to 230' }, values });
			}
			zonesFromMax(max).forEach((f, i) => (values[`zone_floor_${ZONES[i]}`] = String(f)));
			return { section: 'heart', filled: true, values };
		}
		return save(event, 'heart', (form) => {
			const { maxHr, zoneFloors, errors } = parseHeartRate(form);
			return {
				errors,
				apply: (p) => {
					p.maxHr = maxHr;
					p.zoneFloors = zoneFloors;
				}
			};
		});
	},

	autopause: (event) =>
		save(event, 'autopause', (form) => ({
			errors: {},
			apply: (p) => void (p.autoPause = parseAutoPause(form))
		})),

	privacy: async (event) => {
		if (!(await canShare(event))) error(404, 'Not found');
		return save(event, 'privacy', (form) => {
			const { privacy, errors } = parsePrivacy(form);
			return { errors, apply: (p) => void (p.privacy = create(PrivacySchema, privacy)) };
		});
	}
};

/** The text fields and the ticked boxes as the browser posted them, to show again beside a message. */
function* entries(form: FormData): Generator<[string, string | string[]]> {
	for (const key of new Set(form.keys())) {
		if (key === 'version' || key === 'intent') continue;
		const all = form.getAll(key).map(String);
		yield [key, key === 'readout_metric' ? all : all[0]];
	}
}
