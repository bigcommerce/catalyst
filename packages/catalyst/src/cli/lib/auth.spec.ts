import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { server } from '../../../tests/mocks/node';

import {
  DEFAULT_LOGIN_URL,
  DEVICE_OAUTH_CLIENT_ID,
  DEVICE_OAUTH_SCOPES,
  pollDeviceToken,
  requestDeviceCode,
  resolveDeviceOAuthClientId,
  waitForDeviceToken,
} from './auth';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const CLI_API_ORIGIN = 'https://cxm-prd.bigcommerceapp.com';
const CLI_CONFIG_URL = `${CLI_API_ORIGIN}/.well-known/catalyst-cli.json`;

describe('resolveDeviceOAuthClientId', () => {
  test('returns the client ID served by the CLI API', async () => {
    server.use(http.get(CLI_CONFIG_URL, () => HttpResponse.json({ client_id: 'rotated-id' })));

    await expect(resolveDeviceOAuthClientId(CLI_API_ORIGIN)).resolves.toBe('rotated-id');
  });

  test('looks the document up on the given origin', async () => {
    server.use(
      http.get('https://cli-api.example.com/.well-known/catalyst-cli.json', () =>
        HttpResponse.json({ client_id: 'other-env-id' }),
      ),
    );

    await expect(resolveDeviceOAuthClientId('https://cli-api.example.com')).resolves.toBe(
      'other-env-id',
    );
  });

  test('falls back to the bundled client ID when the endpoint is missing', async () => {
    await expect(resolveDeviceOAuthClientId(CLI_API_ORIGIN)).resolves.toBe(DEVICE_OAUTH_CLIENT_ID);
  });

  test('falls back to the bundled client ID on a network error', async () => {
    server.use(http.get(CLI_CONFIG_URL, () => HttpResponse.error()));

    await expect(resolveDeviceOAuthClientId(CLI_API_ORIGIN)).resolves.toBe(DEVICE_OAUTH_CLIENT_ID);
  });

  test.each([
    ['a non-JSON body', () => new HttpResponse('<html></html>', { status: 200 })],
    ['a body without client_id', () => HttpResponse.json({ invalid: 'data' })],
    ['an empty client_id', () => HttpResponse.json({ client_id: '  ' })],
  ])('falls back to the bundled client ID on %s', async (_, resolver) => {
    server.use(http.get(CLI_CONFIG_URL, resolver));

    await expect(resolveDeviceOAuthClientId(CLI_API_ORIGIN)).resolves.toBe(DEVICE_OAUTH_CLIENT_ID);
  });
});

describe('requestDeviceCode', () => {
  test('sends the bundled client ID by default and the given one when provided', async () => {
    const clientIds: unknown[] = [];

    server.use(
      http.post('https://login.bigcommerce.com/device/token', async ({ request }) => {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const body = (await request.json()) as Record<string, string>;

        clientIds.push(body.client_id);

        return HttpResponse.json({
          device_code: 'mock-device-code',
          user_code: 'MOCK-CODE',
          verification_uri: 'https://login.bigcommerce.com/device',
          expires_in: 600,
          interval: 5,
        });
      }),
    );

    await requestDeviceCode(DEFAULT_LOGIN_URL);
    await requestDeviceCode(DEFAULT_LOGIN_URL, 'rotated-id');

    expect(clientIds).toEqual([DEVICE_OAUTH_CLIENT_ID, 'rotated-id']);
  });

  test('returns device code response on success', async () => {
    const result = await requestDeviceCode(DEFAULT_LOGIN_URL);

    expect(result).toEqual({
      device_code: 'mock-device-code',
      user_code: 'MOCK-CODE',
      verification_uri: 'https://login.bigcommerce.com/device',
      expires_in: 600,
      interval: 5,
    });
  });

  test('throws on non-OK response', async () => {
    server.use(
      http.post(
        'https://login.bigcommerce.com/device/token',
        () => new HttpResponse(null, { status: 500, statusText: 'Internal Server Error' }),
      ),
    );

    await expect(requestDeviceCode(DEFAULT_LOGIN_URL)).rejects.toThrow(
      'Failed to request device code: Something went wrong on our end. Please try again. If the issue persists, contact support.',
    );
  });

  test('throws on malformed response', async () => {
    server.use(
      http.post('https://login.bigcommerce.com/device/token', () =>
        HttpResponse.json({ invalid: 'data' }),
      ),
    );

    await expect(requestDeviceCode(DEFAULT_LOGIN_URL)).rejects.toThrow();
  });
});

describe('pollDeviceToken', () => {
  test('sends the given client ID', async () => {
    let clientId: unknown;

    server.use(
      http.post('https://login.bigcommerce.com/device/token', async ({ request }) => {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const body = (await request.json()) as Record<string, string>;

        clientId = body.client_id;

        return new HttpResponse(null, { status: 400 });
      }),
    );

    await pollDeviceToken(DEFAULT_LOGIN_URL, 'mock-device-code', 'rotated-id');

    expect(clientId).toBe('rotated-id');
  });

  test('returns null on non-200 response', async () => {
    server.use(
      http.post(
        'https://login.bigcommerce.com/device/token',
        () => new HttpResponse(null, { status: 400 }),
      ),
    );

    const result = await pollDeviceToken(DEFAULT_LOGIN_URL, 'mock-device-code');

    expect(result).toBeNull();
  });

  test('returns credentials on 200 response', async () => {
    const result = await pollDeviceToken(DEFAULT_LOGIN_URL, 'mock-device-code');

    expect(result).toEqual({
      access_token: 'mock-access-token',
      store_hash: 'mock-store-hash',
      context: 'stores/mock-store-hash',
      api_uri: 'https://api.bigcommerce.com',
    });
  });
});

describe('waitForDeviceToken', () => {
  test('polls until success', async () => {
    vi.useFakeTimers();

    let callCount = 0;

    server.use(
      http.post('https://login.bigcommerce.com/device/token', () => {
        callCount += 1;

        if (callCount < 3) {
          return new HttpResponse(null, { status: 400 });
        }

        return HttpResponse.json({
          access_token: 'mock-access-token',
          store_hash: 'mock-store-hash',
          context: 'stores/mock-store-hash',
          api_uri: 'https://api.bigcommerce.com',
        });
      }),
    );

    const promise = waitForDeviceToken(DEFAULT_LOGIN_URL, 'mock-device-code', 1);

    // Advance timers to allow polling
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);

    const result = await promise;

    expect(result).toEqual({
      access_token: 'mock-access-token',
      store_hash: 'mock-store-hash',
      context: 'stores/mock-store-hash',
      api_uri: 'https://api.bigcommerce.com',
    });

    vi.useRealTimers();
  });
});

describe('constants', () => {
  test('DEVICE_OAUTH_CLIENT_ID is the bundled fallback', () => {
    expect(DEVICE_OAUTH_CLIENT_ID).toBe('b8063bu6hhml4e0lqh22yut63atsbyv');
  });

  test('DEVICE_OAUTH_SCOPES contains expected scopes', () => {
    expect(DEVICE_OAUTH_SCOPES).toContain('store_v2_information');
    expect(DEVICE_OAUTH_SCOPES).toContain('store_infrastructure_deployments_manage');
    expect(DEVICE_OAUTH_SCOPES).toContain('store_infrastructure_logs_read_only');
    expect(DEVICE_OAUTH_SCOPES).toContain('store_infrastructure_projects_manage');
  });

  test('DEFAULT_LOGIN_URL is correct', () => {
    expect(DEFAULT_LOGIN_URL).toBe('https://login.bigcommerce.com');
  });
});
