import { clone, create } from '@bufbuild/protobuf';
import { TimestampSchema, type Timestamp } from '@bufbuild/protobuf/wkt';
import { toHttpError } from '@hom3lab/tenant-kit-server';
import { fail } from '@sveltejs/kit';
import { CueRulesSchema, ProfileSchema, Units } from '../../../lib/gen/trackstand/v1/profile_pb.js';
import { parseCues, READOUT_METRICS } from '../../../lib/ride/cue-form.js';
import { rides } from '../../../lib/server/json.js';
import type { Actions, PageServerLoad } from './$types';

// "Your settings were changed on another device. Those are shown now." (design § 3).
const STALE = 'Your settings were changed on another device. Those are shown now.';

/** updated_at as one form field: the version this edit starts from; empty for a rider who never saved. */
const versionOf = (t: Timestamp | undefined) => (t ? `${t.seconds}:${t.nanos}` : '');
function versionFrom(raw: unknown): Timestamp | undefined {
	const m = /^(\d+):(\d+)$/.exec(String(raw ?? ''));
	return m ? create(TimestampSchema, { seconds: BigInt(m[1]), nanos: Number(m[2]) }) : undefined;
}

/** The API refused the save because the stored profile is newer than the one the form started from. */
const isStale = (err: unknown) => (err as { rawMessage?: unknown } | null)?.rawMessage === 'stale_profile';

export const load: PageServerLoad = async (event) => {
	try {
		const { profile } = await rides(event).getProfile({});
		const cues = profile?.cues;
		return {
			version: versionOf(profile?.updatedAt),
			units: profile?.units === Units.IMPERIAL ? ('imperial' as const) : ('metric' as const),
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
			}
		};
	} catch (err) {
		throw toHttpError(err);
	}
};

export const actions: Actions = {
	// Saves the cue section; the rest of the profile is saved as the API holds it. Straight to the API: this page is
	// online and server-rendered, so no outbox.
	cues: async (event) => {
		const form = await event.request.formData();
		const api = rides(event);
		let current;
		try {
			current = (await api.getProfile({})).profile ?? create(ProfileSchema);
		} catch (err) {
			throw toHttpError(err);
		}
		const { cues, errors } = parseCues(form, current.cues ?? create(CueRulesSchema));
		if (Object.keys(errors).length > 0) return fail(400, { errors, values: Object.fromEntries(entries(form)) });
		const profile = clone(ProfileSchema, current);
		profile.cues = cues;
		try {
			await api.saveProfile({ profile, baseUpdatedAt: versionFrom(form.get('version')) });
		} catch (err) {
			// The page is rendered again with what the API holds.
			if (isStale(err)) return fail(409, { stale: STALE });
			throw toHttpError(err);
		}
		return { saved: true };
	}
};

/** The text fields and the ticked boxes as the browser posted them, to show again beside a message. */
function* entries(form: FormData): Generator<[string, string | string[]]> {
	for (const key of new Set(form.keys())) {
		if (key === 'version') continue;
		const all = form.getAll(key).map(String);
		yield [key, key === 'readout_metric' ? all : all[0]];
	}
}
