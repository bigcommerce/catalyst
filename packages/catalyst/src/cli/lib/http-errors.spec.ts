import { HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';

import { UserActionableError } from './errors';
import {
  assertInfrastructureApiAccess,
  extractApiErrorMessage,
  httpError,
  isEndpointNotEnabled,
} from './http-errors';

describe('extractApiErrorMessage', () => {
  test('prefers the server detail', () => {
    expect(
      extractApiErrorMessage({ title: 'Bad Request', detail: 'The domain is already claimed.' }),
    ).toBe('The domain is already claimed.');
  });

  test('falls back to the title when there is no detail', () => {
    expect(extractApiErrorMessage({ title: 'Not Found' })).toBe('Not Found');
  });

  test('enriches the headline with field-level errors', () => {
    expect(
      extractApiErrorMessage({
        title: 'Invalid request.',
        errors: { name: 'must be at least 3 characters' },
      }),
    ).toBe('Invalid request. (name: must be at least 3 characters)');
  });

  test('returns field errors alone when there is no title or detail', () => {
    expect(extractApiErrorMessage({ errors: { name: 'is required' } })).toBe('name: is required');
  });

  test('returns undefined for a body that is not the v3 envelope', () => {
    expect(extractApiErrorMessage(null)).toBeUndefined();
    expect(extractApiErrorMessage('oops')).toBeUndefined();
    expect(extractApiErrorMessage({ unrelated: true })).toBeUndefined();
  });
});

describe('httpError', () => {
  test('surfaces the API body message on a 4xx', async () => {
    const response = HttpResponse.json(
      { title: 'Bad Request', detail: 'The project name is already in use.' },
      { status: 400 },
    );

    const error = await httpError(response, 'Failed to create project');

    // A 4xx is a clear, user-actionable response — no Correlation ID/support framing.
    expect(error).toBeInstanceOf(UserActionableError);
    expect(error.message).toBe('Failed to create project: The project name is already in use.');
  });

  test('surfaces the API body message on a 5xx but keeps it a plain Error', async () => {
    const response = HttpResponse.json(
      { title: 'Bad Gateway', detail: 'Upstream is unavailable.' },
      { status: 502 },
    );

    const error = await httpError(response, 'Failed to fetch logs');

    // A 5xx is a server-side failure worth escalating — stays a plain Error so
    // the top-level handler keeps the Correlation ID + support framing.
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UserActionableError);
    expect(error.message).toBe('Failed to fetch logs: Upstream is unavailable.');
  });

  test('falls back to user-actionable copy for a 4xx with an empty body', async () => {
    const response = new HttpResponse(null, { status: 403 });

    const error = await httpError(response, 'Failed to fetch projects');

    expect(error).toBeInstanceOf(UserActionableError);
    expect(error.message).toBe(
      'Failed to fetch projects: The request was forbidden. Your access token may be missing a required scope — re-run `catalyst auth login`, or add the scope to your API account.',
    );
  });

  test('falls back to transient copy for a 5xx with an empty body', async () => {
    const response = new HttpResponse(null, { status: 500 });

    const error = await httpError(response, 'Failed to fetch logs');

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UserActionableError);
    expect(error.message).toBe(
      'Failed to fetch logs: Something went wrong on our end. Please try again. If the issue persists, contact support.',
    );
  });

  test('falls back gracefully when the body is unparseable JSON', async () => {
    const response = new HttpResponse('<html>Bad Gateway</html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });

    const error = await httpError(response, 'Failed to upload bundle');

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UserActionableError);
    expect(error.message).toBe(
      'Failed to upload bundle: The API gateway could not get a valid response from an upstream service. Please try again. If the issue persists, contact support.',
    );
  });

  test('tells the user how long to wait on a 429 using X-Retry-After', async () => {
    const response = new HttpResponse(null, { status: 429, headers: { 'X-Retry-After': '7' } });

    const error = await httpError(response, 'Failed to fetch projects');

    expect(error).toBeInstanceOf(UserActionableError);
    expect(error.message).toBe(
      'Failed to fetch projects: Too many requests. Wait 7 seconds and try again.',
    );
  });

  test('falls back to X-Rate-Limit-Time-Reset-Ms on a 429', async () => {
    const response = new HttpResponse('Too many requests on this endpoint. Quota was exceeded', {
      status: 429,
      headers: { 'X-Rate-Limit-Time-Reset-Ms': '1500' },
    });

    const error = await httpError(response, 'Failed to fetch projects');

    expect(error.message).toBe(
      'Failed to fetch projects: Too many requests. Wait 2 seconds and try again.',
    );
  });

  test('uses generic 429 copy when the API sends no retry hint', async () => {
    const error = await httpError(new HttpResponse(null, { status: 429 }), 'Failed to fetch logs');

    expect(error.message).toBe(
      'Failed to fetch logs: Too many requests. Wait a moment and try again.',
    );
  });

  test('explains a 423 as an unavailable store when the body is empty', async () => {
    const error = await httpError(new HttpResponse(null, { status: 423 }), 'Failed to deploy');

    expect(error).toBeInstanceOf(UserActionableError);
    expect(error.message).toContain('suspended, under maintenance, or its trial may have expired');
  });

  test('prefers the API message on a 423 (suspended / maintenance / trial expired)', async () => {
    const response = HttpResponse.json(
      { status: 423, title: 'The store is suspended.' },
      { status: 423 },
    );

    const error = await httpError(response, 'Failed to deploy');

    expect(error.message).toBe('Failed to deploy: The store is suspended.');
  });

  test.each([
    [409, 'conflicts with the current state'],
    [412, 'cannot be processed in the current state'],
    [422, 'could not be processed'],
  ])('has specific copy for an empty %i', async (status, expected) => {
    const error = await httpError(new HttpResponse(null, { status }), 'Failed');

    expect(error).toBeInstanceOf(UserActionableError);
    expect(error.message).toContain(expected);
  });

  test('keeps a 504 a plain Error with gateway-timeout copy', async () => {
    const error = await httpError(new HttpResponse(null, { status: 504 }), 'Failed to fetch logs');

    expect(error).not.toBeInstanceOf(UserActionableError);
    expect(error.message).toContain('timed out waiting for an upstream service');
  });

  test('keeps a 501 a plain Error', async () => {
    const error = await httpError(new HttpResponse(null, { status: 501 }), 'Failed');

    expect(error).not.toBeInstanceOf(UserActionableError);
    expect(error.message).toContain('not supported yet');
  });
});

