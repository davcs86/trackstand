// The cue section of the settings form (design § 5) as the CueRules the API stores: each rule a checkbox and an
// interval, the readout's metrics checkboxes. Bounds are the proto's.
import { create } from '@bufbuild/protobuf';
import { CueRulesSchema, ReadoutMetric, type CueRules } from '../gen/trackstand/v1/profile_pb';

/** The proto's protovalidate upper bounds (profile.proto, lower bound 1); e2e/profile-bounds-unit.spec.ts ties them to the descriptor. */
export const CUE_BOUNDS = { distance_every: 100, time_every_min: 120, readout_every_min: 60 } as const;

export const READOUT_METRICS = [
	{ value: 'speed', label: 'Speed', metric: ReadoutMetric.SPEED },
	{ value: 'heart_rate', label: 'Heart rate', metric: ReadoutMetric.HEART_RATE },
	{ value: 'cadence', label: 'Cadence', metric: ReadoutMetric.CADENCE },
	{ value: 'power', label: 'Power', metric: ReadoutMetric.POWER }
] as const;

/** The form's field name for each message error, as `errors` keys it. */
export type CueErrors = Partial<Record<'distance_every' | 'time_every_min' | 'readout_every_min' | 'readout_metric', string>>;

/** The rules the form posts; `current` supplies the interval of a rule whose box is unticked and whose field is blank. */
export function parseCues(form: FormData, current: CueRules): { cues: CueRules; errors: CueErrors } {
	const errors: CueErrors = {};
	const interval = (field: 'distance_every' | 'time_every_min' | 'readout_every_min', max: number, kept: number): number => {
		const raw = String(form.get(field) ?? '').trim();
		if (raw === '' && form.get(field.replace(/_every.*/, '_on')) === null) return kept;
		if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) {
			errors[field] = `Enter a whole number from 1 to ${max}`;
			return kept;
		}
		return Number(raw);
	};
	const on = (field: string) => form.get(field) !== null;
	const chosen = new Set(form.getAll('readout_metric').map(String));
	const readoutMetrics = READOUT_METRICS.filter((m) => chosen.has(m.value)).map((m) => m.metric);
	if (on('readout_on') && readoutMetrics.length === 0) errors.readout_metric = 'Choose at least one value to read out';
	const cues = create(CueRulesSchema, {
		distanceOn: on('distance_on'),
		distanceEvery: interval('distance_every', CUE_BOUNDS.distance_every, current.distanceEvery),
		timeOn: on('time_on'),
		timeEveryMin: interval('time_every_min', CUE_BOUNDS.time_every_min, current.timeEveryMin),
		zoneOn: on('zone_on'),
		sensorOn: on('sensor_on'),
		readoutOn: on('readout_on'),
		readoutEveryMin: interval('readout_every_min', CUE_BOUNDS.readout_every_min, current.readoutEveryMin),
		readoutMetrics
	});
	return { cues, errors };
}
