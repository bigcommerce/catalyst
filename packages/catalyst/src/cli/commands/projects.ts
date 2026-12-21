import { confirm, input, select } from '@inquirer/prompts';
import { Command } from 'commander';
import { colorize } from 'consola/utils';

import {
  cleanupCloudflareIncompatibilities,
  NoLinkedProjectError,
  selectOrCreateInfrastructureProject,
  setupCommerceHosting,
} from '../lib/commerce-hosting';
import { detectProjectPackageManager } from '../lib/detect-package-manager';
import { installDependencies } from '../lib/install-dependencies';
import { consola } from '../lib/logger';
import { LoginAbortedError, login as runInteractiveLogin } from '../lib/login';
import { createProject, deleteProject, fetchProjects } from '../lib/project';
import { getProjectConfig } from '../lib/project-config';
import { getProjectState } from '../lib/project-state';
import { resolveCredentials } from '../lib/resolve-credentials';
import {
  accessTokenOption,
  apiHostOption,
  cliApiOriginOption,
  loginUrlOption,
  projectUuidOption,
  resolveApiHost,
  storeHashOption,
} from '../lib/shared-options';
import { getTelemetry } from '../lib/telemetry';

// `catalyst projects create` and `link` run from the project root, which is
// what `setupCommerceHosting` and `installDependencies` expect.
async function offerCommerceHostingSetup(
  projectUuid: string,
  credentials?: { storeHash: string; accessToken: string },
) {
  const projectDir = process.cwd();

  // Already-transformed projects skip the setup prompt below — but they may
  // still carry artifacts incompatible with the Cloudflare worker bundle
  // (e.g. `core/instrumentation.ts`, `@vercel/otel`). Run cleanup so existing
  // Commerce Hosting users pick up these fixes on re-link without prompting.
  if (getProjectState().isTransformed) {
    await cleanupCloudflareIncompatibilities(projectDir);

    return;
  }

  const shouldSetup = await confirm({
    message:
      'Your project has been linked, but is not fully set up for Storefront Hosting deployments yet. Would you like to run the setup now?',
    default: true,
  });

  if (!shouldSetup) return;

  await setupCommerceHosting({
    projectDir,
    projectUuid,
    storeHash: credentials?.storeHash,
    accessToken: credentials?.accessToken,
  });

  consola.success('Storefront Hosting setup complete.');

  // Match the manager the project was scaffolded with (from its lockfile),
  // rather than forcing pnpm on npm/yarn/bun projects.
  const packageManager = await detectProjectPackageManager(projectDir);

  await installDependencies(projectDir, packageManager);
}

const list = new Command('list')
  .configureHelp({ showGlobalOptions: true })
  .description('List BigCommerce infrastructure projects for your store.')
  .addHelpText(
    'after',
    `
Example:
  $ catalyst projects list`,
  )
  .addOption(storeHashOption())
  .addOption(accessTokenOption())
  .addOption(apiHostOption())
  .action(async (options) => {
    const config = getProjectConfig();
    const apiHost = resolveApiHost(options, config);
    const { storeHash, accessToken } = resolveCredentials(options, config);

    await getTelemetry().identify(storeHash);

    consola.start('Fetching projects...');

    const storeProjects = await fetchProjects(storeHash, accessToken, apiHost);

    consola.success('Projects fetched.');

    if (storeProjects.length === 0) {
      consola.info('No projects found.');
      process.exit(0);

      return;
    }

    const linkedProjectUuid = config.get('projectUuid');

    const projectList = storeProjects.map((p) => {
      const marker = p.uuid === linkedProjectUuid ? ` ${colorize('green', '[linked]')}` : '';
      const hostnames =
        p.deployment_hostnames.length === 0
          ? ['  (not deployed)']
          : p.deployment_hostnames.map(
              (hostname) => `  ${colorize('blue', `https://${hostname}`)}`,
            );

      return [`${p.name} (${p.uuid})${marker}`, ...hostnames].join('\n');
    });

    // Single log call so projects are blank-line separated without each blank
    // picking up a reporter timestamp.
    consola.log(projectList.join('\n\n'));

    process.exit(0);
  });

