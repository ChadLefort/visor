import { singleQuote } from '@visor/shared/shell-quote';

import { runCapture } from './shell';

const TMUX_LAUNCH_SHELL = '/bin/sh';

export const isInsideTmux = (): boolean => {
  return Boolean(process.env.TMUX || process.env.HERDR_ENV || process.env.HERDR_PANE_ID);
};

export const getCurrentPaneId = (): string | null => {
  return process.env.HERDR_PANE_ID || process.env.TMUX_PANE || null;
};

const buildPaneCommandScript = (command: string, args: string[], holdOpen = true): string => {
  const escapedCommand = [command, ...args].map(singleQuote).join(' ');
  const loginShell = process.env.SHELL?.trim();

  if (!holdOpen || !loginShell) return escapedCommand;

  return `${escapedCommand}; exec ${singleQuote(loginShell)} -l`;
};

type SplitOptions = {
  /** 'h' for horizontal (left/right), 'v' for vertical (top/bottom). Default: 'h' */
  direction?: 'h' | 'v';
  /** Target pane to split. If omitted, splits the current pane. */
  targetPane?: string;
  cwd?: string;
  env?: Record<string, string>;
};

type NewWindowOptions = {
  /** Name shown in the multiplexer tab/window list. */
  windowName?: string;
  cwd?: string;
  env?: Record<string, string>;
  /** Select (focus) the new window. Defaults to true. */
  select?: boolean;
  /** Keep the window open after the command exits so output can be read. Defaults to true. */
  holdOpen?: boolean;
};

type HerdrTabCreateResponse = {
  result?: {
    root_pane?: {
      pane_id?: string;
    };
    tab?: {
      tab_id?: string;
    };
  };
};

type HerdrPaneSplitResponse = {
  result?: {
    pane?: {
      pane_id?: string;
    };
  };
};

const parseJson = <T>(value: string): T | null => {
  try {
    return JSON.parse(value) as T;
  } catch {
    // Malformed multiplexer metadata cannot identify a usable pane.

    return null;
  }
};

const isInsideHerdr = () => Boolean(process.env.HERDR_ENV || process.env.HERDR_PANE_ID);
const currentHerdrPaneId = () => process.env.HERDR_PANE_ID || null;

const pushEnvArgs = (target: string[], env?: Record<string, string>) => {
  if (!env) return;

  for (const [key, value] of Object.entries(env)) {
    target.push('--env', `${key}=${value}`);
  }
};

const herdrNewWindow = async (
  command: string,
  args: string[],
  options?: NewWindowOptions,
): Promise<string | null> => {
  const createArgs = ['tab', 'create'];

  if (options?.cwd) createArgs.push('--cwd', options.cwd);

  if (options?.windowName) createArgs.push('--label', options.windowName);

  pushEnvArgs(createArgs, options?.env);
  createArgs.push((options?.select ?? true) ? '--focus' : '--no-focus');

  const created = await runCapture('herdr', createArgs);

  if (created.exitCode !== 0) return null;

  const parsed = parseJson<HerdrTabCreateResponse>(created.stdout);
  const paneId = parsed?.result?.root_pane?.pane_id;
  const tabId = parsed?.result?.tab?.tab_id;

  if (!paneId || !tabId) return null;

  const script = buildPaneCommandScript(command, args, options?.holdOpen ?? true);
  const run = await runCapture('herdr', ['pane', 'run', paneId, script]);

  return run.exitCode === 0 ? tabId : null;
};

const herdrSplitAndRun = async (
  command: string,
  args: string[],
  options?: SplitOptions,
): Promise<string | null> => {
  const splitDirection = options?.direction === 'v' ? 'down' : 'right';
  const targetPane = options?.targetPane ?? currentHerdrPaneId();
  const splitArgs = ['pane', 'split'];

  if (targetPane) splitArgs.push(targetPane);

  splitArgs.push('--direction', splitDirection, '--no-focus');

  if (options?.cwd) splitArgs.push('--cwd', options.cwd);

  pushEnvArgs(splitArgs, options?.env);

  const split = await runCapture('herdr', splitArgs);

  if (split.exitCode !== 0) return null;

  const parsed = parseJson<HerdrPaneSplitResponse>(split.stdout);
  const paneId = parsed?.result?.pane?.pane_id;

  if (!paneId) return null;

  const run = await runCapture('herdr', [
    'pane',
    'run',
    paneId,
    buildPaneCommandScript(command, args),
  ]);

  return run.exitCode === 0 ? paneId : null;
};

const tmuxNewWindowOnly = async (
  command: string,
  args: string[] = [],
  options?: NewWindowOptions,
): Promise<string | null> => {
  const select = options?.select ?? true;
  const holdOpen = options?.holdOpen ?? true;
  const windowArgs = ['new-window', '-P', '-F', '#{window_id}'];

  if (!select) windowArgs.push('-d');

  if (options?.windowName) windowArgs.push('-n', options.windowName);

  if (options?.cwd) windowArgs.push('-c', options.cwd);

  if (options?.env) {
    for (const [key, value] of Object.entries(options.env)) {
      windowArgs.push('-e', `${key}=${value}`);
    }
  }

  windowArgs.push(TMUX_LAUNCH_SHELL, '-lc', buildPaneCommandScript(command, args, holdOpen));

  const result = await runCapture('tmux', windowArgs);

  if (result.exitCode !== 0) return null;

  const windowId = result.stdout.trim();

  return windowId || null;
};

/**
 * Open a new tmux window or Herdr tab and run a command in it.
 */
export const tmuxNewWindow = async (
  command: string,
  args: string[] = [],
  options?: NewWindowOptions,
): Promise<string | null> => {
  try {
    if (isInsideHerdr()) return await herdrNewWindow(command, args, options);

    return await tmuxNewWindowOnly(command, args, options);
  } catch {
    // The caller can fall back when opening a multiplexer window fails.

    return null;
  }
};

const tmuxSplitAndRunOnly = async (
  command: string,
  args: string[] = [],
  options?: SplitOptions,
): Promise<string | null> => {
  const dir = options?.direction ?? 'h';
  const splitArgs = ['split-window', `-${dir}`, '-d', '-P', '-F', '#{pane_id}'];

  if (options?.targetPane) splitArgs.push('-t', options.targetPane);

  if (options?.cwd) splitArgs.push('-c', options.cwd);

  if (options?.env) {
    for (const [key, value] of Object.entries(options.env)) {
      splitArgs.push('-e', `${key}=${value}`);
    }
  }

  splitArgs.push(TMUX_LAUNCH_SHELL, '-lc', buildPaneCommandScript(command, args));

  const split = await runCapture('tmux', splitArgs);

  if (split.exitCode !== 0) return null;

  const paneId = split.stdout.trim();

  return paneId || null;
};

/**
 * Split a tmux/Herdr pane and run a command in the new pane.
 */
export const tmuxSplitAndRun = async (
  command: string,
  args: string[] = [],
  options?: SplitOptions,
): Promise<string | null> => {
  try {
    if (isInsideHerdr()) return await herdrSplitAndRun(command, args, options);

    return await tmuxSplitAndRunOnly(command, args, options);
  } catch {
    // The caller can fall back when opening a multiplexer pane fails.

    return null;
  }
};
