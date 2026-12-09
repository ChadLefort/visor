import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { fail, succeed } from '@visor/cli-shared/cli/output';
import { errorMessage } from '@visor/cli-shared/error-message';
import {
  getInstallCommand,
  getPackageBinaryCommand,
  getRebuildCommand,
} from '@visor/cli-shared/managed/plan';
import type { ManagedProvider } from '@visor/cli-shared/managed/provider';
import { acquireWorkspaceMaintenance } from '@visor/cli-shared/managed/workspaces/maintenance';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { Result } from '@visor/cli-shared/result';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const BUILD_OUTPUT = new Bun.Glob('{packages,apps}/**/{node_modules,out-tsc}');

const cleanWorkspaceArtifacts = async (cwd: string) => {
  const matches = (await Array.fromAsync(BUILD_OUTPUT.scan({ cwd, onlyFiles: false }))).toSorted();
  const outermost = ['node_modules'];

  for (const path of matches) {
    if (!outermost.some((kept) => path.startsWith(`${kept}/`))) outermost.push(path);
  }

  await Promise.all(outermost.map((path) => rm(join(cwd, path), { recursive: true, force: true })));

  return outermost.map((path) => `Removed ./${path}`);
};

const usesNx = (cwd: string) => existsSync(join(cwd, 'nx.json'));

const resetNx = async (cwd: string, signal?: AbortSignal): Promise<Result> => {
  const reset = getPackageBinaryCommand(cwd, 'nx', ['reset']);
  const result = await runCapture(reset.command, reset.args, { cwd, signal });

  if (result.exitCode !== 0) {
    const detail = result.stderr.trim() || `exit code ${result.exitCode}`;

    return { ok: false, error: `${[reset.command, ...reset.args].join(' ')} failed: ${detail}` };
  }

  return { ok: true, data: undefined };
};

const rebuildDependencies = async (
  cwd: string,
  packages: string[],
  signal?: AbortSignal,
): Promise<Result> => {
  for (const packageName of packages) {
    signal?.throwIfAborted();

    const rebuild = getRebuildCommand(cwd, packageName);

    if (!rebuild) continue;

    const result = await runCapture(rebuild.command, rebuild.args, { cwd, signal });

    if (result.exitCode !== 0) {
      return { ok: false, error: `${rebuild.command} rebuild ${packageName} failed` };
    }
  }

  return { ok: true, data: undefined };
};

export const rebuildAfterInstall =
  (maintenance: AppDefinition['maintenance']) => async (workspace: string) =>
    rebuildDependencies(workspace, (await maintenance?.(workspace))?.rebuild ?? []);

const installDependencies = async (
  cwd: string,
  maintenance?: ManagedProvider['maintenance'],
  signal?: AbortSignal,
): Promise<Result<{ installCommand: string }>> => {
  const install = getInstallCommand(cwd);
  const result = await runCapture(install.command, install.args, { cwd, signal });

  if (result.exitCode !== 0) {
    return { ok: false, error: `${install.command} install failed` };
  }

  const rebuild = await rebuildDependencies(cwd, maintenance?.rebuild ?? [], signal);

  if (!rebuild.ok) return rebuild;

  return { ok: true, data: { installCommand: `${install.command} ${install.args.join(' ')}` } };
};

export type FreshProgress = {
  step: 'locking' | 'resetting-nx' | 'cleaning' | 'installing';
  log?: string;
};

type FreshOptions = {
  maintenance?: ManagedProvider['maintenance'];
  signal?: AbortSignal;
  onProgress?: (progress: FreshProgress) => void;
};

export const freshWorkspace = async (
  cwd: string,
  { maintenance, signal, onProgress }: FreshOptions = {},
): Promise<Result<string[]>> => {
  onProgress?.({ step: 'locking' });

  const lock = await acquireWorkspaceMaintenance(cwd);

  if (!lock.ok) return lock;

  const logs: string[] = [];

  const report = (step: FreshProgress['step'], log?: string) => {
    if (log) logs.push(log);

    onProgress?.({ step, log });
  };

  try {
    signal?.throwIfAborted();

    if (usesNx(cwd)) {
      report('resetting-nx');

      const reset = await resetNx(cwd, signal);

      signal?.throwIfAborted();
      report('resetting-nx', reset.ok ? 'Nx cache cleared' : `${reset.error} (continuing anyway)`);
    }

    report('cleaning');

    const removed = await cleanWorkspaceArtifacts(cwd);

    signal?.throwIfAborted();

    for (const log of removed) report('cleaning', log);

    report('installing');

    const install = await installDependencies(cwd, maintenance, signal);

    signal?.throwIfAborted();

    if (!install.ok) return install;

    report('installing', `${install.data.installCommand} completed`);

    return { ok: true, data: logs };
  } catch (error) {
    return {
      ok: false,
      error: signal?.aborted ? 'Fresh install cancelled.' : errorMessage(error),
    };
  } finally {
    await lock.data();
  }
};

export const runFresh = async (
  cwd = process.cwd(),
  maintenance?: ManagedProvider['maintenance'],
) => {
  const controller = new AbortController();
  const cancel = () => controller.abort();

  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  process.once('SIGHUP', cancel);

  try {
    const result = await freshWorkspace(cwd, {
      maintenance,
      signal: controller.signal,
      onProgress: ({ step, log }) => console.log(colors.text(log ?? `${icons.package} ${step}...`)),
    });

    return result.ok
      ? succeed(`${icons.party} Fresh install completed successfully!`)
      : fail(result.error);
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    process.off('SIGHUP', cancel);
  }
};
