import { http, HttpResponse } from 'msw';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { server } from '../../../tests/mocks/node';

import { rewriteCorePackage } from './rewrite-core-package';

let projectDir: string;

const readPkg = (): unknown => JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf-8'));
const workspacePath = () => join(projectDir, 'pnpm-workspace.yaml');

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'catalyst-rewrite-core-'));
  writeFileSync(
    join(projectDir, 'package.json'),
    JSON.stringify({ name: '@bigcommerce/catalyst-core', version: '1.0.0', private: true }),
  );
});

afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('rewriteCorePackage build allowlist', () => {
  it('writes allowBuilds to pnpm-workspace.yaml on pnpm 11+', async () => {
    vi.stubEnv('npm_config_user_agent', 'pnpm/12.9.0 npm/? node/v24.11.0 darwin arm64');

    await rewriteCorePackage(projectDir, 'canary', 'pnpm');

    expect(readPkg()).not.toHaveProperty('pnpm');
    expect(readFileSync(workspacePath(), 'utf-8')).toContain(
      "allowBuilds:\n  '@parcel/watcher': true\n",
    );
  });

  it('treats an unknown pnpm version as current', async () => {
    vi.stubEnv('npm_config_user_agent', '');

    await rewriteCorePackage(projectDir, 'canary', 'pnpm');

    expect(existsSync(workspacePath())).toBe(true);
  });

  it('writes pnpm.onlyBuiltDependencies to package.json on pnpm 10', async () => {
    vi.stubEnv('npm_config_user_agent', 'pnpm/10.12.4 npm/? node/v24.11.0 darwin arm64');

    await rewriteCorePackage(projectDir, 'canary', 'pnpm');

    expect(readPkg()).toHaveProperty(
      'pnpm.onlyBuiltDependencies',
      expect.arrayContaining(['@swc/core']),
    );
    expect(existsSync(workspacePath())).toBe(false);
  });

  it('keeps the package.json field and skips pnpm-workspace.yaml for other managers', async () => {
    vi.stubEnv('npm_config_user_agent', 'npm/11.6.1 node/v24.11.0 darwin arm64 workspaces/false');

    await rewriteCorePackage(projectDir, 'canary', 'npm');

    expect(readPkg()).toHaveProperty('pnpm.onlyBuiltDependencies');
    expect(readPkg()).toHaveProperty('trustedDependencies', expect.arrayContaining(['sharp']));
    expect(existsSync(workspacePath())).toBe(false);
  });

  it('leaves an existing pnpm-workspace.yaml alone', async () => {
    vi.stubEnv('npm_config_user_agent', 'pnpm/12.9.0 npm/? node/v24.11.0 darwin arm64');
    writeFileSync(workspacePath(), 'allowBuilds: {}\n');

    await rewriteCorePackage(projectDir, 'canary', 'pnpm');

    expect(readFileSync(workspacePath(), 'utf-8')).toBe('allowBuilds: {}\n');
  });
});

describe('rewriteCorePackage workspace dependencies', () => {
  const writeCorePkg = () =>
    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({
        name: '@bigcommerce/catalyst-core',
        version: '1.6.0',
        private: true,
        dependencies: { '@bigcommerce/catalyst-client': 'workspace:^', react: '^19.0.0' },
        devDependencies: { '@bigcommerce/eslint-config-catalyst': 'workspace:^' },
      }),
    );

  const registryLatest = (versions: Record<string, string>) => {
    const requested: string[] = [];

    server.use(
      http.get('https://registry.npmjs.org/:scope/:name/latest', ({ params }) => {
        const name = `${String(params.scope)}/${String(params.name)}`;
        const version = versions[name];

        requested.push(name);

        return version
          ? HttpResponse.json({ version })
          : HttpResponse.json({ error: 'Not found' }, { status: 404 });
      }),
    );

    return requested;
  };

  beforeEach(writeCorePkg);

  it('resolves to the versions the ref shipped, not npm latest', async () => {
    const requested = registryLatest({
      '@bigcommerce/catalyst-client': '2.0.0',
      '@bigcommerce/eslint-config-catalyst': '2.0.0',
    });

    await rewriteCorePackage(projectDir, '@bigcommerce/catalyst-core@1.6.0', 'npm', {
      '@bigcommerce/catalyst-client': '1.0.1',
      '@bigcommerce/eslint-config-catalyst': '1.0.0',
    });

    expect(readPkg()).toMatchObject({
      dependencies: { '@bigcommerce/catalyst-client': '^1.0.1', react: '^19.0.0' },
      devDependencies: { '@bigcommerce/eslint-config-catalyst': '^1.0.0' },
    });
    expect(requested).toEqual([]);
  });

  it('falls back to npm latest for a package the ref has no manifest for', async () => {
    const requested = registryLatest({ '@bigcommerce/eslint-config-catalyst': '2.0.0' });

    await rewriteCorePackage(projectDir, '@bigcommerce/catalyst-core@1.6.0', 'npm', {
      '@bigcommerce/catalyst-client': '1.0.1',
    });

    expect(readPkg()).toMatchObject({
      dependencies: { '@bigcommerce/catalyst-client': '^1.0.1' },
      devDependencies: { '@bigcommerce/eslint-config-catalyst': '^2.0.0' },
    });
    expect(requested).toEqual(['@bigcommerce/eslint-config-catalyst']);
  });

  it('fails when neither the ref nor the registry has a version', async () => {
    registryLatest({});

    await expect(
      rewriteCorePackage(projectDir, 'canary', 'npm', {
        '@bigcommerce/eslint-config-catalyst': '1.0.0',
      }),
    ).rejects.toThrow(
      'Could not resolve a published version for "@bigcommerce/catalyst-client" (HTTP 404)',
    );
  });
});

describe('rewriteCorePackage manifest', () => {
  it('drops private and turbo scripts, and records the version and ref', async () => {
    writeFileSync(
      join(projectDir, 'package.json'),
      JSON.stringify({
        name: '@bigcommerce/catalyst-core',
        version: '1.6.0',
        private: true,
        scripts: { dev: 'next dev', 'build:all': 'turbo run build' },
      }),
    );

    await rewriteCorePackage(projectDir, '@bigcommerce/catalyst-core@1.6.0', 'npm');

    expect(readPkg()).not.toHaveProperty('private');
    expect(readPkg()).toHaveProperty('scripts', { dev: 'next dev' });
    expect(readPkg()).toHaveProperty('catalyst', {
      version: '1.6.0',
      ref: '@bigcommerce/catalyst-core@1.6.0',
    });
    expect(readFileSync(join(projectDir, '.npmrc'), 'utf-8')).toBe('legacy-peer-deps=true\n');
  });
});
