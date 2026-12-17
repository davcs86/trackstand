import { getOption, type DescField } from '@bufbuild/protobuf';
import { expect, test } from '@playwright/test';
import { field as validate, type FieldRules } from '../src/lib/gen/buf/validate/validate_pb';
import { CueRulesSchema, PrivacySchema, ProfileSchema } from '../src/lib/gen/trackstand/v1/profile_pb';
import { CUE_BOUNDS } from '../src/lib/ride/cue-form';
import { BOUNDS, ZONES } from '../src/lib/ride/profile-form';

// The forms' bounds are the proto's: each constant the forms check is read back from the generated descriptor's
// protovalidate options, so a change in profile.proto fails here until the forms follow.

function rules(desc: { field: Record<string, DescField> }, name: string): FieldRules {
	return getOption(desc.field[name], validate);
}
const uint32 = (r: FieldRules) => (r.type.case === 'uint32' ? r.type.value : undefined);
const range = (r: FieldRules) => {
	const u = uint32(r);
	return { min: u?.greaterThan.case === 'gte' ? u.greaterThan.value : 0, max: u?.lessThan.case === 'lte' ? u.lessThan.value : undefined };
};

test('the profile bounds the settings forms check are the proto\'s', () => {
	expect(range(rules(ProfileSchema, 'wheelMm'))).toEqual(BOUNDS.wheelMm);
	expect(range(rules(ProfileSchema, 'maxHr'))).toEqual(BOUNDS.maxHr);
	const floors = rules(ProfileSchema, 'zoneFloors');
	expect(floors.type.case === 'repeated' && [floors.type.value.minItems, floors.type.value.maxItems]).toEqual([BigInt(BOUNDS.zones), BigInt(BOUNDS.zones)]);
	expect(ZONES.length).toBe(BOUNDS.zones);
	expect(range(rules(PrivacySchema, 'startHideM'))).toEqual(BOUNDS.hideM);
	expect(range(rules(PrivacySchema, 'endHideM'))).toEqual(BOUNDS.hideM);
	expect(range(rules(PrivacySchema, 'linkExpiryH'))).toEqual(BOUNDS.linkExpiryH);
});

test('the cue bounds the settings form checks are the proto\'s', () => {
	for (const [name, key] of [['distanceEvery', 'distance_every'], ['timeEveryMin', 'time_every_min'], ['readoutEveryMin', 'readout_every_min']] as const) {
		expect(range(rules(CueRulesSchema, name)), name).toEqual({ min: 1, max: CUE_BOUNDS[key] });
	}
});
