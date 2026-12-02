import { Command } from 'commander';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { UserActionableError } from './errors';
import {
  CATALYST_CONFIG_FILE,
  DEFAULT_TAG_CACHE_CONFIG,
  formatTagCacheConfig,
  getTagCacheConfig,
  readTagCacheOverrides,
  tagCacheOverrideOptions,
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
    await writeConfig({ tagCache: { softReplicas: 4 } });

    await expect(getTagCacheConfig(dir)).resolves.toEqual({
      ...DEFAULT_TAG_CACHE_CONFIG,
      softReplicas: 4,
    });
  });
});

test('reads values at the edges of their bounds', async () => {
  await writeConfig({
    tagCache: { softReplicas: 4, hardReplicas: 2, regionalCacheTtlSeconds: 300 },
  });

  await expect(getTagCacheConfig(dir)).resolves.toEqual({
    softReplicas: 4,
    hardReplicas: 2,
    regionalCacheTtlSeconds: 300,
  });
});

describe('rejects', () => {
  test.each([
    ['softReplicas', 0, 'tagCache.softReplicas must be a whole number from 1 to 4'],
    ['softReplicas', 5, 'tagCache.softReplicas must be a whole number from 1 to 4'],
    ['hardReplicas', 0, 'tagCache.hardReplicas must be a whole number from 1 to 2'],
    ['hardReplicas', 3, 'tagCache.hardReplicas must be a whole number from 1 to 2'],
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
    ['softReplicas', 2.5, 'tagCache.softReplicas must be a whole number from 1 to 4'],
    ['softReplicas', '2', 'tagCache.softReplicas must be a whole number from 1 to 4'],
  ])('%s = %j', async (option, value, message) => {
    await writeConfig({ tagCache: { [option]: value } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: ${message}.`,
    );
  });

  test('every invalid option in one message', async () => {
    await writeConfig({ tagCache: { hardReplicas: 4, regionalCacheTtlSeconds: 5 } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      'tagCache.hardReplicas must be a whole number from 1 to 2; tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300.',
    );
  });

  test('unknown options, including shards', async () => {
    await writeConfig({ tagCache: { shards: 8 }, tagcache: {} });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: unknown option tagCache.shards; unknown option tagcache.`,
    );
  });

  test('invalid JSON', async () => {
    await writeConfig('{ "tagCache": ');

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `${CATALYST_CONFIG_FILE} is not valid JSON`,
    );
  });

  test('as a user-actionable error, so no crash report is offered', async () => {
    await writeConfig({ tagCache: { hardReplicas: 3 } });

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);

    await writeConfig('not json');

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);
  });
});

test('formats the settings for the build log', () => {
  expect(formatTagCacheConfig(DEFAULT_TAG_CACHE_CONFIG)).toBe(
    '1 soft and 1 hard replicas, 30s regional cache TTL',
  );
});

const parseOverrides = (args: string[]) => {
  const command = new Command('build')
    .exitOverride()
    .configureOutput({ writeErr: () => undefined });

  tagCacheOverrideOptions().forEach((option) => command.addOption(option));
  command.parse(args, { from: 'user' });

  return readTagCacheOverrides(command);
};

describe('overrides', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('reads flags and env vars, and names where each came from', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '60');

    expect(parseOverrides(['--tag-cache-soft-replicas', '4'])).toEqual({
      softReplicas: { value: 4, source: '--tag-cache-soft-replicas' },
      regionalCacheTtlSeconds: {
        value: 60,
        source: 'CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS',
      },
    });
  });

  test('a flag wins over its env var', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_SOFT_REPLICAS', '1');

    expect(parseOverrides(['--tag-cache-soft-replicas', '2'])).toEqual({
      softReplicas: { value: 2, source: '--tag-cache-soft-replicas' },
    });
  });

  test('none when nothing is passed', () => {
    expect(parseOverrides([])).toEqual({});
  });

  test('has no shards flag', () => {
    expect(() => parseOverrides(['--tag-cache-shards', '8'])).toThrow(/unknown option/);
  });

  test.each([
    [
      ['--tag-cache-soft-replicas', '5'],
      /--tag-cache-soft-replicas.*must be a whole number from 1 to 4/,
    ],
    [['--tag-cache-hard-replicas', '1.5'], /must be a whole number from 1 to 2/],
    [['--tag-cache-soft-replicas', 'four'], /must be a whole number from 1 to 4/],
  ])('rejects %j', (args, message) => {
    expect(() => parseOverrides(args)).toThrow(message);
  });

  test('rejects an out-of-range env var', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '5');

    expect(() => parseOverrides([])).toThrow(
      /CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS.*must be a whole number from 10 to 300/,
    );
  });

  test('replace the file values and keep the rest', async () => {
    await writeConfig({ tagCache: { softReplicas: 2, hardReplicas: 2 } });

    await expect(
      getTagCacheConfig(dir, {
        softReplicas: { value: 4, source: '--tag-cache-soft-replicas' },
      }),
    ).resolves.toEqual({
      softReplicas: 4,
      hardReplicas: 2,
      regionalCacheTtlSeconds: 30,
    });
  });

  test('do not skip validating the file', async () => {
    await writeConfig({ tagCache: { softReplicas: 8 } });

    await expect(
      getTagCacheConfig(dir, {
        softReplicas: { value: 4, source: '--tag-cache-soft-replicas' },
      }),
    ).rejects.toThrow('tagCache.softReplicas must be a whole number from 1 to 4');
  });

  test('are named in the build log', () => {
    expect(
      formatTagCacheConfig(
        { ...DEFAULT_TAG_CACHE_CONFIG, softReplicas: 4 },
        { softReplicas: { value: 4, source: 'CATALYST_TAG_CACHE_SOFT_REPLICAS' } },
      ),
    ).toBe(
      '4 soft and 1 hard replicas, 30s regional cache TTL (softReplicas from CATALYST_TAG_CACHE_SOFT_REPLICAS)',
    );
  });
});
