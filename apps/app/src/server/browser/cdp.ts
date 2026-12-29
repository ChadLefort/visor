import { BoundedBodyError, readBoundedJson } from '@visor/shared/bounded-body';
import type { BROWSER_PAGE_EVENTS } from '@visor/shared/browser/native-browser-relay';
import { isLoopbackHost } from '@visor/shared/network';
import { PositiveIdSchema } from '@visor/shared/shown-text';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

export const CDP_MAX_BYTES = 1_000_000;
export const CDP_TIMEOUT_MS = 2000;

/**
 * `Page.navigate` answers once the page's server starts responding, which a dev server compiling on
 * its first request or a busy machine can take many seconds to do; every other command answers from
 * Chrome alone. `Target.createTarget` with an address answers before the page loads.
 */
const NAVIGATE_MS = 20_000;

// oxlint-disable-next-line visor/comments -- how Chrome answers its debugging commands
/**
 * A screenshot waits for Chrome to draw the page, and a snapshot for it to walk the whole tree. The
 * page's own thread answers the others, so a script that keeps it busy holds them up, and a click or
 * a key answers only once the page's own handler for it has finished.
 */
const PAGE_THREAD_MS = 10_000;

const ON_PAGE_THREAD = new Set<CdpMethod>([
  'Page.captureScreenshot',
  'Accessibility.getFullAXTree',
  'Page.getFrameTree',
  'Page.createIsolatedWorld',
  'Runtime.evaluate',
  'Runtime.callFunctionOn',
  'Input.dispatchMouseEvent',
  'Input.dispatchKeyEvent',
  'Input.insertText',
]);

export const commandLimit = (method: CdpMethod) => {
  if (method === 'Page.navigate') return NAVIGATE_MS;

  return ON_PAGE_THREAD.has(method) ? PAGE_THREAD_MS : CDP_TIMEOUT_MS;
};

const invalidResponse = () => new Error('Invalid Chrome response.');

export const parseReply = <S extends z.core.$ZodType>(schema: S, value: unknown) =>
  parseOrThrow(schema, value, invalidResponse);

const localUrl = (value: string, protocols = ['http:', 'https:']) => {
  const url = new URL(value);

  if (
    !protocols.includes(url.protocol) ||
    !isLoopbackHost(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error('Only explicit loopback browser URLs are allowed.');
  }

  return url;
};

export const endpointUrl = (value: string) => {
  const url = localUrl(value);

  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Chrome endpoint must be a loopback HTTP(S) origin.');
  }

  return url;
};

const debuggerUrl = (value: string, endpoint: URL, target: string) => {
  const url = localUrl(value, ['ws:', 'wss:']);

  if (
    url.hostname !== endpoint.hostname ||
    url.port !== endpoint.port ||
    url.protocol !== (endpoint.protocol === 'https:' ? 'wss:' : 'ws:') ||
    url.pathname !== `/devtools/page/${encodeURIComponent(target)}` ||
    url.search ||
    url.hash
  ) {
    throw new Error('Chrome debugger URL does not match the configured endpoint and page.');
  }

  return url;
};

export const browserDebuggerUrl = (value: string, endpoint: URL) => {
  const url = localUrl(value, ['ws:', 'wss:']);
  const match = /^\/devtools\/browser\/([a-zA-Z0-9_-]{1,200})$/.exec(url.pathname);

  if (
    !match ||
    url.hostname !== endpoint.hostname ||
    url.port !== endpoint.port ||
    url.protocol !== (endpoint.protocol === 'https:' ? 'wss:' : 'ws:') ||
    url.search ||
    url.hash
  ) {
    throw new Error('Chrome browser debugger URL does not match the configured endpoint.');
  }

  return { url, browserId: match[1] };
};

export class BrowserUnreachable extends Error {
  constructor(endpoint: URL, options: ErrorOptions) {
    super(
      `The browser at ${endpoint.origin} isn't answering, so it's closed or listens elsewhere. Ask the owner to open the Visor desktop app, or to start Chrome with remote debugging at the Chrome debugging address in Settings, Browser, then try again.`,
      options,
    );
  }
}

