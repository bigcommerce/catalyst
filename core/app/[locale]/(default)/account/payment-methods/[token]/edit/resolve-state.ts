interface Country {
  code: string;
  statesOrProvinces: Array<{ name: string; abbreviation: string }>;
}

export interface ResolvedState {
  stateOrProvince: string | null;
  stateOrProvinceCode: string | null;
}

const normalize = (value: string) => value.trim().toLowerCase();

// The form takes the state as text, but for a country with a list of states the API only accepts
// a state's name exactly as it is in that list. Matches what the shopper typed against the names
// and abbreviations, ignoring case, so "TX" and "texas" both save as "Texas". Returns undefined
// when the country has states and the text is none of them.
export function resolveStateOrProvince(
  countries: Country[],
  countryCode: string,
  stateOrProvince: string | undefined,
): ResolvedState | undefined {
  const typed = stateOrProvince?.trim() ?? '';
  const states = countries.find(({ code }) => code === countryCode)?.statesOrProvinces ?? [];

  if (typed === '' || states.length === 0) {
    return { stateOrProvince: typed === '' ? null : typed, stateOrProvinceCode: null };
  }

  const match = states.find(
    ({ name, abbreviation }) =>
      normalize(name) === normalize(typed) || normalize(abbreviation) === normalize(typed),
  );

  return match && { stateOrProvince: match.name, stateOrProvinceCode: match.abbreviation };
}
