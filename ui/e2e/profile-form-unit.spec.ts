import { create } from '@bufbuild/protobuf';
import { expect, test } from '@playwright/test';
import { ProfileSchema, Units } from '../src/lib/gen/trackstand/v1/profile_pb';
import { parseAutoPause, parseHeartRate, parsePrivacy, parseUnits, parseWheel, refusalMessage, zonesFromMax } from '../src/lib/ride/profile-form';

// The settings forms' parsing (design § 3, § 9): bounds are the proto's, the message names the field.

function form(fields: Record<string, string>): FormData {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.append(k, v);
	return f;
}
const profile = (init: { units?: Units; distanceEvery?: number } = {}) =>
	create(ProfileSchema, { units: init.units ?? Units.METRIC, cues: { distanceEvery: init.distanceEvery ?? 5 } });

test('the wheel: whole millimetres from 1000 to 3000', () => {
	expect(parseWheel(form({ wheel_mm: '2105' }))).toEqual({ wheelMm: 2105, errors: {} });
	for (const bad of ['999', '3001', '', '21.5', 'abc', '-2000']) {
		expect(parseWheel(form({ wheel_mm: bad })).errors, bad).toEqual({ wheel_mm: 'Enter a whole number from 1000 to 3000' });
	}
});

test('units: changing them converts the distance cue interval to whole units, within 1 to 100', () => {
	expect(parseUnits(form({ units: 'imperial' }), profile({ distanceEvery: 5 }))).toMatchObject({ units: Units.IMPERIAL, distanceEvery: 3, errors: {} });
	expect(parseUnits(form({ units: 'metric' }), profile({ units: Units.IMPERIAL, distanceEvery: 3 }))).toMatchObject({ units: Units.METRIC, distanceEvery: 5 });
	expect(parseUnits(form({ units: 'metric' }), profile({ units: Units.IMPERIAL, distanceEvery: 100 }))).toMatchObject({ distanceEvery: 100 });
	expect(parseUnits(form({ units: 'imperial' }), profile({ distanceEvery: 1 }))).toMatchObject({ distanceEvery: 1 });
	// Unchanged units leave the interval alone.
	expect(parseUnits(form({ units: 'metric' }), profile({ distanceEvery: 7 }))).toMatchObject({ units: Units.METRIC, distanceEvery: 7 });
	expect(parseUnits(form({ units: 'furlongs' }), profile()).errors).toEqual({ units: 'Choose metric or imperial' });
});

test('heart rate: the maximum from 100 to 230 and five ascending whole-number floors', () => {
	const ok = { max_hr: '190', zone_floor_1: '95', zone_floor_2: '114', zone_floor_3: '133', zone_floor_4: '152', zone_floor_5: '171' };
	expect(parseHeartRate(form(ok))).toEqual({ maxHr: 190, zoneFloors: [95, 114, 133, 152, 171], errors: {} });
	expect(parseHeartRate(form({ ...ok, max_hr: '99' })).errors).toEqual({ max_hr: 'Enter a whole number from 100 to 230' });
	expect(parseHeartRate(form({ ...ok, max_hr: '231' })).errors).toEqual({ max_hr: 'Enter a whole number from 100 to 230' });
	expect(parseHeartRate(form({ ...ok, zone_floor_3: '114' })).errors).toEqual({ zone_floor_3: 'Each zone must start above the one before' });
	expect(parseHeartRate(form({ ...ok, zone_floor_2: 'x' })).errors).toEqual({ zone_floor_2: 'Enter a whole number of beats per minute' });
});

test('the zones from the maximum: 50, 60, 70, 80 and 90 %, rounded', () => {
	expect(zonesFromMax(190)).toEqual([95, 114, 133, 152, 171]);
	expect(zonesFromMax(185)).toEqual([93, 111, 130, 148, 167]);
});

test('auto-pause is a checkbox', () => {
	expect(parseAutoPause(form({ auto_pause: 'on' }))).toBe(true);
	expect(parseAutoPause(form({}))).toBe(false);
});

test('privacy: distances 0 to 5000 m, expiry 1 to 24 h', () => {
	expect(parsePrivacy(form({ start_hide_m: '0', end_hide_m: '5000', link_expiry_h: '1' }))).toEqual({
		privacy: { startHideM: 0, endHideM: 5000, linkExpiryH: 1 },
		errors: {}
	});
	expect(parsePrivacy(form({ start_hide_m: '5001', end_hide_m: '-1', link_expiry_h: '25' })).errors).toEqual({
		start_hide_m: 'Enter a whole number of metres from 0 to 5000',
		end_hide_m: 'Enter a whole number of metres from 0 to 5000',
		link_expiry_h: 'Enter a whole number of hours from 1 to 24'
	});
	expect(parsePrivacy(form({ start_hide_m: '', end_hide_m: '500', link_expiry_h: '0' })).errors).toMatchObject({
		start_hide_m: 'Enter a whole number of metres from 0 to 5000',
		link_expiry_h: 'Enter a whole number of hours from 1 to 24'
	});
});

test('an API refusal reads as a form-level message; a stale or unexpected error does not', () => {
	const refused = (code: number) => Object.assign(new Error('x'), { code });
	expect(refusalMessage(refused(3))).toBe("These settings couldn't be saved: the server refused them.");
	expect(refusalMessage(refused(9))).toBe("These settings couldn't be saved: the server refused them.");
	expect(refusalMessage(refused(13))).toBeUndefined();
	expect(refusalMessage(new TypeError('boom'))).toBeUndefined();
	expect(refusalMessage(null)).toBeUndefined();
	const named = Object.assign(new Error('x'), {
		code: 3,
		findDetails: () => [{ violations: [{ field: { elements: [{ fieldName: 'privacy' }, { fieldName: 'start_hide_m' }] } }] }]
	});
	expect(refusalMessage(named)).toBe("These settings couldn't be saved: the server refused privacy.start hide m.");
});
