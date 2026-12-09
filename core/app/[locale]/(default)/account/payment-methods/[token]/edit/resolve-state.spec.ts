import { describe, expect, it } from 'vitest';

import { resolveStateOrProvince } from './resolve-state';

const countries = [
  {
    code: 'US',
    statesOrProvinces: [
      { name: 'Texas', abbreviation: 'TX' },
      { name: 'New York', abbreviation: 'NY' },
    ],
  },
  { code: 'HK', statesOrProvinces: [] },
];

describe('resolveStateOrProvince', () => {
  it.each(['Texas', 'texas', ' TEXAS ', 'TX', 'tx'])(
    'saves %j as the state name the API expects, with its code',
    (typed) => {
      expect(resolveStateOrProvince(countries, 'US', typed)).toEqual({
        stateOrProvince: 'Texas',
        stateOrProvinceCode: 'TX',
      });
    },
  );

  it("rejects text that is not one of the country's states", () => {
    expect(resolveStateOrProvince(countries, 'US', 'Texass')).toBeUndefined();
    expect(resolveStateOrProvince(countries, 'US', 'Ontario')).toBeUndefined();
  });

  it('keeps the text as typed for a country without a list of states', () => {
    expect(resolveStateOrProvince(countries, 'HK', 'Kowloon')).toEqual({
      stateOrProvince: 'Kowloon',
      stateOrProvinceCode: null,
    });
    expect(resolveStateOrProvince(countries, 'ZZ', 'Somewhere')).toEqual({
      stateOrProvince: 'Somewhere',
      stateOrProvinceCode: null,
    });
  });

  it('sends no state when the field is empty', () => {
    expect(resolveStateOrProvince(countries, 'US', '')).toEqual({
      stateOrProvince: null,
      stateOrProvinceCode: null,
    });
    expect(resolveStateOrProvince(countries, 'US', undefined)).toEqual({
      stateOrProvince: null,
      stateOrProvinceCode: null,
    });
  });
});
