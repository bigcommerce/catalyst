import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { UserActionableError } from './errors';
import {
  CATALYST_CONFIG_FILE,
  DEFAULT_TAG_CACHE_CONFIG,
  formatTagCacheConfig,
  getTagCacheConfig,
} from './tag-cache-config';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tag-cache-config-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const writeConfig = (contents: unknown) =>
  writeFile(
    join(dir, CATALYST_CONFIG_FILE),
    typeof contents === 'string' ? contents : JSON.stringify(contents),
  );

test('defaults match the shipped template values', async () => {
  const template: unknown = JSON.parse(
    await readFile(join(import.meta.dirname, '../../../templates/tag-cache.json'), 'utf-8'),
  );

  expect(DEFAULT_TAG_CACHE_CONFIG).toEqual({
    shards: 4,
    softReplicas: 1,
    hardReplicas: 1,
    regionalCacheTtlSeconds: 30,
  });
  expect(template).toEqual(DEFAULT_TAG_CACHE_CONFIG);
});

describe('defaults', () => {
  test('when the file is missing', async () => {
    await expect(getTagCacheConfig(dir)).resolves.toEqual(DEFAULT_TAG_CACHE_CONFIG);
  });

  test('when the tagCache key is missing', async () => {
    await writeConfig({ $schema: 'https://example.com/schema.json' });

    await expect(getTagCacheConfig(dir)).resolves.toEqual(DEFAULT_TAG_CACHE_CONFIG);
  });

  test('for options left out', async () => {
    await writeConfig({ tagCache: { shards: 8 } });

    await expect(getTagCacheConfig(dir)).resolves.toEqual({
      ...DEFAULT_TAG_CACHE_CONFIG,
      shards: 8,
    });
  });
});

test('reads overrides at the edges of their bounds', async () => {
  await writeConfig({
    tagCache: { shards: 1, softReplicas: 2, hardReplicas: 2, regionalCacheTtlSeconds: 300 },
  });

  await expect(getTagCacheConfig(dir)).resolves.toEqual({
    shards: 1,
    softReplicas: 2,
    hardReplicas: 2,
    regionalCacheTtlSeconds: 300,
  });
});

describe('rejects', () => {
  test.each([
    ['shards', 0, 'tagCache.shards must be a whole number from 1 to 8'],
    ['shards', 9, 'tagCache.shards must be a whole number from 1 to 8'],
    ['softReplicas', 3, 'tagCache.softReplicas must be a whole number from 1 to 2'],
    ['hardReplicas', 0, 'tagCache.hardReplicas must be a whole number from 1 to 2'],
    [
      'regionalCacheTtlSeconds',
      5,
      'tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300',
    ],
    [
      'regionalCacheTtlSeconds',
      301,
      'tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300',
    ],
    ['shards', 2.5, 'tagCache.shards must be a whole number from 1 to 8'],
    ['shards', '4', 'tagCache.shards must be a whole number from 1 to 8'],
  ])('%s = %j', async (option, value, message) => {
    await writeConfig({ tagCache: { [option]: value } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: ${message}.`,
    );
  });

  test('every invalid option in one message', async () => {
    await writeConfig({ tagCache: { shards: 12, regionalCacheTtlSeconds: 5 } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      'tagCache.shards must be a whole number from 1 to 8; tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300.',
    );
  });

  test('unknown options', async () => {
    await writeConfig({ tagCache: { replicas: 2 }, tagcache: {} });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: unknown option tagCache.replicas; unknown option tagcache.`,
    );
  });

  test('invalid JSON', async () => {
    await writeConfig('{ "tagCache": ');

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `${CATALYST_CONFIG_FILE} is not valid JSON`,
    );
  });

  test('as a user-actionable error, so no crash report is offered', async () => {
    await writeConfig({ tagCache: { shards: 9 } });

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);

    await writeConfig('not json');

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);
  });
});

test('formats the settings for the build log', () => {
  expect(formatTagCacheConfig(DEFAULT_TAG_CACHE_CONFIG)).toBe(
    '4 shards, 1 soft and 1 hard replicas, 30s regional cache TTL',
  );
});