describe('isEndpointNotEnabled', () => {
  test('is true for a 404 with no body and leaves the body readable', async () => {
    const response = new Response(null, { status: 404 });

    await expect(isEndpointNotEnabled(response)).resolves.toBe(true);
    await expect(response.text()).resolves.toBe('');
  });

  test('is false for a 404 that carries any body', async () => {
    await expect(
      isEndpointNotEnabled(new Response('{"title":"Not found"}', { status: 404 })),
    ).resolves.toBe(false);
    await expect(
      isEndpointNotEnabled(new Response('The route is not found, check the URL', { status: 404 })),
    ).resolves.toBe(false);
  });

  test('is false for other statuses', async () => {
    await expect(isEndpointNotEnabled(new Response(null, { status: 403 }))).resolves.toBe(false);
    await expect(isEndpointNotEnabled(new Response(null, { status: 500 }))).resolves.toBe(false);
  });
});

describe('assertInfrastructureApiAccess', () => {
  test('throws a missing-scope error on 403, naming the scopes', async () => {
    const error = await assertInfrastructureApiAccess(
      new Response(null, { status: 403 }),
      'Infrastructure Projects',
      ['store_infrastructure_projects_manage'],
    ).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(UserActionableError);
    expect(error).toHaveProperty(
      'message',
      expect.stringContaining('store_infrastructure_projects_manage'),
    );
    expect(error).toHaveProperty('message', expect.not.stringContaining('not enabled'));
  });

  test.each(["You don't have a required scope to access the endpoint", 'Forbidden'])(
    'treats a 403 titled "%s" as a missing scope',
    async (title) => {
      const response = HttpResponse.json({ status: 403, title }, { status: 403 });

      await expect(assertInfrastructureApiAccess(response, 'X', ['a_scope'])).rejects.toThrow(
        'a_scope',
      );
    },
  );

  test('does not call a non-JSON 403 (a WAF or proxy block page) a missing scope', async () => {
    const response = new Response('<html><body>Access denied</body></html>', {
      status: 403,
      headers: { 'Content-Type': 'text/html' },
    });

    await expect(assertInfrastructureApiAccess(response, 'X', [])).resolves.toBeUndefined();
  });

  test('leaves a 403 with its own upstream reason for the caller to surface', async () => {
    const response = HttpResponse.json(
      { status: 403, title: 'This domain is owned by another store.' },
      { status: 403 },
    );

    await expect(assertInfrastructureApiAccess(response, 'X', [])).resolves.toBeUndefined();
    // The body is still readable for the caller's own error handling.
    await expect(response.json()).resolves.toMatchObject({
      title: 'This domain is owned by another store.',
    });
  });

  test('throws a not-enabled error on a bare 404', async () => {
    await expect(
      assertInfrastructureApiAccess(new Response(null, { status: 404 }), 'Infrastructure Logs', []),
    ).rejects.toThrow('Infrastructure Logs API not enabled');
  });

  test('does nothing for other responses', async () => {
    await expect(
      assertInfrastructureApiAccess(new Response('{}', { status: 404 }), 'X', []),
    ).resolves.toBeUndefined();
    await expect(
      assertInfrastructureApiAccess(new Response('{}', { status: 200 }), 'X', []),
    ).resolves.toBeUndefined();
  });
});
