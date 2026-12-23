import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { create } from 'tar';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { extractCatalyst } from './extract-catalyst';

const TOP = 'catalyst--bigcommerce-catalyst-core-1.6.0';
const REF = '@bigcommerce/catalyst-core@1.6.0';
const TARBALL_URL = `https://codeload.github.com/bigcommerce/catalyst/tar.gz/${encodeURIComponent(REF)}`;

let workDir: string;
let projectDir: string;

const buildTarball = async (files: Record<string, string>) => {
  const srcDir = join(workDir, 'src');

  Object.entries(files).forEach(([path, content]) => {
    const full = join(srcDir, TOP, path);

    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  });

  return new Response(create({ gzip: true, cwd: srcDir }, [TOP])).arrayBuffer();
};

const repoFiles = {
  'core/package.json': JSON.stringify({ name: '@bigcommerce/catalyst-core', version: '1.6.0' }),
  'core/app/page.tsx': 'export default () => null;\n',
  'packages/client/package.json': JSON.stringify({
    name: '@bigcommerce/catalyst-client',
    version: '1.0.1',
  }),
  'packages/client/src/index.ts': 'export {};\n',
  'packages/eslint-config-catalyst/package.json': JSON.stringify({
    name: '@bigcommerce/eslint-config-catalyst',
    version: '1.0.0',
  }),
  'packages/broken/package.json': '{ not json',
  'packages/unversioned/package.json': JSON.stringify({ name: '@bigcommerce/unversioned' }),
  'README.md': '# Catalyst\n',
};

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'catalyst-extract-'));
  projectDir = join(workDir, 'project');
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// Stubbed rather than served through MSW: tar never finishes reading MSW's
// response stream for some archives.
const stubFetch = () => vi.spyOn(globalThis, 'fetch');

describe('extractCatalyst', () => {
  it('extracts core/ and returns the versions the ref shipped', async () => {
    const tarball = await buildTarball(repoFiles);
    const fetchSpy = stubFetch().mockResolvedValue(new Response(tarball));

    const versions = await extractCatalyst({
      repository: 'bigcommerce/catalyst',
      ref: REF,
      projectDir,
    });

    expect(versions).toEqual({
      '@bigcommerce/catalyst-client': '1.0.1',
      '@bigcommerce/eslint-config-catalyst': '1.0.0',
    });
    expect(existsSync(join(projectDir, 'package.json'))).toBe(true);
    expect(existsSync(join(projectDir, 'app/page.tsx'))).toBe(true);
    // `strip: 2` would land a manifest tar wrote at `<name>/package.json`.
    ['client', 'eslint-config-catalyst', 'broken', 'unversioned'].forEach((name) => {
      expect(existsSync(join(projectDir, name))).toBe(false);
    });
    expect(existsSync(join(projectDir, 'README.md'))).toBe(false);
    expect(fetchSpy).toHaveBeenCalledWith(TARBALL_URL);
  });

  it('retries a failed download', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    const tarball = await buildTarball(repoFiles);
    const fetchSpy = stubFetch()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(tarball));

    const result = extractCatalyst({ repository: 'bigcommerce/catalyst', ref: REF, projectDir });

    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toHaveProperty('@bigcommerce/catalyst-client', '1.0.1');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('gives up after three attempts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    stubFetch().mockImplementation(() => Promise.resolve(new Response(null, { status: 404 })));

    const result = extractCatalyst({ repository: 'bigcommerce/catalyst', ref: REF, projectDir });
    const assertion = expect(result).rejects.toThrow(
      `Failed to download Catalyst after 3 attempts: Failed to download ${TARBALL_URL} (HTTP 404)`,
    );

    await vi.advanceTimersByTimeAsync(3000);
    await assertion;
  });
});
