import { basename } from 'node:path';

import { chatHarnessForProgram } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import type { TerminalForeground, TerminalSize } from '@visor/shared/terminal/terminals';
import type { Subprocess } from 'bun';

import { readProcessCwd, readProcessTable } from '~/server/processes/inspect';
import { homeDirectory } from '~/server/runtime/home';

import { createHarnessWatch } from './harness-watch';
import type { HarnessWatch } from './harness-watch';
import { createReplay } from './replay';

const SCRIPT_RUNTIMES = new Set(['node', 'bun', 'deno', 'python', 'python3', 'env']);

type ProcessRow = {
  pid: number;
  ppid: number;
  group: number;
  front: number;
  comm: string;
  args: string;
};

const cleanCommand = (name: string) =>
  basename(name)
    .replace(/^-/, '')
    .replace(/^\((.+)\)$/, '$1');

const programFromRow = ({ comm, args }: ProcessRow): string => {
  const base = cleanCommand(comm);

  if (!SCRIPT_RUNTIMES.has(base.toLowerCase())) {
    return base;
  }

  const tokens = args.trim().split(/\s+/).slice(1);
  const script = tokens.find((token) => !token.startsWith('-'));

  return script ? cleanCommand(script) : base;
};

const indexProcessTable = (output: string, rootPid: number) => {
  const byParent = new Map<number, ProcessRow[]>();
  let rootRow: ProcessRow | undefined;

  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s*(.*)$/.exec(line);
    const comm = match?.[5];

    if (!match || !comm) {
      continue;
    }

    const row: ProcessRow = {
      pid: Number(match[1]),
      ppid: Number(match[2]),
      group: Number(match[3]),
      front: Number(match[4]),
      comm,
      args: match[6] ?? '',
    };

    if (row.pid === rootPid) {
      rootRow = row;
    }

    const children = byParent.get(row.ppid) ?? [];

    children.push(row);
    byParent.set(row.ppid, children);
  }

  return { byParent, rootRow };
};

const collectDescendants = (byParent: ReadonlyMap<number, ProcessRow[]>, rootPid: number) => {
  const descendants: ProcessRow[] = [];
  const queue = [...(byParent.get(rootPid) ?? [])];
  const seen = new Set<number>([rootPid]);

  while (queue.length > 0) {
    const next = queue.shift();

    if (!next || seen.has(next.pid)) {
      continue;
    }

    seen.add(next.pid);
    descendants.push(next);

    for (const child of byParent.get(next.pid) ?? []) {
      queue.push(child);
    }
  }

  return descendants;
};

const parseProcessTable = (
  output: string,
  rootPid: number,
): { pid: number; program: string } | undefined => {
  const { byParent, rootRow } = indexProcessTable(output, rootPid);

  // oxlint-disable-next-line visor/comments -- a shell runs a command in a process group it puts in front, and what its prompt and startup files read, like fnm's, in its own
  // Only the group the terminal has in front runs in it. At the prompt that's the shell's own.
  const descendants =
    !rootRow || rootRow.front === rootRow.group
      ? []
      : collectDescendants(byParent, rootPid).filter(({ group }) => group === rootRow.front);

  for (let index = descendants.length - 1; index >= 0; index -= 1) {
    const row = descendants[index];

    if (!row) {
      continue;
    }

    const program = programFromRow(row);

    if (chatHarnessForProgram(program)) {
      return { pid: row.pid, program };
    }
  }

  const fallback = descendants.at(-1) ?? rootRow;

  return fallback ? { pid: fallback.pid, program: programFromRow(fallback) } : undefined;
};

type ForegroundProgram = { pid: number; program: string };

const foregroundProgram = async (pid: number): Promise<ForegroundProgram | undefined> => {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return undefined;
  }

  const output = await readProcessTable();

  return output ? parseProcessTable(output, pid) : undefined;
};

const hasWork = async (pid: number) => {
  const output = await readProcessTable();

  return !output || collectDescendants(indexProcessTable(output, pid).byParent, pid).length > 0;
};

type Listener = {
  data: (text: string) => void;
  exit: () => void;
  foreground?: (foreground: TerminalForeground) => void;
};

