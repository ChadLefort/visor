import { basename } from 'node:path';

import { chatHarnessForProgram, type TerminalChatStatus } from '@visor/shared/terminal-chat';
import type { TerminalSize } from '@visor/shared/terminals';
import type { Subprocess } from 'bun';

import { createHarnessWatch, type HarnessWatch } from './harness-watch';
import { runBoundedCommand } from './run-bounded';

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

const processCwd = async (pid: number): Promise<string | undefined> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  const output = await runBoundedCommand(['lsof', '-a', '-d', 'cwd', '-Fn', '-p', String(pid)]);

  return output ? parseLsofCwd(output) : undefined;
};

type ForegroundProgram = { pid: number; program: string };

/** Finds the foreground descendant of a Visor terminal shell using `ps` (250ms timeout). */
const foregroundProgram = async (pid: number): Promise<ForegroundProgram | undefined> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  const output = await runBoundedCommand(['ps', '-eo', 'pid=,ppid=,comm=,args=']);

  return output ? parseProcessTable(output, pid) : undefined;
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
  harness: HarnessWatch;
};

type TerminalOptions = {
  shell?: string;
  environment?: () => Record<string, string | undefined>;
  /** What runs in front of a shell, given its process id. */
  detect?: (pid: number) => Promise<ForegroundProgram | undefined>;
};

type Sessions = Map<string, Session>;

type HarnessListener = (terminalId: string, status: TerminalChatStatus) => void;

type TerminalContext = {
  sessions: Sessions;
  shell: string;
  environment: () => Record<string, string | undefined>;
  detect: (pid: number) => Promise<ForegroundProgram | undefined>;
  /** Who hears each shell's harness change. */
  harnessListeners: Set<HarnessListener>;
};

const remember = (session: Session, text: string) => {
  session.replay.push(text);
  session.replayBytes += text.length;

  while (session.replayBytes > REPLAY_BYTES && session.replay.length > 1)
    session.replayBytes -= session.replay.shift()?.length ?? 0;
};

// Returns the folder the shell runs in: a reopened one keeps its own, even after the worktree appears.
const openSession = (context: TerminalContext, id: string, cwd: string, size: TerminalSize) => {
  const { sessions, harnessListeners } = context;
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
      session.harness.output();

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
    harness: createHarnessWatch(
      async () => (await context.detect(child.pid))?.program,
      (status) => {
        for (const listener of harnessListeners) listener(id, status);
      },
    ),
  };

  sessions.set(id, session);

  void child.exited.then(() => {
    if (sessions.get(id) !== session) return;

    sessions.delete(id);
    terminal.close();
    session.harness.ended();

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
  session.harness.ended();

  for (const listener of session.listeners) listener.exit();
};

// One login shell per conversation (or home), kept alive while the panel is hidden.
export const createTerminals = ({
  shell = process.env.SHELL || '/bin/zsh',
  environment = () => process.env,
  detect = foregroundProgram,
}: TerminalOptions = {}) => {
  const context: TerminalContext = {
    sessions: new Map(),
    shell,
    environment,
    detect,
    harnessListeners: new Set(),
  };

  const { sessions, harnessListeners } = context;
  const close = (id: string) => closeSession(sessions, id);

  return {
    open: (id: string, cwd: string, size: TerminalSize) => openSession(context, id, cwd, size),
    subscribe: (id: string, listener: Listener) => subscribe(sessions, id, listener),
    close,
    /** What runs in front of a shell, if it's open, and the folder it runs in (`lsof`, 250ms timeout). */
    foreground: async (id: string): Promise<(ForegroundProgram & { cwd?: string }) | undefined> => {
      const pid = sessions.get(id)?.process.pid;
      const found = pid ? await detect(pid) : undefined;
      const cwd = found && (await processCwd(found.pid));

      return found && cwd ? { ...found, cwd } : found;
    },
    /**
     * Sends the chat harness each open shell runs, as far as it's known, then each change, with
     * null once a shell runs none or ends.
     */
    watchHarnesses: (listener: HarnessListener) => {
      for (const [id, session] of sessions) {
        const status = session.harness.current();

        if (status) listener(id, status);
      }

      harnessListeners.add(listener);

      return () => {
        harnessListeners.delete(listener);
      };
    },
    /** The folder a running shell started in. */
    folder: (id: string) => sessions.get(id)?.cwd,
    /** Recent terminal output retained in memory for replay and session matching. */
    replay: (id: string) => sessions.get(id)?.replay.join('') ?? '',
    write: (id: string, data: string) => {
      const session = sessions.get(id);

      session?.terminal.write(data);
      session?.harness.input(data);
    },
    resize: (id: string, size: TerminalSize) =>
      sessions.get(id)?.terminal.resize(size.cols, size.rows),
    closeAll: () => {
      for (const id of [...sessions.keys()]) close(id);
    },
  };
};

export type Terminals = ReturnType<typeof createTerminals>;
