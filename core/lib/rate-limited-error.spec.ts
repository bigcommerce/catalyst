import { RATE_LIMITED_ERROR_DIGEST as CLIENT_DIGEST } from '@bigcommerce/catalyst-client';
import { expect, it } from 'vitest';

import { RATE_LIMITED_ERROR_DIGEST } from './rate-limited-error';

it('matches the digest the client gives rate-limited errors', () => {
  expect(RATE_LIMITED_ERROR_DIGEST).toBe(CLIENT_DIGEST);
});