const create = new Command('create')
  .configureHelp({ showGlobalOptions: true })
  .description(
    'Create a new BigCommerce infrastructure project and link it to your local Catalyst project. Walks you through logging in if you are not authenticated yet.',
  )
  .addHelpText(
    'after',
    `
Example:
  $ catalyst projects create`,
  )
  .addOption(storeHashOption())
  .addOption(accessTokenOption())
  .addOption(apiHostOption())
  .addOption(loginUrlOption())
  .addOption(cliApiOriginOption())
  .action(async (options) => {
    const config = getProjectConfig();
    const apiHost = resolveApiHost(options, config);

    let storeHash = options.storeHash ?? config.get('storeHash');
    let accessToken = options.accessToken ?? config.get('accessToken');

    if (!storeHash || !accessToken) {
      consola.info(
        "You're not logged in yet. Let's get you authenticated before creating a project.",
      );

      try {
        const credentials = await runInteractiveLogin(
          options.loginUrl,
          apiHost,
          options.cliApiOrigin,
        );

        storeHash = credentials.storeHash;
        accessToken = credentials.accessToken;

        config.set('storeHash', storeHash);
        config.set('accessToken', accessToken);

        consola.success(`Logged in to store ${storeHash}.`);
      } catch (error) {
        if (error instanceof LoginAbortedError) {
          consola.info(
            'Login aborted. Re-run `catalyst projects create` when you have your credentials ready.',
          );
          process.exit(0);

          return;
        }

        throw error;
      }
    }

    await getTelemetry().identify(storeHash);

    const newProjectName = await input({ message: 'Enter a name for the new project:' });

    const data = await createProject(newProjectName, storeHash, accessToken, apiHost);

    consola.success(`Project "${data.name}" created successfully.`);

    consola.start('Writing project UUID to .bigcommerce/project.json...');
    config.set('projectUuid', data.uuid);
    config.set('storeHash', storeHash);
    config.set('accessToken', accessToken);
    consola.success('Project UUID written to .bigcommerce/project.json.');

    await offerCommerceHostingSetup(data.uuid, { storeHash, accessToken });

    process.exit(0);
  });

export const link = new Command('link')
  .configureHelp({ showGlobalOptions: true })
  .description(
    'Link your local Catalyst project to a BigCommerce infrastructure project. You can provide a project UUID directly, or fetch and select from available projects using your store credentials.',
  )
  .addHelpText(
    'after',
    `
Examples:
  # Link interactively (prompts to select or create)
  $ catalyst projects link

  # Link using a project UUID directly
  $ catalyst projects link --project-uuid <UUID>`,
  )
  .addOption(storeHashOption())
  .addOption(accessTokenOption())
  .addOption(apiHostOption())
  .addOption(projectUuidOption())
  .action(async (options) => {
    const config = getProjectConfig();
    const apiHost = resolveApiHost(options, config);

    const writeProjectConfig = (
      uuid: string,
      credentials?: { storeHash: string; accessToken: string },
    ) => {
      consola.start('Writing project UUID to .bigcommerce/project.json...');
      config.set('projectUuid', uuid);

      if (credentials) {
        config.set('storeHash', credentials.storeHash);
        config.set('accessToken', credentials.accessToken);
      }

      consola.success('Project UUID written to .bigcommerce/project.json.');
    };

    if (options.projectUuid) {
      writeProjectConfig(options.projectUuid);
      await offerCommerceHostingSetup(options.projectUuid);

      process.exit(0);

      return;
    }

    const { storeHash, accessToken } = resolveCredentials(options, config);

    await getTelemetry().identify(storeHash);

    let selected;

    try {
      selected = await selectOrCreateInfrastructureProject(
        { storeHash, accessToken, apiHost },
        config.get('projectUuid'),
      );
    } catch (error) {
      if (error instanceof NoLinkedProjectError) {
        consola.info(
          "When you're ready to create a project, run `catalyst projects create` or re-run `catalyst projects link`.",
        );
        process.exit(0);

        // Unreachable in production; prevents continuation when process.exit is mocked in tests.
        throw error;
      }

      throw error;
    }

    writeProjectConfig(selected.uuid, { storeHash, accessToken });
    await offerCommerceHostingSetup(selected.uuid, { storeHash, accessToken });

    process.exit(0);
  });

