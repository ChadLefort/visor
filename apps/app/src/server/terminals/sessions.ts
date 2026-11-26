import { basename } from 'node:path';

import { chatHarnessForProgram } from '@visor/shared/terminal-chat';
import type { TerminalSize } from '@visor/shared/terminals';
import type { Subprocess } from 'bun';

const PS_TIMEOUT_MS = 250;
const SCRIPT_RUNTIMES = new Set(['node', 'bun', 'deno', 'python', 'python3', 'env']);

type ProcessRow = { pid: number; ppid: number; comm: string; args: string };

const programFromRow = ({ comm, args }: ProcessRow): string => {
  const base = basename(comm).replace(/^-/, '');

  if (!SCRIPT_RUNTIMES.has(base.toLowerCase())) return base;

  const tokens = args.trim().split(/\s+/).slice(1);
  const script = tokens.find((token) => !token.startsWith('-'));

  return script ? basename(script).replace(/^-/, '') : base;
};

/** Finds the active descendant process of a shell `rootPid`, preferring a supported chat harness. */
export const parseProcessTable = (
  output: string,
  rootPid: number,
): { pid: number; program: string } | undefined => {
  const byParent = new Map<number, ProcessRow[]>();
  let rootRow: ProcessRow | undefined;

  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(line);

    if (!match) continue;

    const row: ProcessRow = {
      pid: Number(match[1]),
      ppid: Number(match[2]),
      comm: match[3]!,
      args: match[4] ?? '',
    };

    if (row.pid === rootPid) rootRow = row;

    const children = byParent.get(row.ppid) ?? [];

    children.push(row);
    byParent.set(row.ppid, children);
  }

  const descendants: ProcessRow[] = [];
  const queue = [...(byParent.get(rootPid) ?? [])];
  const seen = new Set<number>([rootPid]);

  while (queue.length > 0) {
    const next = queue.shift()!;

    if (seen.has(next.pid)) continue;

    seen.add(next.pid);
    descendants.push(next);

    for (const child of byParent.get(next.pid) ?? []) queue.push(child);
  }

  for (let index = descendants.length - 1; index >= 0; index -= 1) {
    const row = descendants[index]!;
    const program = programFromRow(row);

    if (chatHarnessForProgram(program)) return { pid: row.pid, program };
  }

  const fallback = descendants.at(-1) ?? rootRow;

  return fallback ? { pid: fallback.pid, program: programFromRow(fallback) } : undefined;
};

/** Parses `lsof -a -d cwd -Fn -p <pid>` output into the process's current working directory. */
export const parseLsofCwd = (output: string): string | undefined => {
  for (const line of output.split('\n')) {
    if (!line.startsWith('n/')) continue;

    const dir = line.slice(1).trim();

    if (dir) return dir;
  }

  return undefined;
};

