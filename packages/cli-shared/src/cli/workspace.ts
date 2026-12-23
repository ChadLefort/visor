import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { insideRex, openRexTab, rexSplit, rexTerminal } from '@visor/cli-shared/features/rex/rex';
import type { RexLayout } from '@visor/cli-shared/features/rex/rex';
import { runForeground } from '@visor/cli-shared/process/shell';
import { shellWord } from '@visor/shared/terminal/shell-quote';

const tabName = (dir: string) =>
  basename(dir.replace(/\/$/, ''))
    .replaceAll(/[^\w-]/g, '-')
    .replaceAll(/^-+|-+$/g, '') || 'worktree';

const shellPane = (dir: string, command?: string[]) =>
  rexTerminal({ label: 'shell', cwd: dir, input: command?.map(shellWord).join(' ') });

const openTab = async (dir: string, beside: RexLayout) => {
  const nvim = rexTerminal({ label: 'nvim', cwd: dir, input: 'nvim' });

  return (
    insideRex() && (await openRexTab(tabName(dir), rexSplit('right', nvim, beside, 0.6))) !== null
  );
};

export const openVmWorkspace = async (dir: string, shell: string[]) => {
  if (await openTab(dir, shellPane(dir, shell))) return 0;

  const [command = '', ...args] = shell;

  return runForeground(command, args);
};

export const openWorkspace = async (dir: string, startCommand?: string[]) => {
  const pi = rexTerminal({ label: 'pi', cwd: dir, input: 'pi' });
  const opened = await openTab(dir, rexSplit('below', shellPane(dir, startCommand), pi));

  // oxlint-disable-next-line visor/comments
  // Outside Rex the CLI can't change its parent shell's directory, so the wrapper
  // (apps/cli/bin/visor-wrapper.sh) `cd`s into the path left in this file.
  const cdFile = process.env.VISOR_CD_FILE;

  if (!opened && cdFile) writeFileSync(cdFile, dir, 'utf8');

  return opened ? 'opened' : 'cd';
};
