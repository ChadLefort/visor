import {
  BROWSER_RELAY_ERROR_TOO_LARGE,
  BROWSER_RELAY_HOST_LIMIT,
  BrowserRelayEventSchema,
  BrowserRelayReplySchema,
  BrowserRelayTargetsSchema,
} from '@visor/shared/browser/native-browser-relay';
import type { BrowserRelayCommand } from '@visor/shared/browser/native-browser-relay';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { parseOrThrow } from '@visor/shared/wire';

import { admitsSessionHost, ownedSessionHost } from '~/lib/http/session-hosts.server';

import {
  CDP_MAX_BYTES,
  CDP_TIMEOUT_MS,
  CommandFailed,
  commandLimit,
  CommandTimedOut,
  ConnectionClosed,
  createCdpClient,
  ResponseTooLarge,
} from './cdp';
import type { Cdp, CdpEventListener, CdpMethod, CdpPageTarget, CdpTransport } from './cdp';

type SettledReply = { result: unknown; error?: string; byteLength: number };

type PendingRequest = {
  sessionId?: string;
  settle: (reply: SettledReply) => void;
  fail: (error: Error) => void;
};

type RelaySession = {
  listeners: Map<string, CdpEventListener>;
  close: (error?: Error) => void;
};

type Host = {
  id: string;
  session: string;
  send: (command: BrowserRelayCommand) => boolean;
  end: () => void;
  release?: () => void;
  pending: Map<string, PendingRequest>;
  sessions: Map<string, RelaySession>;
  closed: boolean;
};

type Opening = Pick<Host, 'id' | 'session' | 'send' | 'end'>;

const notYours = () => new RequestError('not-found', 'That browser relay is not connected.');

type RequestOptions = {
  limitMs: number;
  signal: AbortSignal;
  sessionId?: string;
  timeoutError: () => Error;
  onTimeout?: () => void;
};

const sendRequest = (
  host: Host,
  command: Extract<BrowserRelayCommand, { requestId: string }>,
  { limitMs, signal, sessionId, timeoutError, onTimeout }: RequestOptions,
) => {
  if (host.closed) return Promise.reject(new ConnectionClosed());

  if (signal.aborted) return Promise.reject(new Error('Browser operation cancelled.'));

  return new Promise<SettledReply>((resolve, reject) => {
    const { requestId } = command;

    const cleanup = () => {
      host.pending.delete(requestId);
      clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
    };

    const fail = (error: Error) => {
      cleanup();
      reject(error);
    };

    const aborted = () => fail(new Error('Browser operation cancelled.'));

    const timer = setTimeout(() => {
      fail(timeoutError());
      onTimeout?.();
    }, limitMs);

    host.pending.set(requestId, {
      sessionId,
      settle: (reply) => {
        cleanup();
        resolve(reply);
      },
      fail,
    });
    signal.addEventListener('abort', aborted, { once: true });

    if (!host.send(command)) fail(new ConnectionClosed());
  });
};

type SessionContext = {
  host: Host;
  sessionId: string;
  signal: AbortSignal;
  maxBytes: number;
  isClosed: () => boolean;
  close: (error?: Error) => void;
  addBytes: (count: number) => number;
};

const sendSessionCommand = async (
  session: SessionContext,
  method: CdpMethod,
  params: Record<string, unknown>,
  cdpSessionId?: string,
) => {
  if (session.isClosed() || session.host.closed || session.signal.aborted) {
    throw new ConnectionClosed();
  }

  const reply = await sendRequest(
    session.host,
    {
      kind: 'send',
      requestId: crypto.randomUUID(),
      sessionId: session.sessionId,
      method,
      params,
      ...(cdpSessionId ? { cdpSessionId } : {}),
    },
    {
      limitMs: commandLimit(method),
      signal: session.signal,
      sessionId: session.sessionId,
      timeoutError: () => new CommandTimedOut(method),
      onTimeout: () => session.close(new CommandTimedOut(method)),
    },
  );

  if (
    reply.error === BROWSER_RELAY_ERROR_TOO_LARGE ||
    session.addBytes(reply.byteLength) > session.maxBytes
  ) {
    const error = new ResponseTooLarge();

    session.close(error);
    throw error;
  }

  if (reply.error) throw new CommandFailed('Chrome command failed.');

  return reply.result;
};

const createRelaySession = (host: Host, signal: AbortSignal, maxBytes: number) => {
  const sessionId = crypto.randomUUID();
  const listeners = new Map<string, CdpEventListener>();
  let onClose = () => {};
  let bytes = 0;
  let closed = false;

  const close = (error: Error = new ConnectionClosed()) => {
    if (closed) return;

    closed = true;
    signal.removeEventListener('abort', onAbort);
    host.sessions.delete(sessionId);

    for (const item of host.pending.values()) {
      if (item.sessionId === sessionId) item.fail(error);
    }

    if (!host.closed) host.send({ kind: 'close', sessionId });

    onClose();
  };

  const onAbort = () => close(new Error('Browser operation cancelled.'));

  signal.addEventListener('abort', onAbort, { once: true });
  host.sessions.set(sessionId, { listeners, close });

  const context: SessionContext = {
    host,
    sessionId,
    signal,
    maxBytes,
    isClosed: () => closed,
    close,
    addBytes: (count) => {
      bytes += count;

      return bytes;
    },
  };

  return {
    sessionId,
    listeners,
    context,
    close,
    setOnClose: (listener: () => void) => {
      onClose = listener;
    },
  };
};