const isRedirect = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'UnexpectedRedirect';

export const metadata = async (
  endpoint: URL,
  signal: AbortSignal,
  { path = '/json/list' }: { path?: '/json/list' | '/json/version' } = {},
): Promise<unknown> => {
  const response = await fetch(new URL(path, endpoint), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(CDP_TIMEOUT_MS)]),
    redirect: 'error',
  }).catch((error: unknown) => {
    if (signal.aborted || isRedirect(error)) throw error;

    throw new BrowserUnreachable(endpoint, { cause: error });
  });

  if (!response.ok || !response.body) throw new Error('Chrome page discovery failed.');

  return readBoundedJson(response.body, { limit: CDP_MAX_BYTES }).catch((error: unknown) => {
    if (!(error instanceof BoundedBodyError)) throw error;

    throw new Error(
      error.reason === 'too-large'
        ? 'Chrome metadata is too large.'
        : 'Invalid Chrome metadata JSON.',
    );
  });
};

export type CdpMethod =
  | 'Page.getFrameTree'
  | 'Page.navigate'
  | 'Page.resetNavigationHistory'
  | 'Page.createIsolatedWorld'
  | 'Accessibility.getFullAXTree'
  | 'DOM.describeNode'
  | 'DOM.resolveNode'
  | 'Runtime.callFunctionOn'
  | 'Runtime.evaluate'
  | 'DOM.enable'
  | 'Overlay.enable'
  | 'Overlay.setInspectMode'
  | 'Page.captureScreenshot'
  | 'Network.enable'
  | 'Page.enable'
  | 'Page.setLifecycleEventsEnabled'
  | 'Page.handleJavaScriptDialog'
  | 'Page.setInterceptFileChooserDialog'
  | 'Input.dispatchMouseEvent'
  | 'Input.dispatchKeyEvent'
  | 'Input.insertText'
  | 'Emulation.setFocusEmulationEnabled'
  | 'Target.createBrowserContext'
  | 'Target.getBrowserContexts'
  | 'Target.createTarget'
  | 'Target.getTargets'
  | 'Target.setAutoAttach'
  | 'Target.disposeBrowserContext'
  | 'Target.closeTarget';

export class CommandFailed extends Error {}

const NetErrorSchema = z.string().check(z.regex(/^net::[A-Z_]{1,80}$/));

export class NavigationFailed extends Error {
  readonly reason?: string;

  constructor(errorText: unknown) {
    const reason = NetErrorSchema.safeParse(errorText).data;

    super(reason ? `The page couldn't load: ${reason}.` : "The page couldn't load.");
    this.reason = reason;
  }
}

export class CommandTimedOut extends Error {
  constructor(readonly method: CdpMethod) {
    super(`Chrome didn't answer ${method} in time.`);
  }
}

export class ResponseTooLarge extends Error {
  constructor() {
    super("Chrome's answer was too large.");
  }
}

export class ConnectionClosed extends Error {
  constructor() {
    super('Chrome connection closed.');
  }
}

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type CdpEvent = (typeof BROWSER_PAGE_EVENTS)[number];

export type CdpEventListener = (params: Record<string, unknown>) => void;

const MessageSchema = z.union([
  z.object({ id: z.number(), result: z.optional(z.unknown()), error: z.optional(z.unknown()) }),
  z.object({ method: z.string(), params: z.optional(JsonObjectSchema) }),
]);

const settleReply = (
  pending: Map<number, Pending>,
  listeners: Map<string, CdpEventListener>,
  data: unknown,
) => {
  if (typeof data !== 'string') throw new Error('Invalid Chrome message.');

  const message = parseOrThrow(
    MessageSchema,
    JSON.parse(data),
    () => new Error('Invalid Chrome message.'),
  );

  if (!('id' in message)) {
    listeners.get(message.method)?.(message.params ?? {});

    return;
  }

  const item = pending.get(message.id);

  if (!item) throw new Error('Unexpected Chrome response.');

  pending.delete(message.id);
  clearTimeout(item.timer);

  if (message.error) item.reject(new CommandFailed('Chrome command failed.'));
  else item.resolve(message.result);
};

