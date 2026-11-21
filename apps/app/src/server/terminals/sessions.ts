import type { TerminalSize } from '@visor/shared/terminals';
import type { Subprocess } from 'bun';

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
    write: (id: string, data: string) => sessions.get(id)?.terminal.write(data),
    resize: (id: string, size: TerminalSize) =>
      sessions.get(id)?.terminal.resize(size.cols, size.rows),
    closeAll: () => {
      for (const id of [...sessions.keys()]) close(id);
    },
  };
};

export type Terminals = ReturnType<typeof createTerminals>;
