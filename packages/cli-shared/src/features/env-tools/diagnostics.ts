import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { readPackageJson } from '@visor/cli-shared/managed/package-json';
import { getPackageManager, getPackageManagerLockfile } from '@visor/cli-shared/managed/plan';
import type { ManagedProvider } from '@visor/cli-shared/managed/provider';
import { runCapture } from '@visor/cli-shared/process/shell';

type DiagnosticCheck = {
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail?: string;
};

const getNodeVersionStatus = (version: string, required: string | undefined): DiagnosticCheck => {
  if (!required) {
    return { label: 'Node.js', status: 'ok', detail: version };
  }

  const currentMajor = Number.parseInt(version.replace('v', ''), 10);
  const requiredMin = Number.parseInt(required.replace('>=', ''), 10);

  if (currentMajor < requiredMin) {
    return { label: 'Node.js', status: 'warn', detail: `${version} (requires >=${requiredMin})` };
  }

  return { label: 'Node.js', status: 'ok', detail: version };
};

type Run = typeof runCapture;

const checkNodeVersion = async (run: Run, cwd: string): Promise<DiagnosticCheck> => {
  const result = await run('node', ['--version']);

  if (result.exitCode !== 0) {
    return { label: 'Node.js', status: 'error', detail: 'not found' };
  }

  return getNodeVersionStatus(result.stdout.trim(), readPackageJson(cwd)?.engines?.node);
};

const checkGlobalTool = async (run: Run, tool: string): Promise<DiagnosticCheck> => {
  const result = await run('which', [tool]);

  if (result.exitCode === 0) return { label: tool, status: 'ok' };

  const npxResult = await run('npx', [tool, '--version']);

  if (npxResult.exitCode === 0) {
    return { label: tool, status: 'ok', detail: 'available via npx' };
  }

  return { label: tool, status: 'warn', detail: 'not installed' };
};

const getBranchMatch = (branchLine: string) =>
  branchLine.match(/^## (.+?)(?:\.\.\.|$)/)?.[1] ?? 'unknown';

const getAheadCount = (branchLine: string) => {
  const match = branchLine.match(/ahead (\d+)/);

  return match ? Number.parseInt(match[1], 10) : 0;
};

const getBehindCount = (branchLine: string) => {
  const match = branchLine.match(/behind (\d+)/);

  return match ? Number.parseInt(match[1], 10) : 0;
};

const buildGitDetail = (branchLine: string, dirtyCount: number) => {
  const ahead = getAheadCount(branchLine);
  const behind = getBehindCount(branchLine);
  const parts = [getBranchMatch(branchLine)];

  if (dirtyCount > 0) parts.push(`${dirtyCount} uncommitted`);

  if (ahead > 0) parts.push(`${ahead} ahead`);

  if (behind > 0) parts.push(`${behind} behind`);

  return {
    detail: parts.join(', '),
    isClean: dirtyCount === 0 && ahead === 0 && behind === 0,
  };
};

const checkGitStatus = async (run: Run, cwd: string): Promise<DiagnosticCheck> => {
  const result = await run('git', ['status', '--porcelain', '--branch'], { cwd });

  if (result.exitCode !== 0) {
    return { label: 'Git', status: 'error', detail: 'not a git repository' };
  }

  const lines = result.stdout.trim().split('\n');
  const { detail, isClean } = buildGitDetail(lines[0] ?? '', lines.length - 1);

  return {
    label: 'Git',
    status: isClean ? 'ok' : 'warn',
    detail,
  };
};

const checkDatabase = async (run: Run, host: string): Promise<DiagnosticCheck> => {
  const result = await run('pg_isready', ['-h', host]);

  if (result.exitCode === 127 || result.stderr.includes('not found')) {
    return { label: 'PostgreSQL', status: 'warn', detail: 'pg_isready not installed' };
  }

  if (result.exitCode !== 0) {
    return { label: 'PostgreSQL', status: 'error', detail: 'not reachable' };
  }

  return { label: 'PostgreSQL', status: 'ok', detail: 'accepting connections' };
};

const getInstallMarker = (
  cwd: string,
  manager: ReturnType<typeof getPackageManager>,
): string | null => {
  if (manager === 'npm') return join(cwd, 'node_modules', '.package-lock.json');

  if (manager === 'pnpm') return join(cwd, 'node_modules', '.pnpm', 'lock.yaml');

  if (manager === 'yarn') return join(cwd, 'node_modules', '.yarn-integrity');

  return null;
};

const checkDependencyFreshness = async (cwd: string): Promise<DiagnosticCheck> => {
  const lockfile = getPackageManagerLockfile(cwd);
  const nodeModulesPath = join(cwd, 'node_modules');

  if (!lockfile) {
    return { label: 'Dependencies', status: 'warn', detail: 'no supported lockfile found' };
  }

  if (!existsSync(nodeModulesPath)) {
    return { label: 'Dependencies', status: 'warn', detail: 'node_modules is missing' };
  }

  const manager = getPackageManager(cwd);
  const installMarker = getInstallMarker(cwd, manager);

  if (!installMarker || !existsSync(installMarker)) {
    return { label: 'Dependencies', status: 'ok', detail: `${manager} dependencies installed` };
  }

  try {
    const lockStat = statSync(join(cwd, lockfile));
    const installStat = statSync(installMarker);

    if (lockStat.mtimeMs > installStat.mtimeMs) {
      return {
        label: 'Dependencies',
        status: 'warn',
        detail: `${lockfile} is newer than installed state`,
      };
    }

    return { label: 'Dependencies', status: 'ok', detail: `${manager} dependencies installed` };
  } catch {
    return { label: 'Dependencies', status: 'warn', detail: 'could not check freshness' };
  }
};

export const runAllDiagnostics = async (
  requirements?: NonNullable<ManagedProvider['maintenance']>['diagnostics'],
  { run = runCapture, cwd = process.cwd() }: { run?: Run; cwd?: string } = {},
): Promise<DiagnosticCheck[]> => {
  const [node, git, deps, tools, database] = await Promise.all([
    checkNodeVersion(run, cwd),
    checkGitStatus(run, cwd),
    checkDependencyFreshness(cwd),
    Promise.all((requirements?.tools ?? []).map((tool) => checkGlobalTool(run, tool))),
    requirements?.databaseHost ? checkDatabase(run, requirements.databaseHost) : undefined,
  ]);

  return [node, ...tools, git, ...(database ? [database] : []), deps];
};
