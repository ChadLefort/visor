import { randomUUID } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { LspProvider } from '@visor/shared/code/lsp-providers';

import { killWithGrace } from '~/lib/processes/process-termination.server';
import { safeEnvironment } from '~/server/processes/environment';

import { createCrashGuard } from './crash-guard';
import { createFrameReader, frame } from './frames';
import { createMessageAdapter } from './messages';

const logger = getLogger(['visor', 'lsp', 'sessions']);

export type LanguageServer = {
  command: readonly string[];

  name?: string;
  provider?: LspProvider;

  env?: Readonly<Record<string, string>>;
  light?: boolean;
};

/** `exited` is a server that stopped on its own, rather than one that was closed. */
type Listener = { message: (text: string) => void; ended: (exited?: boolean) => void };

type Session = {
  folder: string;
  server: LanguageServer;
  process: Bun.Subprocess<'pipe', 'pipe', 'ignore'>;
  listener: Listener;
  startedAt: number;
  reading: AbortController;
  check: ReturnType<typeof createMessageAdapter>;
  idle?: ReturnType<typeof setTimeout>;
};

// A server holds the project's types in memory, around 800 MB on a repo of about 1,300 files, and
// rust-analyzer's 300 MB on a one-file crate grows into gigabytes, so only one of these runs across
// every language: whoever needs it last has it, and the oldest goes when another starts. JSON, CSS
// and HTML only hold the files that are open, 70 to 160 MB each, so they run beside it and each other
// rather than restarting TypeScript on every switch to a stylesheet.
const MAX_SESSIONS = 1;
const MAX_LIGHT_SESSIONS = 3;

// oxlint-disable-next-line visor/comments
// Copilot holds only the open files and asks GitHub for the rest, so it gets its own lane.
const MAX_COPILOT_SESSIONS = 2;

type Lane = 'heavy' | 'light' | 'copilot';

const laneOf = ({ provider, light }: LanguageServer): Lane =>
  provider === 'copilot' ? 'copilot' : light ? 'light' : 'heavy';

// One that ignores being asked to stop would keep all of that memory.
const KILL_AFTER_MS = 3000;

const OPEN_IDLE_MS = 10 * 60_000;

const start = (directory: string, server: LanguageServer, listener: Listener): Session => ({
  folder: directory,
  server,
  listener,
  startedAt: Date.now(),
  reading: new AbortController(),
  check: createMessageAdapter(server.provider ?? 'standard', directory),
  process: Bun.spawn([...server.command], {
    cwd: directory,
    env: { ...safeEnvironment(), ...server.env },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
  }),
});

const stop = ({ process }: Session, killAfterMs: number) => {
  const timer = killWithGrace((signal) => {
    if (signal === 'SIGTERM' || process.exitCode === null) {
      process.kill(signal);
    }
  }, killAfterMs);

  timer.unref();
};

const crashKey = (directory: string, { command }: LanguageServer) =>
  [directory, ...command].join('\0');

const evictedFor = (
  sessions: ReadonlyMap<string, Session>,
  starting: LanguageServer,
  limits: Record<Lane, number>,
) => {
  const lane = laneOf(starting);

  const same = [...sessions]
    .filter(([, { server }]) => laneOf(server) === lane)
    .sort(([, a], [, b]) => a.startedAt - b.startedAt);

  return same.slice(0, Math.max(0, same.length - limits[lane] + 1)).map(([id]) => id);
};

const pipeSession = (session: Session, maxFrameBytes?: number) =>
  Promise.race([
    session.process.stdout
      .pipeTo(
        new WritableStream({
          write: createFrameReader((text) => session.listener.message(text), maxFrameBytes),
        }),
        { signal: session.reading.signal },
      )
      .catch((error: unknown) => {
        if (session.reading.signal.aborted) {
          return;
        }

        logger.warn('Language server output stream failed for {server}: {error}', {
          server: session.server.name ?? session.server.command[0] ?? 'lsp',
          error: error instanceof Error ? error.message : String(error),
        });
      }),
    session.process.exited,
  ]);

export const createLspSessions = ({
  limit = MAX_SESSIONS,
  idleMs = OPEN_IDLE_MS,
  killAfterMs = KILL_AFTER_MS,
  maxFrameBytes,
}: { limit?: number; idleMs?: number; killAfterMs?: number; maxFrameBytes?: number } = {}) => {
  const sessions = new Map<string, Session>();
  const crashes = createCrashGuard();

  const limits: Record<Lane, number> = {
    heavy: limit,
    light: MAX_LIGHT_SESSIONS,
    copilot: MAX_COPILOT_SESSIONS,
  };

  const end = (id: string, exited = false) => {
    const session = sessions.get(id);

    if (!session) {
      return;
    }

    clearTimeout(session.idle);
    sessions.delete(id);
    session.reading.abort();
    stop(session, killAfterMs);
    session.listener.ended(exited);
  };

  const touch = (id: string, session: Session) => {
    clearTimeout(session.idle);
    session.idle = setTimeout(() => end(id, false), idleMs);
    session.idle.unref();
  };

  const watch = async (id: string, session: Session) => {
    await pipeSession(session, maxFrameBytes);

    if (!sessions.has(id)) {
      return;
    }

    crashes.exited(crashKey(session.folder, session.server), session.startedAt);
    end(id, true);
  };

  return {
    open: (directory: string, server: LanguageServer, listener: Listener) => {
      for (const id of evictedFor(sessions, server, limits)) {
        end(id);
      }

      const id = randomUUID();
      const session = start(directory, server, listener);

      sessions.set(id, session);
      touch(id, session);
      void watch(id, session);

      return id;
    },
    keepsStopping: (directory: string, server: LanguageServer) =>
      crashes.keepsStopping(crashKey(directory, server)),
    write: async (id: string, text: string) => {
      const session = sessions.get(id);

      if (!session) {
        return false;
      }

      touch(id, session);

      try {
        await session.process.stdin.write(frame(text));
        await session.process.stdin.flush();
      } catch {
        end(id, true);

        return false;
      }

      return sessions.has(id);
    },
    folder: (id: string) => sessions.get(id)?.folder,
    check: (id: string, text: string, listed: (path: string) => Promise<boolean>) =>
      sessions.get(id)?.check(text, listed),
    close: (id: string) => end(id),
    closeAll: () => {
      for (const id of sessions.keys()) {
        end(id);
      }
    },
  };
};

export type LspSessions = ReturnType<typeof createLspSessions>;
