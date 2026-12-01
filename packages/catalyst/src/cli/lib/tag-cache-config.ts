import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { UserActionableError } from './errors';

export const CATALYST_CONFIG_FILE = 'catalyst.config.json';

// Bounds keep one project from multiplying Durable Object usage. Every
// `revalidateTag` writes each replica in all 6 regions, and a TTL under 10s
// brings back the slow reads the defaults were tuned to avoid.
const bounded = (name: string, min: number, max: number, fallback: number) => {
  const error = `tagCache.${name} must be a whole number from ${min} to ${max}`;

  return z.int({ error }).min(min, { error }).max(max, { error }).default(fallback);
};

const tagCacheSchema = z.strictObject({
  shards: bounded('shards', 1, 8, 4),
  softReplicas: bounded('softReplicas', 1, 2, 1),
  hardReplicas: bounded('hardReplicas', 1, 2, 1),
  regionalCacheTtlSeconds: bounded('regionalCacheTtlSeconds', 10, 300, 30),
});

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

// The project's tag cache options, or the defaults when `catalyst.config.json`
// or its `tagCache` key is absent. Throws a message naming each invalid option.
export async function getTagCacheConfig(coreDir: string): Promise<TagCacheConfig> {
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

  return result.data.tagCache;
}

export const formatTagCacheConfig = ({
  shards,
  softReplicas,
  hardReplicas,
  regionalCacheTtlSeconds,
}: TagCacheConfig) =>
  `${shards} shards, ${softReplicas} soft and ${hardReplicas} hard replicas, ${regionalCacheTtlSeconds}s regional cache TTL`;
