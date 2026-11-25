import type {
  AntigravityAcpConnection,
  AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';

/** Antigravity's server for one chat, kept running between its turns so a message doesn't wait for it to start. */
export type LiveSession = {
  connection: AntigravityAcpConnection;
  sessionId: string;
  cwd: string;
  /** The model the session is set to, which costs a round trip to set again. */
  model?: string;
  /** Which closing it was opened before: a session a sign-out or a removal passed while it ran isn't kept. */
  generation: string;
  /** What Antigravity was sent up to the end of the last turn. */
  fingerprint: string;
  /** Where the connection sends the running turn's updates and questions. */
  handlers: { current: ConnectionHandlers };
};

export type ConnectionHandlers = Required<NonNullable<AntigravityConnectionOptions['handlers']>>;

const IDLE_MS = 5 * 60_000;

export const createLiveSessions = (idleMs = IDLE_MS) => {
  const sessions = new Map<string, { live: LiveSession; timer: ReturnType<typeof setTimeout> }>();
  const closings = { all: 0, chats: new Map<string, number>() };

  const generation = (chat: string) => `${closings.all}:${closings.chats.get(chat) ?? 0}`;

  const close = async (chat: string) => {
    closings.chats.set(chat, (closings.chats.get(chat) ?? 0) + 1);

    const kept = sessions.get(chat);

    if (!kept) return;

    sessions.delete(chat);
    clearTimeout(kept.timer);
    await kept.live.connection.close();
  };

  return {
    generation,
    /** Hands over a chat's server for its turn; nothing else can use it until it's kept again. */
    take: (chat: string) => {
      const kept = sessions.get(chat);

      if (!kept) return undefined;

      sessions.delete(chat);
      clearTimeout(kept.timer);

      return kept.live;
    },
    keep: async (chat: string, live: LiveSession) => {
      if (live.generation !== generation(chat)) {
        await live.connection.close();

        return;
      }

      const old = sessions.get(chat);

      if (old) {
        sessions.delete(chat);
        clearTimeout(old.timer);
        await old.live.connection.close();
      }

      const timer = setTimeout(() => void close(chat), idleMs);

      timer.unref();
      sessions.set(chat, { live, timer });
    },
    close,
    closeAll: async () => {
      closings.all += 1;
      await Promise.all([...sessions.keys()].map(close));
    },
  };
};

export type LiveSessions = ReturnType<typeof createLiveSessions>;
