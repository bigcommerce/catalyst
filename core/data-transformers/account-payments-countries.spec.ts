import { describe, expect, it } from 'vitest';

import { toAccountPaymentsMicroappCountries } from './account-payments-countries';

describe('toAccountPaymentsMicroappCountries', () => {
  it('maps countries and their states to the shape the add form expects', () => {
    expect(
      toAccountPaymentsMicroappCountries([
        {
          code: 'CA',
          name: 'Canada',
          statesOrProvinces: [{ abbreviation: 'ON', name: 'Ontario' }],
        },
        { code: 'HK', name: 'Hong Kong', statesOrProvinces: [] },
      ]),
    ).toEqual([
      {
        code: 'CA',
        label: 'Canada',
        value: 'CA',
        states: [{ code: 'ON', name: 'Ontario', value: 'ON' }],
      },
      { code: 'HK', label: 'Hong Kong', value: 'HK', states: [] },
    ]);
  });

  it('leaves out the US armed forces regions that share one abbreviation', () => {
    const [unitedStates] = toAccountPaymentsMicroappCountries([
      {
        code: 'US',
        name: 'United States',
        statesOrProvinces: [
          { abbreviation: 'AE', name: 'Armed Forces Africa' },
          { abbreviation: 'AE', name: 'Armed Forces Europe' },
          { abbreviation: 'TX', name: 'Texas' },
        ],
      },
    ]);

    expect(unitedStates?.states.map(({ name }) => name)).toEqual(['Armed Forces Europe', 'Texas']);
  });
});