type Session = {
  terminal: Bun.Terminal;
  process: Subprocess;
  cwd: string;
  decoder: TextDecoder;
  replay: ReturnType<typeof createReplay>;
  listeners: Set<Listener>;
  unwatchedSince: number;
  foreground?: TerminalForeground;
  harness: HarnessWatch;
};

type TerminalOptions = {
  shell?: string;
  environment?: () => Record<string, string | undefined>;
  detect?: (pid: number) => Promise<ForegroundProgram | undefined>;
  cwd?: (pid: number) => Promise<string | undefined>;
  home?: () => string;
};

type Sessions = Map<string, Session>;

type HarnessListener = (terminalId: string, status: TerminalChatStatus) => void;

type TerminalContext = {
  sessions: Sessions;
  shell: string;
  environment: () => Record<string, string | undefined>;
  detect: (pid: number) => Promise<ForegroundProgram | undefined>;
  cwd: (pid: number) => Promise<string | undefined>;
  home: () => string;
  harnessListeners: Set<HarnessListener>;
};

export const folderLabel = (folder: string, home: string) => {
  if (folder === home) return '~';

  return folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
};

// oxlint-disable-next-line visor/comments -- a shell only changes directory while it's at its prompt
// A running program keeps the shell where it was, so the folder is read only once the shell is back in front.
const lookAt = async (
  context: TerminalContext,
  session: Session,
): Promise<TerminalForeground | undefined> => {
  const shell = session.process.pid;
  const found = await context.detect(shell);

  if (!found) return undefined;

  const busy = found.pid !== shell;
  const folder = (busy ? session.foreground?.folder : await context.cwd(shell)) ?? session.cwd;

  return { program: found.program, folder, label: folderLabel(folder, context.home()), busy };
};

const sameForeground = (one: TerminalForeground | undefined, other: TerminalForeground) =>
  one?.program === other.program && one.folder === other.folder && one.busy === other.busy;

const showForeground = (session: Session, foreground: TerminalForeground | undefined) => {
  if (!foreground || sameForeground(session.foreground, foreground)) return;

  session.foreground = foreground;

  for (const listener of session.listeners) {
    listener.foreground?.(foreground);
  }
};

const handleTerminalData = (sessions: Sessions, id: string, bytes: Uint8Array) => {
  const session = sessions.get(id);

  if (!session) {
    return;
  }

  const text = session.decoder.decode(bytes, { stream: true });

  session.replay.add(text);
  session.harness.output();

  for (const listener of session.listeners) {
    listener.data(text);
  }
};

