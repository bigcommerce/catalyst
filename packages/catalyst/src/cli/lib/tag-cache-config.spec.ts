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

  expect(DEFAULT_TAG_CACHE_CONFIG).toEqual({ regionalCacheTtlSeconds: 30 });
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

  test('when the tagCache key is empty', async () => {
    await writeConfig({ tagCache: {} });

    await expect(getTagCacheConfig(dir)).resolves.toEqual(DEFAULT_TAG_CACHE_CONFIG);
  });
});

test.each([10, 300])('reads %i, at the edge of the bounds', async (value) => {
  await writeConfig({ tagCache: { regionalCacheTtlSeconds: value } });

  await expect(getTagCacheConfig(dir)).resolves.toEqual({ regionalCacheTtlSeconds: value });
});

describe('rejects', () => {
  test.each([5, 301, 30.5, '30'])('regionalCacheTtlSeconds = %j', async (value) => {
    await writeConfig({ tagCache: { regionalCacheTtlSeconds: value } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300.`,
    );
  });

  test('every problem in one message', async () => {
    await writeConfig({ tagCache: { regionalCacheTtlSeconds: 5, softReplicas: 2 } });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      'tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300; unknown option tagCache.softReplicas.',
    );
  });

  test('unknown options, including shards and replicas', async () => {
    await writeConfig({ tagCache: { shards: 8, hardReplicas: 2 }, tagcache: {} });

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `Invalid ${CATALYST_CONFIG_FILE}: unknown option tagCache.shards, tagCache.hardReplicas; unknown option tagcache.`,
    );
  });

  test('invalid JSON', async () => {
    await writeConfig('{ "tagCache": ');

    await expect(getTagCacheConfig(dir)).rejects.toThrow(
      `${CATALYST_CONFIG_FILE} is not valid JSON`,
    );
  });

  test('as a user-actionable error, so no crash report is offered', async () => {
    await writeConfig({ tagCache: { regionalCacheTtlSeconds: 3 } });

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);

    await writeConfig('not json');

    await expect(getTagCacheConfig(dir)).rejects.toBeInstanceOf(UserActionableError);
  });
});

test('formats the settings for the build log', () => {
  expect(formatTagCacheConfig(DEFAULT_TAG_CACHE_CONFIG)).toBe('30s regional cache TTL');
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

  test('reads the flag and names it as the source', () => {
    expect(parseOverrides(['--tag-cache-regional-cache-ttl-seconds', '120'])).toEqual({
      regionalCacheTtlSeconds: { value: 120, source: '--tag-cache-regional-cache-ttl-seconds' },
    });
  });

  test('reads the env var and names it as the source', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '60');

    expect(parseOverrides([])).toEqual({
      regionalCacheTtlSeconds: {
        value: 60,
        source: 'CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS',
      },
    });
  });

  test('a flag wins over its env var', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '60');

    expect(parseOverrides(['--tag-cache-regional-cache-ttl-seconds', '120'])).toEqual({
      regionalCacheTtlSeconds: { value: 120, source: '--tag-cache-regional-cache-ttl-seconds' },
    });
  });

  test('none when nothing is passed', () => {
    expect(parseOverrides([])).toEqual({});
  });

  test.each(['--tag-cache-shards', '--tag-cache-soft-replicas', '--tag-cache-hard-replicas'])(
    'has no %s flag',
    (flag) => {
      expect(() => parseOverrides([flag, '2'])).toThrow(/unknown option/);
    },
  );

  test.each(['5', '301', '30.5', 'thirty'])('rejects %j', (value) => {
    expect(() => parseOverrides(['--tag-cache-regional-cache-ttl-seconds', value])).toThrow(
      /--tag-cache-regional-cache-ttl-seconds.*must be a whole number from 10 to 300/,
    );
  });

  test('rejects an out-of-range env var', () => {
    vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '5');

    expect(() => parseOverrides([])).toThrow(
      /CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS.*must be a whole number from 10 to 300/,
    );
  });

  const override = {
    regionalCacheTtlSeconds: { value: 120, source: '--tag-cache-regional-cache-ttl-seconds' },
  };

  test('replace the file value', async () => {
    await writeConfig({ tagCache: { regionalCacheTtlSeconds: 60 } });

    await expect(getTagCacheConfig(dir, override)).resolves.toEqual({
      regionalCacheTtlSeconds: 120,
    });
  });

  test('do not skip validating the file', async () => {
    await writeConfig({ tagCache: { regionalCacheTtlSeconds: 5 } });

    await expect(getTagCacheConfig(dir, override)).rejects.toThrow(
      'tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300',
    );
  });

  test('are named in the build log', () => {
    expect(formatTagCacheConfig({ regionalCacheTtlSeconds: 120 }, override)).toBe(
      '120s regional cache TTL (regionalCacheTtlSeconds from --tag-cache-regional-cache-ttl-seconds)',
    );
  });
});
