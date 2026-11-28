import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import { getLogger } from '@logtape/logtape';
import type {
  AntigravityAcpConnection,
  AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';

const logger = getLogger(['visor', 'antigravity']);

export type LiveSession = {
  connection: AntigravityAcpConnection;
  sessionId: string;
  cwd: string;
  model?: string;
  generation: string;
  fingerprint: string;
  handlers: { current: ConnectionHandlers };
  /** The MCP server it was handed when it started, if its agent takes one. */
  mcp?: McpServer;
};

export type ConnectionHandlers = Required<NonNullable<AntigravityConnectionOptions['handlers']>>;

const IDLE_MS = 5 * 60_000;

type Options = {
  idleMs?: number;
  /** Told each time one of a chat's servers has closed, whoever closed it, with that server. */
  onClosed?: (chat: string, closed: LiveSession) => void;
};

/** Every chat's Antigravity server: the one a turn is using, or the one kept warm for the next. */
export const createLiveSessions = ({ idleMs = IDLE_MS, onClosed }: Options = {}) => {
  const idle = new Map<string, { live: LiveSession; timer: ReturnType<typeof setTimeout> }>();
  const active = new Map<string, LiveSession>();
  const closings = { all: 0, chats: new Map<string, number>() };

  const generation = (chat: string) => `${closings.all}:${closings.chats.get(chat) ?? 0}`;

  const shut = async (chat: string, live: LiveSession) => {
    try {
      await live.connection.close();
    } finally {
      onClosed?.(chat, live);
    }
  };

  const shutIdle = async (chat: string) => {
    const kept = idle.get(chat);

    if (!kept) return;

    idle.delete(chat);
    clearTimeout(kept.timer);
    await shut(chat, kept.live);
  };

  const drop = async (chat: string, live: LiveSession) => {
    if (active.get(chat) === live) active.delete(chat);

    await shut(chat, live);
  };

  const close = async (chat: string) => {
    closings.chats.set(chat, (closings.chats.get(chat) ?? 0) + 1);

    const running = active.get(chat);

    await Promise.all([shutIdle(chat), ...(running ? [drop(chat, running)] : [])]);
  };

  return {
    generation,
    /** The chat's warm server, now this turn's. */
    take: (chat: string) => {
      const kept = idle.get(chat);

      if (!kept) return undefined;

      idle.delete(chat);
      clearTimeout(kept.timer);
      active.set(chat, kept.live);

      return kept.live;
    },
    /** A server a turn just opened. */
    begin: (chat: string, live: LiveSession) => {
      active.set(chat, live);
    },
    /** Closes a server its turn can't go on with. */
    drop,
    keep: async (chat: string, live: LiveSession) => {
      if (live.generation !== generation(chat)) {
        await drop(chat, live);

        return;
      }

      await shutIdle(chat);

      if (active.get(chat) === live) active.delete(chat);

      const timer = setTimeout(() => {
        void shutIdle(chat).catch((error: unknown) => {
          logger.warning('Idle Antigravity session could not close: {error}', { error });
        });
      }, idleMs);

      timer.unref();
      idle.set(chat, { live, timer });
    },
    /** Closes the chat's server, a running turn's too, which ends that turn. */
    close,
    closeAll: async () => {
      closings.all += 1;
      await Promise.all([...new Set([...idle.keys(), ...active.keys()])].map(close));
    },
  };
};

export type LiveSessions = ReturnType<typeof createLiveSessions>;