const spawnShell = (context: TerminalContext, id: string, cwd: string, size: TerminalSize) => {
  // oxlint-disable-next-line visor/comments -- Bun gives a shell its controlling terminal only when spawn makes the Terminal
  // Spawn makes the Terminal, so the shell leads a session of its own with the Terminal in its control.
  // One made first and passed in is in nobody's control: Ctrl+C then reaches nothing the shell runs, a
  // resize never reaches the shell, and the SIGHUP the shell forwards to its jobs reaches this process.
  // A login shell on a PTY is interactive too, so it reads the owner's whole zsh profile.
  const child = Bun.spawn([context.shell, '-l'], {
    cwd,
    terminal: {
      ...size,
      name: 'xterm-256color',
      data: (_terminal, bytes) => handleTerminalData(context.sessions, id, bytes),
    },
    env: { ...context.environment(), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });

  if (!child.terminal) {
    throw new Error('The shell started without a terminal.');
  }

  return { child, terminal: child.terminal };
};

const wireSessionExit = (sessions: Sessions, id: string, session: Session) => {
  void session.process.exited.then(() => {
    if (sessions.get(id) !== session) {
      return;
    }

    sessions.delete(id);
    session.terminal.close();
    session.harness.ended();

    for (const listener of session.listeners) {
      listener.exit();
    }
  });
};

const openSession = (context: TerminalContext, id: string, cwd: string, size: TerminalSize) => {
  const { sessions, harnessListeners } = context;
  const existing = sessions.get(id);

  if (existing) {
    existing.terminal.resize(size.cols, size.rows);

    return existing.cwd;
  }

  const { child, terminal } = spawnShell(context, id, cwd, size);

  const session: Session = {
    terminal,
    process: child,
    cwd,
    decoder: new TextDecoder(),
    replay: createReplay(),
    listeners: new Set(),
    unwatchedSince: Date.now(),
    harness: createHarnessWatch(
      () => lookAt(context, session),
      (status) => {
        for (const listener of harnessListeners) {
          listener(id, status);
        }
      },
      (foreground) => showForeground(session, foreground),
    ),
  };

  sessions.set(id, session);
  wireSessionExit(sessions, id, session);

  return cwd;
};

const subscribe = (sessions: Sessions, id: string, listener: Listener) => {
  const session = sessions.get(id);

  if (!session) {
    listener.exit();

    return () => {};
  }

  listener.data(session.replay.text());

  if (session.foreground) listener.foreground?.(session.foreground);

  session.listeners.add(listener);

  return () => {
    if (session.listeners.delete(listener) && session.listeners.size === 0) {
      session.unwatchedSince = Date.now();
    }
  };
};

const closeSession = (sessions: Sessions, id: string) => {
  const session = sessions.get(id);

  if (!session) {
    return;
  }

  sessions.delete(id);
  session.process.kill('SIGHUP');
  session.terminal.close();
  session.harness.ended();

  for (const listener of session.listeners) {
    listener.exit();
  }
};

const readForeground = async (
  context: TerminalContext,
  id: string,
): Promise<(ForegroundProgram & { cwd?: string; busy?: boolean }) | undefined> => {
  const pid = context.sessions.get(id)?.process.pid;
  const found = pid ? await context.detect(pid) : undefined;

  if (!found || !pid) return undefined;

  const folder = await context.cwd(found.pid);
  const busy = found.pid !== pid;

  return folder ? { ...found, cwd: folder, busy } : { ...found, busy };
};

const watchSessionHarnesses = (context: TerminalContext, listener: HarnessListener) => {
  for (const [id, session] of context.sessions) {
    const status = session.harness.current();

    if (status) {
      listener(id, status);
    }
  }

  context.harnessListeners.add(listener);

  return () => {
    context.harnessListeners.delete(listener);
  };
};

export const createTerminals = ({
  shell = process.env.SHELL || '/bin/zsh',
  environment = () => process.env,
  detect = foregroundProgram,
  cwd = readProcessCwd,
  home = homeDirectory,
}: TerminalOptions = {}) => {
  const context: TerminalContext = {
    sessions: new Map(),
    shell,
    environment,
    detect,
    cwd,
    home,
    harnessListeners: new Set(),
  };

  const { sessions } = context;
  const close = (id: string) => closeSession(sessions, id);

  return {
    open: (id: string, cwd: string, size: TerminalSize) => openSession(context, id, cwd, size),
    subscribe: (id: string, listener: Listener) => subscribe(sessions, id, listener),
    close,
    foreground: (id: string) => readForeground(context, id),
    working: async (id: string) => {
      const pid = sessions.get(id)?.process.pid;

      return pid ? hasWork(pid) : false;
    },
    watchHarnesses: (listener: HarnessListener) => watchSessionHarnesses(context, listener),
    folder: (id: string) => sessions.get(id)?.cwd,
    shells: () =>
      [...sessions].map(([id, session]) => ({
        id,
        watched: session.listeners.size > 0,
        unwatchedSince: session.unwatchedSince,
        busy: session.foreground?.busy ?? false,
      })),
    replay: (id: string) => sessions.get(id)?.replay.text() ?? '',
    write: (id: string, data: string) => {
      const session = sessions.get(id);

      session?.terminal.write(data);
      session?.harness.input(data);
    },
    resize: (id: string, size: TerminalSize) =>
      sessions.get(id)?.terminal.resize(size.cols, size.rows),
    closeAll: () => {
      for (const id of sessions.keys()) {
        close(id);
      }
    },
  };
};

export type Terminals = ReturnType<typeof createTerminals>;