const openSession = async (
  host: Host,
  targetId: string,
  signal: AbortSignal,
  { maxBytes = CDP_MAX_BYTES } = {},
): Promise<Cdp> => {
  signal.throwIfAborted();

  const session = createRelaySession(host, signal, maxBytes);

  try {
    const opened = await sendRequest(
      host,
      { kind: 'open', requestId: crypto.randomUUID(), sessionId: session.sessionId, targetId },
      {
        limitMs: CDP_TIMEOUT_MS,
        signal,
        sessionId: session.sessionId,
        timeoutError: () => new Error('Chrome connection failed or timed out.'),
      },
    );

    if (opened.error) throw new Error('Chrome connection failed or timed out.');
  } catch (error) {
    session.close();
    throw error;
  }

  return createCdpClient(
    () => session.close(),
    session.listeners,
    session.setOnClose,
    (method, params, cdpSessionId) =>
      sendSessionCommand(session.context, method, params, cdpSessionId),
  );
};

const createHostTransport = (host: Host): CdpTransport => ({
  listTargets: async (signal: AbortSignal): Promise<CdpPageTarget[]> => {
    signal.throwIfAborted();

    const reply = await sendRequest(
      host,
      { kind: 'list', requestId: crypto.randomUUID() },
      {
        limitMs: CDP_TIMEOUT_MS,
        signal,
        timeoutError: () => new Error('Chrome page discovery failed.'),
      },
    );

    if (reply.error) throw new Error('Chrome page discovery failed.');

    const { targets } = parseOrThrow(
      BrowserRelayTargetsSchema,
      reply.result,
      () => new Error('Invalid Chrome page list.'),
    );

    return targets.map((target) => ({
      ...target,
      connect: (connectSignal, options) => openSession(host, target.id, connectSignal, options),
    }));
  },
});

const teardownHost = (host: Host) => {
  if (host.closed) return;

  host.closed = true;
  host.release?.();
  host.release = undefined;

  for (const session of host.sessions.values()) session.close();

  for (const item of host.pending.values()) item.fail(new ConnectionClosed());

  host.pending.clear();
};

const openRelayHost = (
  hosts: Map<string, Host>,
  opening: Opening,
  connectTransport: (transport: CdpTransport) => () => void,
) => {
  const before = hosts.get(opening.id);
  const host: Host = { ...opening, pending: new Map(), sessions: new Map(), closed: false };

  hosts.set(host.id, host);

  if (before) {
    teardownHost(before);
    before.end();
  }

  host.release = connectTransport(createHostTransport(host));

  return () => {
    if (hosts.get(host.id) === host) hosts.delete(host.id);

    teardownHost(host);
  };
};

const deliverRelayReply = (
  hosts: ReadonlyMap<string, Host>,
  session: string,
  input: unknown,
  byteLength: number,
) => {
  const parsed = parseRequest(BrowserRelayReplySchema, input, 'Provide a valid relay reply.');
  const host = ownedSessionHost(hosts, parsed.host, session, notYours);
  const pending = host.pending.get(parsed.requestId);

  if (!pending) throw notYours();

  pending.settle({ result: parsed.result, error: parsed.error, byteLength });
};

const deliverRelayEvent = (hosts: ReadonlyMap<string, Host>, session: string, input: unknown) => {
  const parsed = parseRequest(BrowserRelayEventSchema, input, 'Provide a valid relay event.');
  const host = ownedSessionHost(hosts, parsed.host, session, notYours);
  const active = host.sessions.get(parsed.sessionId);

  if (!active) return;

  if (parsed.detached) {
    active.close();

    return;
  }

  if (parsed.method) active.listeners.get(parsed.method)?.(parsed.params ?? {});
};

const closeRelayHosts = (hosts: Map<string, Host>) => {
  for (const host of hosts.values()) {
    hosts.delete(host.id);
    teardownHost(host);
    host.end();
  }
};

export const createBrowserRelay = (connectTransport: (transport: CdpTransport) => () => void) => {
  const hosts = new Map<string, Host>();

  return {
    connected: () => hosts.size > 0,
    admits: (id: string, session: string) =>
      admitsSessionHost(hosts, id, session, BROWSER_RELAY_HOST_LIMIT),
    open: (opening: Opening) => openRelayHost(hosts, opening, connectTransport),
    reply: (session: string, input: unknown, byteLength: number) =>
      deliverRelayReply(hosts, session, input, byteLength),
    event: (session: string, input: unknown) => deliverRelayEvent(hosts, session, input),
    close: () => closeRelayHosts(hosts),
  };
};

export type BrowserRelay = ReturnType<typeof createBrowserRelay>;
