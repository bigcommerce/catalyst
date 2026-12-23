import { mkdirSync } from 'fs';
import { type ReadEntry, x } from 'tar';
import { z } from 'zod';

import { consola } from './logger';

const SUBDIR = 'core';
const MAX_ATTEMPTS = 3;

// `<top>/packages/<name>/package.json`
const WORKSPACE_MANIFEST = /^[^/]+\/packages\/[^/]+\/package\.json$/;

const workspacePackageSchema = z.object({ name: z.string(), version: z.string() });

// Published package name -> the version it carried at the extracted ref.
export type WorkspaceVersions = Record<string, string>;

const codeloadUrl = (repository: string, ref: string) =>
  `https://codeload.github.com/${repository}/tar.gz/${encodeURIComponent(ref)}`;

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// Download the repo tarball from GitHub's codeload endpoint and stream-extract
// ONLY the `core/` subdirectory into `projectDir`, so merchants receive a clean
// standalone project instead of the whole monorepo:
// fetch -> tar.x({ input, strip, filter }).
//
// The archive's top-level directory is dynamic (e.g.
// `catalyst--bigcommerce-catalyst-core-1.6.2` for a tag, `catalyst-canary` for a
// branch), so we never hardcode it — `filter` keeps entries whose first path
// segment after the top dir is `core/`, and `strip: 2` drops `<top>/core` so the
// contents land at the project root.
//
// The same pass reads the version of each `packages/*` manifest: `filter` lets
// them through and `onEntry` reads them, which keeps tar from writing them. Core
// names those packages as `workspace:` and they version independently of it, so
// the ref is the only place their matching versions are knowable.
const downloadAndExtract = async (
  repository: string,
  ref: string,
  projectDir: string,
): Promise<WorkspaceVersions> => {
  const url = codeloadUrl(repository, ref);
  const response = await fetch(url);

  if (!response.ok || !response.body) {
    throw new Error(`Failed to download ${url} (HTTP ${response.status})`);
  }

  const workspaceVersions: WorkspaceVersions = {};

  const readWorkspaceManifest = async (entry: ReadEntry) => {
    if (!WORKSPACE_MANIFEST.test(entry.path)) return;

    // Must read the body first, even when the manifest turns out unusable.
    try {
      const { name, version } = workspacePackageSchema.parse(JSON.parse(await entry.text()));

      workspaceVersions[name] = version;
    } catch {
      // Unreadable manifest: the package falls back to the registry.
    }
  };

  await x({
    input: response.body,
    cwd: projectDir,
    strip: 2,
    filter: (path) => path.split('/')[1] === SUBDIR || WORKSPACE_MANIFEST.test(path),
    onEntry: readWorkspaceManifest,
  });

  return workspaceVersions;
};

// Retries the download up to MAX_ATTEMPTS with linear backoff, following
// create-next-app's pattern. Recursive rather than looped to keep each await off
// the hot loop path (and satisfy lint).
const attemptDownload = async (
  repository: string,
  ref: string,
  projectDir: string,
  attempt = 1,
): Promise<WorkspaceVersions> => {
  try {
    return await downloadAndExtract(repository, ref, projectDir);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';

    if (attempt >= MAX_ATTEMPTS) {
      throw new Error(`Failed to download Catalyst after ${MAX_ATTEMPTS} attempts: ${message}`);
    }

    consola.warn(`Download attempt ${attempt} failed (${message}). Retrying...`);
    await wait(attempt * 1000);

    return attemptDownload(repository, ref, projectDir, attempt + 1);
  }
};

export const extractCatalyst = async ({
  repository,
  ref,
  projectDir,
}: {
  repository: string;
  ref: string;
  projectDir: string;
}): Promise<WorkspaceVersions> => {
  consola.info(`Downloading ${repository}#${ref}...`);

  mkdirSync(projectDir, { recursive: true });

  return attemptDownload(repository, ref, projectDir);
};