const runBoundedPs = async (argv: string[]): Promise<string | undefined> => {
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    proc = Bun.spawn(argv, { stdout: 'pipe', stderr: 'ignore' });

    const stdout = proc.stdout;

    if (!stdout || typeof stdout === 'number') return undefined;

    return await Promise.race([
      new Response(stdout).text(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          proc?.kill();
          resolve(undefined);
        }, PS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const processCwd = async (pid: number): Promise<string | undefined> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  const output = await runBoundedPs(['lsof', '-a', '-d', 'cwd', '-Fn', '-p', String(pid)]);

  return output ? parseLsofCwd(output) : undefined;
};

/** Inspects the foreground descendant of a Visor terminal shell using `ps` and `lsof` (250ms timeout). */
export const foregroundProcess = async (
  pid: number,
): Promise<{ pid: number; program: string; cwd?: string } | undefined> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  const output = await runBoundedPs(['ps', '-eo', 'pid=,ppid=,comm=,args=']);
  const detected = output ? parseProcessTable(output, pid) : undefined;

  if (!detected) return undefined;

  const cwd = await processCwd(detected.pid);

  return cwd ? { ...detected, cwd } : detected;
};

// Enough scrollback to redraw a reopened panel without keeping a whole session in memory.
const REPLAY_BYTES = 256 * 1024;

type Listener = { data: (text: string) => void; exit: () => void };

type Session = {
  terminal: Bun.Terminal;
  process: Subprocess;
  cwd: string;
  decoder: TextDecoder;
  replay: string[];
  replayBytes: number;
  listeners: Set<Listener>;
};

type TerminalOptions = {
  shell?: string;
  environment?: () => Record<string, string | undefined>;
};

type Sessions = Map<string, Session>;

type TerminalContext = {
  sessions: Sessions;
  shell: string;
  environment: () => Record<string, string | undefined>;
};

const remember = (session: Session, text: string) => {
  session.replay.push(text);
  session.replayBytes += text.length;

  while (session.replayBytes > REPLAY_BYTES && session.replay.length > 1)
    session.replayBytes -= session.replay.shift()?.length ?? 0;
};

// Returns the folder the shell runs in: a reopened one keeps its own, even after the worktree appears.
const openSession = (context: TerminalContext, id: string, cwd: string, size: TerminalSize) => {
  const { sessions } = context;
  const existing = sessions.get(id);

  if (existing) {
    existing.terminal.resize(size.cols, size.rows);

    return existing.cwd;
  }

  const terminal = new Bun.Terminal({
    ...size,
    name: 'xterm-256color',
    data: (_terminal, bytes) => {
      const session = sessions.get(id);

      if (!session) return;

      const text = session.decoder.decode(bytes, { stream: true });

      remember(session, text);

      for (const listener of session.listeners) listener.data(text);
    },
  });

  // A login shell on a PTY is interactive too, so it reads the owner's whole zsh profile.
  const child = Bun.spawn([context.shell, '-l'], {
    cwd,
    terminal,
    env: { ...context.environment(), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });

  const session: Session = {
    terminal,
    process: child,
    cwd,
    decoder: new TextDecoder(),
    replay: [],
    replayBytes: 0,
    listeners: new Set(),
  };

  sessions.set(id, session);

  void child.exited.then(() => {
    if (sessions.get(id) !== session) return;

    sessions.delete(id);
    terminal.close();

    for (const listener of session.listeners) listener.exit();
  });

  return cwd;
};

const subscribe = (sessions: Sessions, id: string, listener: Listener) => {
  const session = sessions.get(id);

  if (!session) {
    listener.exit();

    return () => {};
  }

  listener.data(session.replay.join(''));
  session.listeners.add(listener);

  return () => session.listeners.delete(listener);
};

const closeSession = (sessions: Sessions, id: string) => {
  const session = sessions.get(id);

  if (!session) return;

  sessions.delete(id);
  session.process.kill('SIGHUP');
  session.terminal.close();

  for (const listener of session.listeners) listener.exit();
};

// One login shell per conversation (or home), kept alive while the panel is hidden.
export const createTerminals = ({
  shell = process.env.SHELL || '/bin/zsh',
  environment = () => process.env,
}: TerminalOptions = {}) => {
  const sessions: Sessions = new Map();
  const close = (id: string) => closeSession(sessions, id);

  return {
    open: (id: string, cwd: string, size: TerminalSize) =>
      openSession({ sessions, shell, environment }, id, cwd, size),
    subscribe: (id: string, listener: Listener) => subscribe(sessions, id, listener),
    close,
    /** The folder a running shell started in. */
    folder: (id: string) => sessions.get(id)?.cwd,
    /** The process id of a running shell, if open. */
    pid: (id: string) => sessions.get(id)?.process.pid,
    /** Recent terminal output retained in memory for replay and session matching. */
    replay: (id: string) => sessions.get(id)?.replay.join('') ?? '',
    write: (id: string, data: string) => sessions.get(id)?.terminal.write(data),
    resize: (id: string, size: TerminalSize) =>
      sessions.get(id)?.terminal.resize(size.cols, size.rows),
    closeAll: () => {
      for (const id of [...sessions.keys()]) close(id);
    },
  };
};

export type Terminals = ReturnType<typeof createTerminals>;
