import { Command } from 'commander';
import { execa } from 'execa';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { loadBuildEnv } from '../lib/build-env';
import { reconcileOpenNextVersion } from '../lib/commerce-hosting';
import { installDependencies } from '../lib/install-dependencies';
import { consola } from '../lib/logger';
import { getProjectState } from '../lib/project-state';
import { DEFAULT_TAG_CACHE_CONFIG, getTagCacheConfig } from '../lib/tag-cache-config';
import { program } from '../program';

import { build, WRANGLER_VERSION } from './build';

const { execaMock } = vi.hoisted(() => ({
  execaMock: vi.fn<(file: string, args?: readonly string[]) => Promise<{ stdout?: string }>>(() =>
    Promise.resolve({}),
  ),
}));

vi.mock('execa', () => ({
  execa: execaMock,
  __esModule: true,
}));

vi.mock('../lib/project-state', () => ({
  getProjectState: vi.fn(),
}));

// The transformed build path shells out and touches the filesystem; stub the
// side effects so the tests can focus on how options are threaded through.
vi.mock('node:fs/promises', () => ({
  copyFile: vi.fn(() => Promise.resolve()),
  cp: vi.fn(() => Promise.resolve()),
  rm: vi.fn(() => Promise.resolve()),
  writeFile: vi.fn(() => Promise.resolve()),
}));

vi.mock('../lib/build-env', () => ({
  loadBuildEnv: vi.fn(),
}));

vi.mock('../lib/wrangler-config', () => ({
  getWranglerConfig: vi.fn(() => ({})),
}));

vi.mock('../lib/get-module-cli-path', () => ({
  getModuleCliPath: vi.fn(() => '/module/cli'),
}));

vi.mock('../lib/project-config', () => ({
  getProjectConfig: vi.fn(() => ({ get: vi.fn(() => 'mock-uuid') })),
}));

// The required-env check has its own unit tests; here we only care about
// command routing, so keep it a no-op regardless of the ambient environment.
vi.mock('../lib/commerce-hosting', () => ({
  reconcileOpenNextVersion: vi.fn(() => Promise.resolve(false)),
  removeLegacyMiddleware: vi.fn(() => Promise.resolve()),
}));

vi.mock('../lib/install-dependencies', () => ({
  installDependencies: vi.fn(),
}));

vi.mock('../lib/detect-package-manager', () => ({
  detectProjectPackageManager: vi.fn(() => Promise.resolve('pnpm')),
}));

vi.mock('../lib/required-build-env', () => ({
  assertRequiredBuildEnv: vi.fn(),
}));

vi.mock('../lib/tag-cache-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/tag-cache-config')>()),
  getTagCacheConfig: vi.fn(),
}));

const untransformedState = {
  projectUuid: undefined,
  hasMiddleware: false,
  hasProxy: true,
  hasOpenNextDep: false,
  isLinked: false,
  isTransformed: false,
  isFullySetUp: false,
};

const transformedState = {
  projectUuid: 'mock-uuid',
  hasMiddleware: true,
  hasProxy: false,
  hasOpenNextDep: true,
  isLinked: true,
  isTransformed: true,
  isFullySetUp: true,
};

// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
vi.spyOn(process, 'exit').mockImplementation(() => null as never);

beforeAll(() => {
  consola.wrapAll();
});

beforeEach(() => {
  consola.mockTypes(() => vi.fn());
  vi.mocked(getTagCacheConfig).mockResolvedValue(DEFAULT_TAG_CACHE_CONFIG);
  execaMock.mockImplementation(() => Promise.resolve({}));
});

afterEach(() => {
  vi.clearAllMocks();
});

test('properly configured Command instance', () => {
  expect(build).toBeInstanceOf(Command);
  expect(build.name()).toBe('build');
  expect(build.options).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ long: '--project-uuid' }),
      expect.objectContaining({ long: '--wrangler-version' }),
    ]),
  );
});

test('falls through to `next build` when project is not transformed', async () => {
  vi.mocked(getProjectState).mockReturnValue(untransformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    ['exec', 'next', 'build'],
    expect.objectContaining({ stdio: 'inherit', cwd: process.cwd() }),
  );
});