const del = new Command('delete')
  .configureHelp({ showGlobalOptions: true })
  .description(
    'Permanently delete a BigCommerce infrastructure project. This action is irreversible.',
  )
  .addHelpText(
    'after',
    `
Examples:
  # Select a project to delete interactively
  $ catalyst projects delete

  # Delete a specific project (still prompts for confirmation)
  $ catalyst projects delete --project-uuid <UUID>

  # Skip the confirmation prompt
  $ catalyst projects delete --project-uuid <UUID> --force`,
  )
  .addOption(storeHashOption())
  .addOption(accessTokenOption())
  .addOption(apiHostOption())
  .addOption(projectUuidOption())
  .option('--force', 'Skip the confirmation prompt before deleting.')
  .action(async (options) => {
    const config = getProjectConfig();
    const apiHost = resolveApiHost(options, config);
    const { storeHash, accessToken } = resolveCredentials(options, config);

    await getTelemetry().identify(storeHash);

    let targetUuid: string | undefined = options.projectUuid;
    let targetName: string | undefined;

    if (!targetUuid) {
      consola.start('Fetching projects...');

      const storeProjects = await fetchProjects(storeHash, accessToken, apiHost);

      consola.success('Projects fetched.');

      if (storeProjects.length === 0) {
        consola.info('No projects found.');
        process.exit(0);

        return;
      }

      const linkedProjectUuid = config.get('projectUuid');

      const selected = await select({
        message: 'Select a project to delete (Press <enter> to select).',
        choices: [
          ...storeProjects.map((p) => ({
            name:
              p.uuid === linkedProjectUuid ? `${p.name} ${colorize('green', '[linked]')}` : p.name,
            value: p.uuid,
            description: p.uuid,
          })),
          { name: 'Cancel', value: 'cancel', description: 'Exit without deleting any project.' },
        ],
      });

      if (selected === 'cancel') {
        consola.info('Aborted. No project was deleted.');
        process.exit(0);

        return;
      }

      const matched = storeProjects.find((p) => p.uuid === selected);

      if (!matched) {
        throw new Error(`Selected project ${String(selected)} not found in fetched list.`);
      }

      targetUuid = matched.uuid;
      targetName = matched.name;
    }

    if (!options.force) {
      const label = targetName ? `"${targetName}" (${targetUuid})` : targetUuid;

      const confirmed = await confirm({
        message: `Are you sure you want to delete project ${label}? This action is irreversible and will permanently destroy the project and all of its data.`,
        default: false,
      });

      if (!confirmed) {
        consola.info('Aborted. No project was deleted.');
        process.exit(0);

        return;
      }
    }

    consola.start(`Deleting project ${targetUuid}...`);

    await deleteProject(targetUuid, storeHash, accessToken, apiHost);

    consola.success(`Project ${targetUuid} deleted.`);

    if (config.get('projectUuid') === targetUuid) {
      config.delete('projectUuid');
      consola.info('Removed project UUID from .bigcommerce/project.json.');
    }

    process.exit(0);
  });

// Resource commands are plural; the singular form stays as an alias so existing
// scripts and muscle memory keep working.
export const projects = new Command('projects')
  .alias('project')
  .configureHelp({ showGlobalOptions: true })
  .description('Manage your BigCommerce infrastructure projects.')
  .addCommand(create)
  .addCommand(list)
  .addCommand(link)
  .addCommand(del);
