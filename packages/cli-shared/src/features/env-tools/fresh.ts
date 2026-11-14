import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { fail, succeed } from '@visor/cli-shared/cli/output';
import {
  getInstallCommand,
  getPackageBinaryCommand,
  getRebuildCommand,
} from '@visor/cli-shared/managed/plan';
import type { ManagedProvider } from '@visor/cli-shared/managed/provider';
import { acquireWorkspaceMaintenance } from '@visor/cli-shared/managed/workspaces/maintenance';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Result } from '@visor/cli-shared/types/result';
import { runCapture, runShell } from '@visor/cli-shared/utils/shell';

const cleanupTasks = [
  { command: 'rm -rf node_modules', label: 'Removed ./node_modules' },
  {
    command: '[ ! -d packages ] || find packages -type d -name "node_modules" -exec rm -rf {} +',
    label: 'Cleaned ./packages/**/node_modules',
  },
  {
    command: '[ ! -d apps ] || find apps -type d -name "node_modules" -exec rm -rf {} +',
    label: 'Cleaned ./apps/**/node_modules',
  },
  {
    command: '[ ! -d packages ] || find packages -type d -name "out-tsc" -exec rm -rf {} +',
    label: 'Cleaned ./packages/**/out-tsc',
  },
  {
    command: '[ ! -d apps ] || find apps -type d -name "out-tsc" -exec rm -rf {} +',
    label: 'Cleaned ./apps/**/out-tsc',
  },
];

const cleanWorkspaceArtifacts = async (
  cwd: string,
  signal?: AbortSignal,
): Promise<Result<string[]>> => {
  const results = await Promise.all(
    cleanupTasks.map(({ command }) => runShell(command, { cwd, signal })),
  );

  const failedIndex = results.findIndex((result) => result.exitCode !== 0);

  if (failedIndex !== -1) {
    const result = results[failedIndex];
    const detail = result.stderr.trim() || `exit code ${result.exitCode}`;

    return { ok: false, error: `${cleanupTasks[failedIndex].label} failed: ${detail}` };
  }

  return { ok: true, data: cleanupTasks.map(({ label }) => label) };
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

/** A new worktree's post-install: what the workspace's maintenance says to rebuild. */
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

    const clean = await cleanWorkspaceArtifacts(cwd, signal);

    signal?.throwIfAborted();

    if (!clean.ok) return clean;

    for (const log of clean.data) report('cleaning', log);

    report('installing');

    const install = await installDependencies(cwd, maintenance, signal);

    signal?.throwIfAborted();

    if (!install.ok) return install;

    report('installing', `${install.data.installCommand} completed`);

    return { ok: true, data: logs };
  } catch (error) {
    return {
      ok: false,
      error: signal?.aborted
        ? 'Fresh install cancelled.'
        : error instanceof Error
          ? error.message
          : String(error),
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

  // A second Ctrl-C finds no listener left and exits the usual way.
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