test('uses the pinned default Wrangler version when the flag is absent', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', `wrangler@${WRANGLER_VERSION}`]),
    expect.anything(),
  );
});

test('allows the esbuild and workerd build scripts in the wrangler dlx', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', '--allow-build=esbuild', '--allow-build=workerd']),
    expect.anything(),
  );
});

test('allows the build scripts on pnpm 10.14 and later', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  execaMock.mockImplementation((_file, args) =>
    Promise.resolve(args?.[0] === '--version' ? { stdout: '10.14.0' } : {}),
  );

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', '--allow-build=esbuild', '--allow-build=workerd']),
    expect.anything(),
  );
});

test('omits --allow-build on pnpm releases whose dlx rejects it', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  execaMock.mockImplementation((_file, args) =>
    Promise.resolve(args?.[0] === '--version' ? { stdout: '10.12.4\n' } : {}),
  );

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', `wrangler@${WRANGLER_VERSION}`]),
    expect.anything(),
  );
  expect(execa).not.toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['--allow-build=esbuild']),
    expect.anything(),
  );
});

test('allows the build scripts when the pnpm version lookup fails', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  execaMock.mockImplementation((_file, args) =>
    args?.[0] === '--version' ? Promise.reject(new Error('pnpm not found')) : Promise.resolve({}),
  );

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', '--allow-build=esbuild', '--allow-build=workerd']),
    expect.anything(),
  );
});

test('threads --wrangler-version into the wrangler invocation', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build', '--wrangler-version', '4.24.3']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', 'wrangler@4.24.3']),
    expect.anything(),
  );
  expect(execa).not.toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['dlx', `wrangler@${WRANGLER_VERSION}`]),
    expect.anything(),
  );
});

// Regression guard: `templates/public_headers` existed but was never copied,
// so `/_next/static/*` shipped with the Workers Assets default of
// `max-age=0, must-revalidate` and browsers revalidated every hashed asset on
// every repeat view. Nothing asserted the copy, which is why it went unnoticed.
test('writes _headers into the assets directory so static assets get immutable Cache-Control', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(copyFile).toHaveBeenCalledWith(
    expect.stringContaining('public_headers'),
    expect.stringContaining(join('.open-next', 'assets', '_headers')),
  );
});

test('runs GraphQL codegen before the OpenNext build so it is not a silent prerequisite', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'node',
    expect.arrayContaining([expect.stringContaining(join('scripts', 'generate.cjs'))]),
    expect.objectContaining({ cwd: process.cwd() }),
  );

  const steps = vi.mocked(execa).mock.calls.map(([file, args]) => {
    if (
      file === 'node' &&
      Array.isArray(args) &&
      args.some((a) => String(a).includes('generate.cjs'))
    ) {
      return 'generate';
    }

    if (Array.isArray(args) && args.includes('opennextjs-cloudflare')) {
      return 'build';
    }

    return 'other';
  });

  expect(steps.indexOf('generate')).toBeLessThan(steps.indexOf('build'));
});

test('rejects an invalid --wrangler-version value', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await expect(
    program.parseAsync(['node', 'catalyst', 'build', '--wrangler-version', 'foo; rm -rf /']),
  ).rejects.toThrow(/not a valid Wrangler version/);

  expect(execa).not.toHaveBeenCalled();
});

test('offers to move a stale adapter pin before the build, and installs when it moves', async () => {
  // `catalyst build` invokes the project's own adapter, so the pin has to be
  // reconciled before anything compiles against it.
  vi.mocked(reconcileOpenNextVersion).mockResolvedValueOnce(true);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(reconcileOpenNextVersion).toHaveBeenCalledWith(expect.any(String), 'pnpm', {
    canUpgrade: true,
  });
  expect(installDependencies).toHaveBeenCalledWith(expect.any(String), 'pnpm');
});

test('does not install when the adapter pin is already current', async () => {
  vi.mocked(reconcileOpenNextVersion).mockResolvedValueOnce(false);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(installDependencies).not.toHaveBeenCalled();
});

