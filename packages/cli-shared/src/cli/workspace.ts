import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { runCapture } from '@visor/cli-shared/process/shell';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { shellWord } from '@visor/shared/terminal/shell-quote';
import { JsonObjectSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

// After a worktree is created it opens as a Herdr workspace or tmux session with nvim, a shell and pi.
// Outside a multiplexer the CLI can't change its parent shell's directory, so it leaves the path in
// the file the shell wrapper (apps/cli/bin/visor-wrapper.sh) made for this one run, for the wrapper to `cd` into.

export type OpenOptions = {
  startCommand?: string[];
  from?: string;
};

const sessionName = (dir: string) =>
  basename(dir.replace(/\/$/, ''))
    .replaceAll(/[^\w-]/g, '-')
    .replaceAll(/^-+|-+$/g, '') || 'worktree';

// Herdr answers with nested JSON; the first match of the field anywhere in it is the one created.
const findField = (value: unknown, field: string): string => {
  const record = Array.isArray(value) ? value : z.safeParse(JsonObjectSchema, value).data;

  if (!record) return '';

  if (!Array.isArray(record) && typeof record[field] === 'string') return record[field];

  for (const child of Object.values(record)) {
    const found = findField(child, field);

    if (found) return found;
  }

  return '';
};

const HerdrPanesSchema = z.object({
  result: z.object({
    panes: looseList(z.object({ pane_id: LooseTextSchema, tab_id: LooseTextSchema })),
  }),
});

const herdr = async (args: string[]) => {
  const result = await runCapture('herdr', args);

  if (result.exitCode !== 0) return null;

  try {
    return JSON.parse(result.stdout) as unknown;
  } catch {
    return {};
  }
};

const firstPaneInTab = async (workspace: string, tab: string) => {
  const list = await herdr(['pane', 'list', '--workspace', workspace]);

  const panes = z.safeParse(HerdrPanesSchema, list).data?.result.panes;

  return panes?.find((pane) => pane.tab_id === tab)?.pane_id ?? '';
};

const openInHerdr = async (dir: string, label: string, options: OpenOptions) => {
  const attach = process.env.HERDR_WORKSPACE_ID
    ? ['--workspace', process.env.HERDR_WORKSPACE_ID]
    : ['--cwd', options.from ?? process.cwd()];

  const opened =
    (await herdr([
      'worktree',
      'open',
      ...attach,
      '--path',
      dir,
      '--label',
      label,
      '--focus',
      '--json',
    ])) ?? (await herdr(['workspace', 'create', '--cwd', dir, '--label', label, '--focus']));

  const workspace = findField(opened, 'workspace_id');

  if (!workspace) return false;

  const editorTab = findField(opened, 'tab_id');
  const editorPane = findField(await herdr(['pane', 'list', '--workspace', workspace]), 'pane_id');

  if (editorTab) await herdr(['tab', 'rename', editorTab, 'nvim']);

  if (editorPane) await herdr(['pane', 'run', editorPane, 'nvim']);

  for (const [tabLabel, command] of [
    ['zsh', options.startCommand?.map(shellWord).join(' ')],
    ['pi', 'pi'],
  ] as const) {
    const tab = findField(
      await herdr([
        'tab',
        'create',
        '--workspace',
        workspace,
        '--cwd',
        dir,
        '--label',
        tabLabel,
        '--no-focus',
      ]),
      'tab_id',
    );

    const pane = tab && command ? await firstPaneInTab(workspace, tab) : '';

    if (pane && command) await herdr(['pane', 'run', pane, command]);
  }

  await herdr(['workspace', 'focus', workspace]);

  return true;
};

const tmux = (args: string[]) => runCapture('tmux', args);

const openInTmux = async (dir: string, session: string, options: OpenOptions) => {
  const exists = (await tmux(['has-session', '-t', `=${session}`])).exitCode === 0;

  if (!exists) {
    if ((await tmux(['new-session', '-d', '-s', session, '-c', dir])).exitCode !== 0) return false;

    const editor = (
      await tmux(['display-message', '-p', '-t', `=${session}:`, '#{window_id}'])
    ).stdout.trim();

    const shell = (
      await tmux(['new-window', '-P', '-F', '#{pane_id}', '-t', `=${session}:`, '-c', dir])
    ).stdout.trim();

    await tmux(['send-keys', '-t', editor, 'nvim', 'C-m']);

    if (shell && options.startCommand) {
      await tmux([
        'send-keys',
        '-t',
        shell,
        '-l',
        '--',
        [`cd ${shellWord(dir)}`, options.startCommand.map(shellWord).join(' ')].join(' && '),
      ]);
      await tmux(['send-keys', '-t', shell, 'C-m']);
    }

    const pi = (
      await tmux(['new-window', '-P', '-F', '#{pane_id}', '-t', `=${session}:`, '-c', dir])
    ).stdout.trim();

    if (pi) await tmux(['send-keys', '-t', pi, 'pi', 'C-m']);

    if (editor) await tmux(['select-window', '-t', editor]);
  }

  return (await tmux(['switch-client', '-t', `=${session}`])).exitCode === 0;
};

export const openWorkspace = async (dir: string, options: OpenOptions = {}) => {
  const name = sessionName(dir);

  const opened =
    (process.env.HERDR_ENV === '1' && (await openInHerdr(dir, name, options))) ||
    (Boolean(process.env.TMUX) && (await openInTmux(dir, name, options)));

  const cdFile = process.env.VISOR_CD_FILE;

  if (!opened && cdFile) writeFileSync(cdFile, dir, 'utf8');

  return opened ? 'opened' : 'cd';
};

let queued: { dir: string; startCommand?: string[] } | null = null;

export const queueWorkspace = (dir: string, startCommand?: string[]) => {
  queued = { dir, startCommand };
};

export const openQueuedWorkspace = async (from?: string) => {
  if (!queued) return;

  const { dir, startCommand } = queued;

  queued = null;
  await openWorkspace(dir, { startCommand, from });
  console.log(colors.success(`\n${icons.success} Worktree created: ${dir}`));
};
