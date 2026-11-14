import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { runAllDiagnostics } from '@visor/cli-shared/features/env-tools/diagnostics';
import type { EnvCheckGroup } from '@visor/cli-shared/features/env-tools/env-files';
import type { ManagedProvider } from '@visor/cli-shared/managed/provider';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { RunningProcess } from '@visor/cli-shared/types/common';
import { filterByPortRange, getRunningProcesses } from '@visor/cli-shared/utils/process';
import type { PortRange } from '@visor/shared/network';
import chalk from 'chalk';

export type StatusOptions = {
  diagnostics?: NonNullable<ManagedProvider['maintenance']>['diagnostics'];
  processMatchers: string[];
  portRange?: PortRange;
  /** Folders under the root that should each have an AGENTS.md. */
  agentDirs: string[];
  envFiles: EnvCheckGroup[];
};

const ok = (value: boolean) => (value ? chalk.green(icons.success) : chalk.red(icons.error));

const statusIcon = (status: 'ok' | 'warn' | 'error') =>
  status === 'ok'
    ? chalk.green(icons.success)
    : status === 'warn'
      ? chalk.yellow(icons.warning)
      : chalk.red(icons.error);

const section = (title: string) => console.log(colors.secondary(title));

const entry = (icon: string, label: string, detail = '', indent = '  ') =>
  console.log(`${indent}${icon} ${label}${detail}`);

export const formatProcess = (process: RunningProcess) =>
  `Port ${process.port} ${icons.arrow} ${process.process} (PID: ${process.pid})${process.detail ? ` ${process.detail}` : ''}`;

const printProcesses = async ({ processMatchers, portRange }: StatusOptions) => {
  section(`\n${icons.gear} Service Status\n`);
  section('Active Processes:');

  try {
    const all = await getRunningProcesses(processMatchers);
    const processes = portRange ? filterByPortRange(all, portRange) : all;

    if (processes.length === 0) console.log('  No active processes');

    for (const process of processes) console.log(`  ${formatProcess(process)}`);
  } catch (error) {
    console.error(`  ${icons.error} ${error instanceof Error ? error.message : String(error)}`);
  }
};

const printSetupFiles = (root: string, agentDirs: string[]) => {
  section('\nSetup Files:');
  entry(ok(existsSync(join(root, 'AGENTS.md'))), 'AGENTS.md');

  for (const dir of agentDirs)
    entry(ok(existsSync(join(root, dir, 'AGENTS.md'))), `${dir}/AGENTS.md`);

  entry(ok(existsSync(join(root, '.claude'))), '.claude/');
};

const printEnvFiles = (groups: EnvCheckGroup[]) => {
  section('\nEnvironment Files:');

  for (const group of groups) {
    console.log(chalk.gray(`  ${group.name}:`));

    for (const file of group.files) {
      entry(
        file.exists ? chalk.green(icons.success) : chalk.yellow(icons.warning),
        file.label,
        file.exists ? '' : chalk.yellow(` (missing: ${file.path})`),
        '    ',
      );
    }
  }
};

const printDiagnostics = async (requirements: StatusOptions['diagnostics']) => {
  section('\nDiagnostics:');

  for (const check of await runAllDiagnostics(requirements)) {
    entry(
      statusIcon(check.status),
      check.label,
      check.detail ? chalk.gray(` (${check.detail})`) : '',
    );
  }
};

export const printStatus = async (options: StatusOptions, root = process.cwd()) => {
  await printProcesses(options);
  printSetupFiles(root, options.agentDirs);
  printEnvFiles(options.envFiles);
  await printDiagnostics(options.diagnostics);
  console.log();
};