test('with --env-path, bakes only that file into the worker and stops Next.js reading .env files', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  vi.mocked(loadBuildEnv).mockReturnValueOnce({ BIGCOMMERCE_STORE_HASH: 'staging' });

  await program.parseAsync(['node', 'catalyst', 'build', '--env-path', '.env.staging']);

  expect(loadBuildEnv).toHaveBeenCalledWith({ envPath: '.env.staging' });
  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['opennextjs-cloudflare', 'build']),
    expect.objectContaining({ env: { __NEXT_PROCESSED_ENV: 'true' } }),
  );
  expect(writeFile).toHaveBeenCalledWith(
    expect.stringContaining(join('.open-next', 'cloudflare', 'next-env.mjs')),
    [
      'export const production = {"BIGCOMMERCE_STORE_HASH":"staging"};\n',
      'export const development = {"BIGCOMMERCE_STORE_HASH":"staging"};\n',
      'export const test = {"BIGCOMMERCE_STORE_HASH":"staging"};\n',
    ].join(''),
  );
});

test('without --env-path, leaves the OpenNext env bake and Next.js env loading alone', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    expect.arrayContaining(['opennextjs-cloudflare', 'build']),
    expect.objectContaining({ env: {} }),
  );
  expect(writeFile).not.toHaveBeenCalledWith(
    expect.stringContaining('next-env.mjs'),
    expect.anything(),
  );
});

test('with --env-path, stops `next build` reading .env files on an untransformed project', async () => {
  vi.mocked(getProjectState).mockReturnValue(untransformedState);
  vi.mocked(loadBuildEnv).mockReturnValueOnce({ BIGCOMMERCE_STORE_HASH: 'staging' });

  await program.parseAsync(['node', 'catalyst', 'build', '--env-path', '.env.staging']);

  expect(execa).toHaveBeenCalledWith(
    'pnpm',
    ['exec', 'next', 'build'],
    expect.objectContaining({ env: { __NEXT_PROCESSED_ENV: 'true' } }),
  );
});

test('writes the project tag cache options next to the OpenNext config and logs them', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  vi.mocked(getTagCacheConfig).mockResolvedValue({ regionalCacheTtlSeconds: 60 });

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(getTagCacheConfig).toHaveBeenCalledWith(process.cwd(), {});
  expect(writeFile).toHaveBeenCalledWith(
    join(process.cwd(), '.bigcommerce', 'tag-cache.json'),
    JSON.stringify({ regionalCacheTtlSeconds: 60 }, null, 2),
  );
  expect(consola.info).toHaveBeenCalledWith('Tag cache: 60s regional cache TTL');
});

test('fails before building when the tag cache options are invalid', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  vi.mocked(getTagCacheConfig).mockRejectedValue(
    new Error(
      'Invalid catalyst.config.json: tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300.',
    ),
  );

  await expect(program.parseAsync(['node', 'catalyst', 'build'])).rejects.toThrow(
    'tagCache.regionalCacheTtlSeconds must be a whole number from 10 to 300',
  );

  expect(execa).not.toHaveBeenCalled();
});

test('passes the tag cache flag through as an override', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);

  await program.parseAsync([
    'node',
    'catalyst',
    'build',
    '--tag-cache-regional-cache-ttl-seconds',
    '120',
  ]);

  expect(getTagCacheConfig).toHaveBeenCalledWith(process.cwd(), {
    regionalCacheTtlSeconds: { value: 120, source: '--tag-cache-regional-cache-ttl-seconds' },
  });
});

test('passes the tag cache env var through as an override', async () => {
  vi.mocked(getProjectState).mockReturnValue(transformedState);
  vi.stubEnv('CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS', '60');

  await program.parseAsync(['node', 'catalyst', 'build']);

  expect(getTagCacheConfig).toHaveBeenCalledWith(process.cwd(), {
    regionalCacheTtlSeconds: {
      value: 60,
      source: 'CATALYST_TAG_CACHE_REGIONAL_CACHE_TTL_SECONDS',
    },
  });

  vi.unstubAllEnvs();
});
