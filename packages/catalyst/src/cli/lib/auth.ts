import { z } from 'zod';

import { httpError } from './http-errors';

// Bundled copy of the device-flow OAuth client ID. The CLI asks the CLI API for
// the current value first (see `resolveDeviceOAuthClientId`), so a rotation
// doesn't break installed versions; this is only what we fall back to when that
// lookup can't be completed.
export const DEVICE_OAUTH_CLIENT_ID = 'b8063bu6hhml4e0lqh22yut63atsbyv';

export const CLI_CONFIG_WELL_KNOWN_PATH = '/.well-known/catalyst-cli.json';

// The lookup runs before every browser login, so it must never hold one up:
// past this we use the bundled client ID instead.
const CLI_CONFIG_TIMEOUT_MS = 3000;

const CliConfigSchema = z.object({
  client_id: z.string().trim().min(1),
});

export const DEVICE_OAUTH_SCOPES = [
  'store_v2_information',
  'store_v2_products',
  'store_v2_content',
  'store_sites',
  'store_storefront_api',
  'store_infrastructure_deployments_manage',
  'store_infrastructure_logs_read_only',
  'store_infrastructure_projects_manage',
  'store_channel_settings',
].join(' ');

export const DEFAULT_LOGIN_URL = 'https://login.bigcommerce.com';

export const DeviceCodeResponseSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string(),
  expires_in: z.number(),
  interval: z.number(),
});

export const DeviceCodeSuccessSchema = z.object({
  access_token: z.string(),
  store_hash: z.string(),
  context: z.string(),
  api_uri: z.string(),
});

// Resolves the OAuth client ID for the device-code flow from the CLI API's
// well-known document. Never throws: any failure (endpoint missing, offline,
// timeout, malformed body) resolves to the bundled `DEVICE_OAUTH_CLIENT_ID`,
// which is exactly what the CLI used before this lookup existed.
export async function resolveDeviceOAuthClientId(cliApiOrigin: string): Promise<string> {
  try {
    const response = await fetch(`${cliApiOrigin}${CLI_CONFIG_WELL_KNOWN_PATH}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(CLI_CONFIG_TIMEOUT_MS),
    });

    if (!response.ok) {
      return DEVICE_OAUTH_CLIENT_ID;
    }

    const res: unknown = await response.json();

    return CliConfigSchema.parse(res).client_id;
  } catch {
    return DEVICE_OAUTH_CLIENT_ID;
  }
}

export async function requestDeviceCode(loginUrl: string, clientId = DEVICE_OAUTH_CLIENT_ID) {
  const response = await fetch(`${loginUrl}/device/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      scopes: DEVICE_OAUTH_SCOPES,
    }),
  });

  if (!response.ok) {
    throw await httpError(response, 'Failed to request device code');
  }

  const res: unknown = await response.json();

  return DeviceCodeResponseSchema.parse(res);
}

export async function pollDeviceToken(
  loginUrl: string,
  deviceCode: string,
  clientId = DEVICE_OAUTH_CLIENT_ID,
) {
  const response = await fetch(`${loginUrl}/device/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_code: deviceCode,
      client_id: clientId,
    }),
  });

  if (response.status !== 200) {
    return null;
  }

  const res: unknown = await response.json();

  return DeviceCodeSuccessSchema.parse(res);
}

export async function waitForDeviceToken(
  loginUrl: string,
  deviceCode: string,
  interval: number,
  clientId = DEVICE_OAUTH_CLIENT_ID,
): Promise<z.infer<typeof DeviceCodeSuccessSchema>> {
  const credentials = await pollDeviceToken(loginUrl, deviceCode, clientId);

  if (credentials) {
    return credentials;
  }

  await new Promise((resolve) => {
    setTimeout(resolve, interval * 1000);
  });

  return waitForDeviceToken(loginUrl, deviceCode, interval, clientId);
}
