import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { server } from '../../../tests/mocks/node';

import { createProject, hasProjectsAccess } from './project';

const API = { storeHash: 'store', accessToken: 'token', apiHost: 'api.example.com' };
const CREATE_PROJECT_URL = 'https://:apiHost/stores/:storeHash/v3/infrastructure/projects';

const NOT_ENABLED_MESSAGE =
  'Infrastructure Projects API not enabled. If you are part of the beta, contact support@bigcommerce.com to enable it.';

describe('hasProjectsAccess', () => {
  const check = () => hasProjectsAccess(API.storeHash, API.accessToken, API.apiHost);

  it('is true when the projects API answers 200', async () => {
    server.use(http.get(CREATE_PROJECT_URL, () => HttpResponse.json({ data: [] })));

    await expect(check()).resolves.toBe(true);
  });

  it('is false on a bare 404 (feature flag off)', async () => {
    server.use(http.get(CREATE_PROJECT_URL, () => new HttpResponse(null, { status: 404 })));

    await expect(check()).resolves.toBe(false);
  });

  // A missing scope must not read as "this store has no access".
  it('throws a missing-scope error on 403 rather than reporting no access', async () => {
    server.use(http.get(CREATE_PROJECT_URL, () => new HttpResponse(null, { status: 403 })));

    await expect(check()).rejects.toThrow(
      'missing a required scope for the Infrastructure Projects API',
    );
  });
});

describe('createProject', () => {
  // api-proxy answers 403 when the token lacks a projects scope, and a bare 404
  // (no JSON envelope) when the Infrastructure Projects feature flag is off.
  // They need different guidance: re-scope the token vs. join the beta.
  it('tells the user their token is missing a scope on 403', async () => {
    server.use(
      http.post(CREATE_PROJECT_URL, () =>
        HttpResponse.json(
          { status: 403, title: "You don't have a required scope to access the endpoint" },
          { status: 403 },
        ),
      ),
    );

    await expect(
      createProject('my-project', API.storeHash, API.accessToken, API.apiHost),
    ).rejects.toThrow(
      'missing a required scope for the Infrastructure Projects API. Grant one of: store_infrastructure_projects_manage',
    );
  });

  it('surfaces the not-enabled guidance on a bare 404 (feature flag off)', async () => {
    server.use(http.post(CREATE_PROJECT_URL, () => new HttpResponse(null, { status: 404 })));

    await expect(
      createProject('my-project', API.storeHash, API.accessToken, API.apiHost),
    ).rejects.toThrow(NOT_ENABLED_MESSAGE);
  });

  it('does not report not-enabled for a 404 that carries an error body', async () => {
    server.use(
      http.post(CREATE_PROJECT_URL, () =>
        HttpResponse.json({ title: 'Store abc does not exist' }, { status: 404 }),
      ),
    );

    await expect(
      createProject('my-project', API.storeHash, API.accessToken, API.apiHost),
    ).rejects.toThrow('Failed to create project: Store abc does not exist');
  });
});
