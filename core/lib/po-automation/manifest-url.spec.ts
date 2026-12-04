import { describe, expect, it } from 'vitest';

import { getManifestUrl } from './manifest-url';

describe('getManifestUrl', () => {
  it('returns the trimmed value when set', () => {
    expect(getManifestUrl('  https://example.test/manifest.json ')).toBe(
      'https://example.test/manifest.json',
    );
  });

  it('accepts a local http URL', () => {
    expect(getManifestUrl('http://localhost:4020/manifest.json')).toBe(
      'http://localhost:4020/manifest.json',
    );
  });

  it.each([undefined, '', '   '])('returns undefined when unset or blank (%j)', (value) => {
    expect(getManifestUrl(value)).toBeUndefined();
  });
});
