import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { insideRex, openRexTab, rexSplit, rexTerminal } from '@visor/cli-shared/features/rex/rex';
import type { RexRunner } from '@visor/cli-shared/features/rex/rex';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { shellWord } from '@visor/shared/terminal/shell-quote';

// oxlint-disable-next-line visor/comments
// Outside Rex the CLI can't change its parent shell's directory, so it leaves the path in the file
// the shell wrapper (apps/cli/bin/visor-wrapper.sh) made for this one run, for the wrapper to `cd` into.

const tabName = (dir: string) =>
  basename(dir.replace(/\/$/, ''))
    .replaceAll(/[^\w-]/g, '-')
    .replaceAll(/^-+|-+$/g, '') || 'worktree';

const workspaceLayout = (dir: string, startCommand?: string[]) =>
  rexSplit(
    'right',
    rexTerminal({ label: 'nvim', cwd: dir, input: 'nvim' }),
    rexSplit(
      'below',
      rexTerminal({ label: 'shell', cwd: dir, input: startCommand?.map(shellWord).join(' ') }),
      rexTerminal({ label: 'pi', cwd: dir, input: 'pi' }),
    ),
    0.6,
  );

export const openWorkspace = async (dir: string, startCommand?: string[], run?: RexRunner) => {
  const opened =
    insideRex() &&
    (await openRexTab(tabName(dir), workspaceLayout(dir, startCommand), run)) !== null;

  const cdFile = process.env.VISOR_CD_FILE;

  if (!opened && cdFile) writeFileSync(cdFile, dir, 'utf8');

  return opened ? 'opened' : 'cd';
};

let queued: { dir: string; startCommand?: string[] } | null = null;

export const queueWorkspace = (dir: string, startCommand?: string[]) => {
  queued = { dir, startCommand };
};

export const openQueuedWorkspace = async () => {
  if (!queued) return;

  const { dir, startCommand } = queued;

  queued = null;
  await openWorkspace(dir, startCommand);
  console.log(colors.success(`\n${icons.success} Worktree created: ${dir}`));
};