const sendCommand = (
  socket: WebSocket,
  pending: Map<number, Pending>,
  id: number,
  command: { method: CdpMethod; params: Record<string, unknown>; sessionId?: string },
  fail: () => void,
) =>
  new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new CommandTimedOut(command.method));
      fail();
    }, commandLimit(command.method));

    pending.set(id, { resolve, reject, timer });

    try {
      socket.send(JSON.stringify({ id, ...command }));
    } catch {
      fail();
    }
  });

const rejectPending = (pending: Map<number, Pending>, error: Error) => {
  for (const item of pending.values()) {
    clearTimeout(item.timer);
    item.reject(error);
  }

  pending.clear();
};

const untilOpen = (
  socket: WebSocket,
  timer: ReturnType<typeof setTimeout>,
  onReject: (reject: (error: Error) => void) => void,
) =>
  new Promise<void>((resolve, reject) => {
    onReject(reject);
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

export const createCdpClient = (
  close: () => void,
  listeners: Map<string, CdpEventListener>,
  setOnClose: (listener: () => void) => void,
  send: (
    method: CdpMethod,
    params: Record<string, unknown>,
    sessionId?: string,
  ) => Promise<unknown>,
) => ({
  close,
  on: (event: CdpEvent, listener: CdpEventListener) => {
    listeners.set(event, listener);
  },
  onClose: setOnClose,
  /** A `sessionId` sends to a target attached with `flatten`, like a frame from another site. */
  send: (method: CdpMethod, params: Record<string, unknown> = {}, sessionId?: string) =>
    send(method, params, sessionId),
});

const attachSocketHandlers = (
  socket: WebSocket,
  pending: Map<number, Pending>,
  listeners: Map<string, CdpEventListener>,
  maxBytes: number,
  fail: (error?: Error) => void,
) => {
  let bytes = 0;

  socket.addEventListener('close', () => fail());
  socket.addEventListener('error', () => fail());
  socket.addEventListener('message', (event) => {
    bytes += typeof event.data === 'string' ? Buffer.byteLength(event.data) : 0;

    if (bytes > maxBytes) {
      fail(new ResponseTooLarge());

      return;
    }

    try {
      settleReply(pending, listeners, event.data);
    } catch {
      fail();
    }
  });
};

export const connect = async (url: URL, signal: AbortSignal, { maxBytes = CDP_MAX_BYTES } = {}) => {
  signal.throwIfAborted();

  const socket = new WebSocket(url);
  const pending = new Map<number, Pending>();
  const listeners = new Map<string, CdpEventListener>();
  let onClose = () => {};
  let nextId = 0;
  let closed = false;
  let rejectOpen: (error: Error) => void = () => {};

  const close = (error: Error = new ConnectionClosed()) => {
    if (closed) return;

    closed = true;
    clearTimeout(openTimer);
    signal.removeEventListener('abort', abort);
    rejectPending(pending, error);
    socket.close();
    onClose();
  };

  const fail = (error?: Error) => {
    rejectOpen(new Error('Chrome connection failed or timed out.'));
    close(error);
  };

  const abort = () => {
    const cancelled = new Error('Browser operation cancelled.');

    rejectOpen(cancelled);
    close(cancelled);
  };

  const openTimer = setTimeout(() => fail(), CDP_TIMEOUT_MS);

  signal.addEventListener('abort', abort, { once: true });
  attachSocketHandlers(socket, pending, listeners, maxBytes, fail);
  await untilOpen(socket, openTimer, (reject) => {
    rejectOpen = reject;
  });

  return createCdpClient(
    () => close(),
    listeners,
    (listener) => {
      onClose = listener;
    },
    (method, params, sessionId) =>
      closed || signal.aborted
        ? Promise.reject(new ConnectionClosed())
        : sendCommand(
            socket,
            pending,
            ++nextId,
            { method, params, ...(sessionId ? { sessionId } : {}) },
            fail,
          ),
  );
};

export type Cdp = Awaited<ReturnType<typeof connect>>;

export type CdpConnect = (signal: AbortSignal, options?: { maxBytes?: number }) => Promise<Cdp>;

export type CdpPageTarget = {
  id: string;
  title: string;
  url: string;
  faviconUrl?: string;
  connect: CdpConnect;
};

export type CdpTransport = {
  listTargets: (signal: AbortSignal) => Promise<CdpPageTarget[]>;
};

const NavigatedSchema = z.object({ errorText: z.optional(z.unknown()) });

export const navigateTo = async (cdp: Cdp, url: string) => {
  const { errorText } = parseReply(NavigatedSchema, await cdp.send('Page.navigate', { url }));

  if (errorText) throw new NavigationFailed(errorText);
};

const TargetListSchema = z.array(JsonObjectSchema);

const HttpTargetSchema = z.object({
  type: z.literal('page'),
  id: z.string(),
  title: z.catch(z.string(), ''),
  url: z.string(),
  webSocketDebuggerUrl: z.string(),
  faviconUrl: z.catch(z.optional(z.string()), undefined),
});

const httpTarget = (endpoint: URL, value: unknown): CdpPageTarget | undefined => {
  const parsed = HttpTargetSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const { type: _page, webSocketDebuggerUrl, ...page } = parsed.data;

  try {
    const url = debuggerUrl(webSocketDebuggerUrl, endpoint, page.id);

    return { ...page, connect: (signal, options) => connect(url, signal, options) };
  } catch {
    return undefined;
  }
};

export const httpCdpTransport = (endpoint: URL): CdpTransport => ({
  listTargets: async (signal) =>
    parseOrThrow(
      TargetListSchema,
      await metadata(endpoint, signal),
      () => new Error('Invalid Chrome page list.'),
    ).flatMap((value) => httpTarget(endpoint, value) ?? []),
});

export const FrameSchema = z.catch(
  z.optional(z.object({ id: z.string(), url: z.string() })),
  undefined,
);

export type Frame = NonNullable<z.output<typeof FrameSchema>>;

const FrameTreeSchema = z.object({
  frameTree: z.object({
    frame: JsonObjectSchema,
    childFrames: z.catch(
      z.array(z.catch(z.object({ frame: FrameSchema }), { frame: undefined })),
      [],
    ),
  }),
});

export const frameTree = async (send: Cdp['send']) =>
  parseReply(FrameTreeSchema, await send('Page.getFrameTree')).frameTree;

const WorldSchema = z.object({ executionContextId: PositiveIdSchema });

// oxlint-disable-next-line visor/comments -- CDP isolated worlds are hidden from page scripts
/** A world of its own in the frame, which the page's scripts can't reach. */
export const isolatedWorld = async (send: Cdp['send'], frameId: string, worldName: string) =>
  parseReply(WorldSchema, await send('Page.createIsolatedWorld', { frameId, worldName }))
    .executionContextId;

const EvaluatedSchema = z.object({ result: z.object({ value: z.optional(z.unknown()) }) });

export const evaluate = async (send: Cdp['send'], params: Record<string, unknown>) =>
  parseReply(EvaluatedSchema, await send('Runtime.evaluate', params)).result.value;

const ResolvedSchema = z.object({ object: z.object({ objectId: z.optional(z.string()) }) });

export const resolveNode = async (send: Cdp['send'], params: Record<string, unknown>) =>
  parseReply(ResolvedSchema, await send('DOM.resolveNode', params)).object.objectId;

const ScreenshotSchema = z.object({ data: z.string() });

export const captureScreenshot = async (send: Cdp['send'], params: Record<string, unknown>) =>
  parseReply(ScreenshotSchema, await send('Page.captureScreenshot', { format: 'png', ...params }))
    .data;
