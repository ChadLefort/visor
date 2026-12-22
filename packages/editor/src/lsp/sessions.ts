import type { LSPClientConfig, Transport } from '@codemirror/lsp-client';
import { LSP_REQUEST_TIMEOUT_MS, LspSessionSchema } from '@visor/shared/code/lsp-providers';
import { editorApiPath } from '@visor/shared/code/paths';
import { OkSchema } from '@visor/shared/responses';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { ApiError, request } from '@visor/ui/api';
import { openEventSource } from '@visor/ui/streams/event-source';

import { RpcMessageSchema, SessionClient } from './session-client';
import { noteServerReason, reasonIn } from './status';
import { fileUri } from './uri';

type DirectoryServer = {
  client: SessionClient;
  ready: Promise<SessionClient | undefined>;
  end: () => void;

  holders: Set<() => void>;
  idle?: ReturnType<typeof setTimeout>;
};

const servers = new Map<string, DirectoryServer>();

type ClientSetup = Pick<LSPClientConfig, 'workspace' | 'extensions' | 'notificationHandlers'>;

// A request the backend refuses gets its answer now rather than waiting out the timeout.
const refusalReply = (message: string, reason: string) => {
  const sent = RpcMessageSchema.safeParse(JSON.parse(message)).data;

  return sent?.id !== undefined && sent.method
    ? JSON.stringify({ jsonrpc: '2.0', id: sent.id, error: { code: -32_602, message: reason } })
    : undefined;
};

const parseSession = (data: unknown) =>
  typeof data === 'string' ? LspSessionSchema.safeParse(JSON.parse(data)).data : undefined;

const parseStringData = (data: unknown): string | undefined => {
  if (typeof data !== 'string') return undefined;

  const parsed: unknown = JSON.parse(data);

  return typeof parsed === 'string' ? parsed : undefined;
};

const sendToSession = async (
  { directory, session }: { directory: string; session: string },
  message: string,
  signal: AbortSignal,
  refused: (reply: string) => void,
) => {
  try {
    const path = editorApiPath('lspSession').replace(':id', session);

    await request(`${path}?${new URLSearchParams({ folder: directory })}`, OkSchema, {
      method: 'POST',
      body: JSON.stringify({ message }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(LSP_REQUEST_TIMEOUT_MS)]),
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 400) return false;

    const reply = refusalReply(message, error.message);

    if (reply) refused(reply);
  }

  return true;
};

const startServer = (
  directory: string,
  language: string,
  key: string,
  setup?: ClientSetup,
): DirectoryServer => {
  const client = new SessionClient({ rootUri: fileUri(directory), ...setup });

  const source = openEventSource(
    `${editorApiPath('lspEvents')}?${new URLSearchParams({ folder: directory, language })}`,
  );

  const stopping = new AbortController();
  const ready = Promise.withResolvers<SessionClient | undefined>();
  let queue = Promise.resolve();
  let stopped = false;
  let session = '';
  const deadline = setTimeout(() => server.end(), LSP_REQUEST_TIMEOUT_MS);

  const server: DirectoryServer = {
    client,
    ready: ready.promise,
    holders: new Set(),
    end: () => {
      if (stopped) return;

      stopped = true;
      source.close();
      stopping.abort();
      clearTimeout(deadline);
      clearTimeout(server.idle);
      servers.delete(key);
      client.disconnect();
      ready.resolve(undefined);

      for (const stopped of server.holders) stopped();
    },
  };

  const transport: Transport = {
    // LSP requires edits to arrive before requests that use the changed document.
    send: (message) => {
      queue = queue.then(async () => {
        if (stopped) return;

        const open = await sendToSession(
          { directory, session },
          message,
          stopping.signal,
          (reply) => receive?.(reply),
        );

        if (!open) server.end();
      });
    },
    subscribe: (handler) => {
      receive = handler;
    },
    unsubscribe: () => {
      receive = undefined;
    },
  };

  let receive: ((message: string) => void) | undefined;

  source.addEventListener(SSE_EVENTS.session, ({ data }: MessageEvent<unknown>) => {
    clearTimeout(deadline);

    const opened = parseSession(data);

    if (!opened) {
      server.end();

      return;
    }

    session = opened.id;
    client.provider = opened.provider;
    noteServerReason(language);
    queueMicrotask(() => ready.resolve(stopped ? undefined : client.connect(transport)));
  });
  source.addEventListener(SSE_EVENTS.message, ({ data }: MessageEvent<unknown>) => {
    const message = parseStringData(data);

    if (message !== undefined) receive?.(message);
  });
  source.addEventListener(SSE_EVENTS.unavailable, ({ data }: MessageEvent<unknown>) => {
    noteServerReason(language, typeof data === 'string' ? reasonIn(data) : undefined);
    server.end();
  });
  source.addEventListener(SSE_EVENTS.error, server.end);
  void client.initializing.catch(server.end);

  return server;
};

const IDLE_MS = 60_000;

let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

const stopWhileHidden = () => {
  clearTimeout(hiddenTimer);

  if (document.hidden) {
    hiddenTimer = setTimeout(() => {
      for (const server of servers.values()) server.end();
    }, IDLE_MS);
  }
};

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', stopWhileHidden);

// oxlint-disable-next-line visor/comments
/**
 * The language server for a file in this directory, started if it isn't running. It can hold a lot of
 * memory on a big project, so it stops a minute after `release`, long enough to outlast tab switches.
 */
export const holdLspClient = (
  directory: string,
  onStopped: () => void,
  language: string,
  setup?: ClientSetup,
) => {
  const key = `${directory}\0${language}`;
  const server = servers.get(key) ?? startServer(directory, language, key, setup);

  servers.set(key, server);
  clearTimeout(server.idle);
  server.holders.add(onStopped);

  return {
    client: server.client,
    ready: server.ready,
    release: () => {
      server.holders.delete(onStopped);

      if (!server.holders.size && servers.get(key) === server) {
        server.idle = setTimeout(server.end, IDLE_MS);
      }
    },
  };
};

export const stopLspServer = (directory: string, language: string) =>
  servers.get(`${directory}\0${language}`)?.end();

export const refreshDirectoryDiagnostics = (directory: string) => {
  for (const [key, server] of servers) {
    if (key.startsWith(`${directory}\0`)) server.client.refreshDiagnostics();
  }
};
