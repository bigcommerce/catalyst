import { type Command, InvalidArgumentError, Option } from 'commander';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { UserActionableError } from './errors';

export const CATALYST_CONFIG_FILE = 'catalyst.config.json';

// Bounds keep one project from multiplying Durable Object usage. A write goes
// to each replica in all 6 regions: hard tags (cart, checkout, customer) are
// rewritten on every cart and account change, soft (path) tags only on the
// rare `revalidatePath`. A TTL under 10s brings back the slow reads the
// defaults were tuned to avoid. Shards stay fixed, since more of them add no
// read capacity for pages that touch many tags.
export const TAG_CACHE_OPTIONS = {
  softReplicas: { min: 1, max: 4, fallback: 1, description: 'Tag cache soft replicas' },
  hardReplicas: { min: 1, max: 2, fallback: 1, description: 'Tag cache hard replicas' },
  regionalCacheTtlSeconds: {
    min: 10,
    max: 300,
    fallback: 30,
    description: 'Tag cache regional cache TTL in seconds',
  },
} as const;

export type TagCacheOption = keyof typeof TAG_CACHE_OPTIONS;

const OPTION_NAMES = Object.keys(TAG_CACHE_OPTIONS).filter(
  (key): key is TagCacheOption => key in TAG_CACHE_OPTIONS,
);

const rangeMessage = (option: TagCacheOption) =>
  `must be a whole number from ${TAG_CACHE_OPTIONS[option].min} to ${TAG_CACHE_OPTIONS[option].max}`;

const bounded = (option: TagCacheOption) => {
  const { min, max, fallback } = TAG_CACHE_OPTIONS[option];
  const error = `tagCache.${option} ${rangeMessage(option)}`;

  return z.int({ error }).min(min, { error }).max(max, { error }).default(fallback);
};

const tagCacheSchema = z.strictObject({
  softReplicas: bounded('softReplicas'),
  hardReplicas: bounded('hardReplicas'),
  regionalCacheTtlSeconds: bounded('regionalCacheTtlSeconds'),
});

const kebab = (option: TagCacheOption) => option.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// `regionalCacheTtlSeconds` → `--tag-cache-regional-cache-ttl-seconds` and
// `CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS`.
export const tagCacheFlag = (option: TagCacheOption) => `--tag-cache-${kebab(option)}`;

export const tagCacheEnvVar = (option: TagCacheOption) =>
  `CATALYST_TAG_CACHE_${kebab(option).replace(/-/g, '_').toUpperCase()}`;

// Commander's key for the parsed value, e.g. `tagCacheSoftReplicas`.
export const tagCacheOptionKey = (option: TagCacheOption) =>
  `tagCache${option.charAt(0).toUpperCase()}${option.slice(1)}`;

const parseOverride = (option: TagCacheOption) => (value: string) => {
  const { min, max } = TAG_CACHE_OPTIONS[option];
  const parsed = Number(value);

  if (!/^\d+$/.test(value.trim()) || parsed < min || parsed > max) {
    throw new InvalidArgumentError(`It ${rangeMessage(option)}.`);
  }

  return parsed;
};

// Flags, with env var fallbacks, that override `catalyst.config.json` per
// build. They share its bounds.
export const tagCacheOverrideOptions = () =>
  OPTION_NAMES.map((option) =>
    new Option(
      `${tagCacheFlag(option)} <number>`,
      `${TAG_CACHE_OPTIONS[option].description} (${TAG_CACHE_OPTIONS[option].min}-${TAG_CACHE_OPTIONS[option].max}). Overrides ${CATALYST_CONFIG_FILE}.`,
    )
      .env(tagCacheEnvVar(option))
      .argParser(parseOverride(option)),
  );

export interface TagCacheOverride {
  value: number;
  // The flag or env var it came from, for the build log.
  source: string;
}

export type TagCacheOverrides = Partial<Record<TagCacheOption, TagCacheOverride>>;

export const readTagCacheOverrides = (command: Command): TagCacheOverrides => {
  const values: Record<string, unknown> = command.opts();
  const overrides: TagCacheOverrides = {};

  OPTION_NAMES.forEach((option) => {
    const key = tagCacheOptionKey(option);
    const value = values[key];

    if (typeof value === 'number') {
      overrides[option] = {
        value,
        source:
          command.getOptionValueSource(key) === 'env'
            ? tagCacheEnvVar(option)
            : tagCacheFlag(option),
      };
    }
  });

  return overrides;
};

const catalystConfigSchema = z.strictObject({
  $schema: z.string().optional(),
  tagCache: tagCacheSchema.default(() => tagCacheSchema.parse({})),
});

export type TagCacheConfig = z.infer<typeof tagCacheSchema>;

export const DEFAULT_TAG_CACHE_CONFIG: TagCacheConfig = tagCacheSchema.parse({});

const readConfigFile = async (path: string): Promise<unknown> => {
  let raw: string;

  try {
    raw = await readFile(path, 'utf-8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return {};
    }

    throw error;
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new UserActionableError(`${CATALYST_CONFIG_FILE} is not valid JSON: ${reason}`);
  }
};

// The project's tag cache options: `catalyst.config.json`, then any flag or env
// var overrides, then defaults for the rest. Throws a message naming each
// invalid option in the file.
export async function getTagCacheConfig(
  coreDir: string,
  overrides: TagCacheOverrides = {},
): Promise<TagCacheConfig> {
  const result = catalystConfigSchema.safeParse(
    await readConfigFile(join(coreDir, CATALYST_CONFIG_FILE)),
  );

  if (!result.success) {
    const problems = result.error.issues.map((issue) =>
      issue.code === 'unrecognized_keys'
        ? `unknown option ${issue.keys.map((key) => [...issue.path, key].join('.')).join(', ')}`
        : issue.message,
    );

    throw new UserActionableError(`Invalid ${CATALYST_CONFIG_FILE}: ${problems.join('; ')}.`);
  }

  const config = { ...result.data.tagCache };

  OPTION_NAMES.forEach((option) => {
    const override = overrides[option];

    if (override) {
      config[option] = override.value;
    }
  });

  return config;
}

export const formatTagCacheConfig = (
  { softReplicas, hardReplicas, regionalCacheTtlSeconds }: TagCacheConfig,
  overrides: TagCacheOverrides = {},
) => {
  const settings = `${softReplicas} soft and ${hardReplicas} hard replicas, ${regionalCacheTtlSeconds}s regional cache TTL`;
  const sources = OPTION_NAMES.flatMap((option) => {
    const override = overrides[option];

    return override ? [`${option} from ${override.source}`] : [];
  });

  return sources.length > 0 ? `${settings} (${sources.join(', ')})` : settings;
};
