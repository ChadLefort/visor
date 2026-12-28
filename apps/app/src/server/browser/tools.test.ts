import { afterEach, describe, expect, it, spyOn, vi } from 'bun:test';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type {
  ToolExecutionApi,
  ToolExecutionResult,
  ToolRegistration,
} from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { eventually } from '@visor/testing/eventually.fixture';

import { noDeviceScreens } from '~/server/devices/screens.fixture';
import { createConfinement } from '~/server/files/confinement';
import type { NewLogin, Vault } from '~/server/vault/bitwarden';

import { CommandTimedOut } from './cdp';
import type { BrowserConfig } from './page';
import { evaluated } from './page-answers.fixture';
import { createBrowserTools } from './tools';

const PATIENCE_MS = 600;

const browserTools = (
  config: BrowserConfig,
  devices: Parameters<typeof createBrowserTools>[2] = noDeviceScreens,
) => createBrowserTools(async () => config, createConfinement('/memory'), devices, PATIENCE_MS);

const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const clean of cleanup.splice(0).reverse()) {
    await clean();
  }
});

const origin = 'http://127.0.0.1:43210';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

const api = {} as ToolExecutionApi;

const invoke = async (
  tools: ToolRegistration[],
  name: string,
  args: Record<string, unknown> = {},
  signal?: AbortSignal,
  toolApi = api,
): Promise<ToolExecutionResult> => {
  const tool = tools.find((item) => item.name === name);

  if (!tool) {
    throw new Error('Missing test tool.');
  }

  const result = await tool.execute(args, toolApi, {
    ...BACKGROUND_CONTEXT,
    ...(signal ? { abortSignal: signal } : {}),
  });

  if ('kind' in result && (result.kind === 'sleep' || result.kind === 'wait')) {
    throw new Error(`Unexpected tool park: ${result.kind}`);
  }

  return result;
};

const parsed = (result: ToolExecutionResult): unknown => JSON.parse(textOf(result));

const snapshotText = async (tools: ToolRegistration[], args: Record<string, unknown> = {}) => {
  const item = (await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1', ...args }))
    .output?.[0];

  if (!item || item.type !== 'text') {
    throw new Error('Missing text output.');
  }

  return item.text;
};

const snapshot = async (tools: ToolRegistration[]) => {
  const ref = /\[(e\d+)\]/.exec(await snapshotText(tools))?.[1];

  if (!ref) {
    throw new Error('Missing element number.');
  }

  return ref;
};

const chromeState = () => ({
  url: `${origin}/login`,
  loader: 'loader1',
  connected: true,
  type: 'text',
  autocomplete: '',
  value: '',
  disabled: false,
  readOnly: false,
  inFrame: false,
  plain: false,
  clicks: 0,
  closed: 0,
  active: 0,
  frameReads: 0,
  metadataReads: 0,
  redirectAt: 0,
  redirectTo: 'https://remote.invalid/login',
  raceUrl: '',
  websocketUrl: '',
  metadataRedirect: false,
  metadataSilent: false,
  socketRedirect: '',
  oversizedMetadata: false,
  parked: 0,
  secondUrl: '',
  secondSocket: '',
  malformed: false,
  oversized: false,
  silent: false,
  awaited: new Map<string, () => void>(),
  slow: { method: '', ms: 0 },
  maliciousError: '',
  navigateError: '',
  axName: 'Email',
  axValue: 'never-return-input-value',
  extraAxNodes: 0,
  screenshot: PNG,
  loading: 0,
  hidden: false,
  focused: false,
  requests: 0,
  commands: [] as { method: string; params: Record<string, unknown> }[],
});

type ChromeState = ReturnType<typeof chromeState>;

const fakeDom = (state: ChromeState) => {
  const document = {};

  class Input {
    isConnected = true;
    get ownerDocument() {
      return state.inFrame ? {} : document;
    }
    get disabled() {
      return state.disabled;
    }
    get readOnly() {
      return state.readOnly;
    }
    get type() {
      return state.type;
    }
    get value() {
      return state.value;
    }
    set value(value: string) {
      state.value = value;
    }
    getAttribute(name: string) {
      return name === 'autocomplete' ? state.autocomplete : null;
    }
    focus() {}
    dispatchEvent() {
      return true;
    }
  }
  class Textarea {}
  class Select {}

  const plain = {
    isConnected: true,
    ownerDocument: document,
    disabled: undefined,
    readOnly: undefined,
  };

  return { document, element: new Input(), plain, Input, Textarea, Select };
};

type FakeDom = ReturnType<typeof fakeDom>;

const metadataResponse = (state: ChromeState, request: Request, port: number | undefined) => {
  state.metadataReads++;

  if (state.metadataSilent) {
    return new Promise<Response>((resolve) => {
      request.signal.addEventListener('abort', () => resolve(new Response('cancelled')), {
        once: true,
      });
    });
  }

  if (state.metadataRedirect) {
    return Response.redirect('https://remote.invalid/json/list');
  }

  if (state.oversizedMetadata) {
    return new Response(' '.repeat(1_000_001));
  }

  return Response.json([
    ...Array.from({ length: state.parked }, (_, index) => ({
      id: `parked${index}`,
      type: 'page',
      url: 'about:blank',
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/parked${index}`,
    })),
    {
      id: 'remote',
      type: 'page',
      url: 'https://remote.invalid/',
      webSocketDebuggerUrl: 'ws://remote.invalid/socket',
    },
    {
      id: 'page1',
      type: 'page',
      title: 'Not retained',
      url: state.url,
      webSocketDebuggerUrl: state.websocketUrl || `ws://127.0.0.1:${port}/devtools/page/page1`,
    },
    ...(state.secondUrl
      ? [
          {
            id: 'page2',
            type: 'page',
            url: state.secondUrl,
            webSocketDebuggerUrl:
              state.secondSocket || `ws://127.0.0.1:${port}/devtools/page/page2`,
          },
        ]
      : []),
  ]);
};

const axNodes = (state: ChromeState) => [
  {
    nodeId: '1',
    backendDOMNodeId: 7,
    ignored: false,
    role: { value: 'textbox' },
    name: { value: state.axName },
    value: { value: state.axValue },
    properties: [{ name: 'value', value: state.axValue }],
    childIds: ['2'],
  },
  {
    nodeId: '2',
    role: { value: 'StaticText' },
    name: { value: 'input-descendant-content' },
    childIds: ['3'],
  },
  { nodeId: '3', role: { value: 'InlineTextBox' }, name: { value: state.axValue } },
  ...Array.from({ length: state.extraAxNodes }, (_unused, index) => ({
    nodeId: `extra${index}`,
    backendDOMNodeId: 100 + index,
    role: { value: 'button' },
    name: { value: `Action ${index}` },
  })),
];

const callFunction = (state: ChromeState, dom: FakeDom, params: Record<string, unknown>) => {
  const findsWhereToPress = params.awaitPromise === true;

  if (findsWhereToPress) return { result: { value: { x: 5, y: 5 } } };

  if (state.raceUrl) {
    state.url = state.raceUrl;
  }

  dom.element.isConnected = state.connected;

  const location = new URL(state.url);
  const window: { top?: unknown } = {};

  window.top = window;

  const args = (params.arguments as { value: unknown }[]).map((item) => item.value);

  const declaration =
    typeof params.functionDeclaration === 'string' ? params.functionDeclaration : '';

  const value = runInNewContext(`(${declaration}).apply(element,args)`, {
    element: state.plain ? dom.plain : dom.element,
    args,
    document: dom.document,
    location,
    window,
    HTMLInputElement: dom.Input,
    HTMLTextAreaElement: dom.Textarea,
    HTMLSelectElement: dom.Select,
    Event: class {},
  });

  return { result: { value } };
};

const cdpResult = (
  state: ChromeState,
  dom: FakeDom,
  method: string,
  params: Record<string, unknown>,
) => {
  switch (method) {
    case 'Page.getFrameTree':
      state.frameReads++;

      if (state.redirectAt && state.frameReads >= state.redirectAt) {
        state.url = state.redirectTo;
      }

      return { frameTree: { frame: { id: 'frame1', loaderId: state.loader, url: state.url } } };
    case 'Accessibility.getFullAXTree':
      return { nodes: axNodes(state) };
    case 'Network.enable':
    case 'Page.enable':
    case 'Page.setLifecycleEventsEnabled':
    case 'Page.setInterceptFileChooserDialog':
      return {};
    case 'Emulation.setFocusEmulationEnabled':
      state.focused = params.enabled === true;

      return {};
    case 'Input.dispatchMouseEvent':
      if (params.type === 'mouseReleased') state.clicks++;

      return {};
    case 'Page.createIsolatedWorld':
      return { executionContextId: 11 };
    case 'DOM.resolveNode':
      return { object: { objectId: 'object7' } };
    case 'Page.navigate':
      if (state.navigateError) {
        return { frameId: 'frame1', errorText: state.navigateError };
      }

      state.url = String(params.url);
      state.loader = 'loader2';

      return { frameId: 'frame1' };
    case 'Runtime.callFunctionOn':
      return callFunction(state, dom, params);
    case 'Runtime.evaluate':
      if (String(params.expression).includes("'complete'")) {
        return { result: { value: state.loading-- <= 0 } };
      }

      return {
        result: {
          value:
            params.expression === 'document.hidden'
              ? state.hidden && !state.focused
              : evaluated(params.expression),
        },
      };
    case 'Page.captureScreenshot':
      return { data: state.screenshot };
    default:
      throw new Error(`Unexpected test CDP method ${method}`);
  }
};

const cdpEvents = (state: ChromeState, method: string) => {
  if (method === 'Page.setLifecycleEventsEnabled') {
    return [
      { method: 'Page.lifecycleEvent', params: { name: 'networkIdle', loaderId: state.loader } },
    ];
  }

  if (method !== 'Page.navigate') return [];

  return Array.from({ length: state.requests }, (_unused, index) => ({
    method: 'Network.requestWillBeSent',
    params: { requestId: String(index), type: 'Image', headers: ' '.repeat(4000) },
  }));
};

const cdpMessage = (
  state: ChromeState,
  dom: FakeDom,
  socket: { send: (data: string) => unknown },
  message: string,
) => {
  const { id, method, params } = JSON.parse(message) as {
    id: number;
    method: string;
    params: Record<string, unknown>;
  };

  state.awaited.get(method)?.();

  if (state.silent) return;

  if (state.malformed) {
    socket.send('{not-json');

    return;
  }

  if (state.oversized) {
    const padding = JSON.stringify({ method: 'Fixture.padding', params: { pad: ' '.repeat(1e6) } });

    for (let sent = 0; sent < 33; sent++) {
      socket.send(padding);
    }

    return;
  }

  state.commands.push({ method, params });

  if (method === 'Runtime.callFunctionOn' && state.maliciousError) {
    socket.send(JSON.stringify({ id, error: { message: state.maliciousError } }));

    return;
  }

  const reply = JSON.stringify({ id, result: cdpResult(state, dom, method, params) });

  for (const event of cdpEvents(state, method)) socket.send(JSON.stringify(event));

  if (method === state.slow.method) {
    setTimeout(() => socket.send(reply), state.slow.ms);
  } else {
    socket.send(reply);
  }
};

// oxlint-disable-next-line visor/comments -- Bun fake timers quirk
// Bun's fake timers also hold Bun.sleep, so a test on the fake clock awaits the command itself instead of polling with eventually.
const commandArrives = (state: ChromeState, method: string) =>
  new Promise<void>((resolve) => {
    state.awaited.set(method, resolve);
  });

const fakeChrome = () => {
  const state = chromeState();
  const dom = fakeDom(state);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      const url = new URL(request.url);

      if (url.pathname.startsWith('/devtools/page/')) {
        if (state.socketRedirect) {
          return Response.redirect(state.socketRedirect);
        }

        if (server.upgrade(request)) {
          return;
        }

        return new Response('upgrade failed', { status: 400 });
      }

      return metadataResponse(state, request, server.port);
    },
    websocket: {
      backpressureLimit: 64_000_000,
      open() {
        state.active++;
      },
      close() {
        state.active--;
        state.closed++;
      },
      message(socket, message) {
        cdpMessage(state, dom, socket, String(message));
      },
    },
  });

  cleanup.push(async () => {
    await server.stop(true);
  });

  const config: BrowserConfig = { chromeEndpoint: `http://127.0.0.1:${server.port}` };

  return { state, config, tools: browserTools(config) };
};

const credentials = async (
  contents = 'ADMIN_EMAIL="local-admin@example.invalid"\nADMIN_PASSWORD="fake-private-password#123"\n',
) => {
  const path = await mkdtemp(join(tmpdir(), 'visor-browser-'));

  cleanup.push(() => rm(path, { recursive: true, force: true }));
  await writeFile(join(path, '.env.agent.local'), contents);

  return path;
};

// A socket closes on its own schedule, which a busy machine stretches well past a few frames.
const connectionsClosed = (state: { active: number }) =>
  eventually(() => state.active === 0, {
    timeout: 3000,
    interval: 5,
    message: 'Expected every Chrome socket to close.',
  });

const suite = 'supervised local browser tools';

const pageListTests = () => {
  it('is disabled without a browser, and nothing it does is replayed', async () => {
    for (const config of [{}, { workspace: '/tmp/workspace' }]) {
      const tools = browserTools(config);

      expect(JSON.parse(textOf(await invoke(tools, 'screen', { action: 'list' })))).toEqual([]);
      await expect(
        invoke(tools, 'screen', { action: 'snapshot', screen: 'page:page1' }),
      ).rejects.toThrow('disabled');
      expect(tools.filter((tool) => tool.replay === 'safe')).toEqual([]);
    }
  });

  it('takes each action’s own fields and names the one it misses', async () => {
    const tools = browserTools({});

    await expect(invoke(tools, 'screen', { action: 'list', screen: 'page1' })).rejects.toThrow(
      "list doesn't take `screen`.",
    );
    await expect(invoke(tools, 'screen', { action: 'boot' })).rejects.toThrow(
      'boot needs `screen`.',
    );
    await expect(invoke(tools, 'screen', { action: 'snapshot' })).rejects.toThrow(
      'No page is open yet.',
    );
    await expect(invoke(tools, 'screen', { action: 'open' })).rejects.toThrow('open needs `url`.');
  });

  it('filters remote pages, omits URLs queries/fragments, uses real fixed CDP commands and opaque snapshot handles', async () => {
    const { state, tools } = fakeChrome();

    state.url = `${origin}/login?private=query#hash`;
    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([
      { screen: 'page:page1', kind: 'page', url: `${origin}/login` },
    ]);

    const node = await snapshot(tools);

    expect(node).not.toBe('7');

    const captured = JSON.stringify(
      await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }),
    );

    expect(captured).not.toContain(state.axValue);

    const fresh = await snapshot(tools);

    await invoke(tools, 'screen', {
      action: 'type',
      screen: 'page1',
      node: fresh,
      text: 'ordinary text',
    });
    expect(state.value).toBe('ordinary text');
    await invoke(tools, 'screen', { action: 'click', screen: 'page1', node: fresh });
    await invoke(tools, 'screen', {
      action: 'click',
      screen: 'page1',
      node: await snapshot(tools),
    });
    expect(state.clicks).toBe(2);
    await connectionsClosed(state);
  });
};

const endpointTests = () => {
  it('navigates to any web address or local file and rejects other schemes before network use', async () => {
    const { state, tools } = fakeChrome();

    for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'chrome://settings']) {
      await expect(
        invoke(tools, 'screen', { action: 'navigate', screen: 'page1', url }),
      ).rejects.toThrow();
    }

    expect(state.metadataReads).toBe(0);
    await invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page1',
      url: 'https://example.com/',
    });
    await invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page1',
      url: 'http://localhost:43211/',
    });
    await invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page1',
      url: 'http://user:pw@localhost/',
    });
    await invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page:page1',
      url: 'file:///tmp/report.html',
    });
    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([
      { screen: 'page:page1', kind: 'page', url: 'file:///tmp/report.html' },
    ]);
    await invoke(tools, 'screen', {
      action: 'click',
      screen: 'page1',
      node: await snapshot(tools),
    });
    expect(state.clicks).toBe(1);
    await invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page1',
      url: `${origin}/dashboard`,
    });
    expect(state.url).toBe(`${origin}/dashboard`);
    expect(
      state.commands.findLast((command) => command.method === 'Page.navigate')?.params,
    ).toEqual({
      url: `${origin}/dashboard`,
    });
  });

  it('keeps a sandboxed conversation off local files, which Chrome reads outside the sandbox', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, sandboxed: true });
    const url = 'file:///tmp/report.html';

    await expect(
      invoke(tools, 'screen', { action: 'navigate', screen: 'page1', url }),
    ).rejects.toThrow('sandboxed');
    await expect(invoke(tools, 'screen', { action: 'open', url })).rejects.toThrow('sandboxed');

    state.url = url;
    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([]);
    await expect(snapshot(tools)).rejects.toThrow('not found');
  });

  it('rejects remote, cross-port, cross-target and credentialed debugger URLs without opening sockets', async () => {
    const { state, tools, config } = fakeChrome();

    for (const url of [
      'ws://remote.invalid/devtools/page/page1',
      'ws://127.0.0.1:1/devtools/page/page1',
      `${config.chromeEndpoint?.replace('http:', 'ws:')}/devtools/page/other`,
      `${config.chromeEndpoint?.replace('http://', 'ws://user:password@')}/devtools/page/page1`,
    ]) {
      state.websocketUrl = url;
      await expect(snapshot(tools)).rejects.toThrow();
    }

    expect(state.active).toBe(0);

    for (const endpoint of [
      'https://remote.invalid',
      'http://127.0.0.1:1/not-an-origin',
      'http://user:pass@localhost:1',
    ]) {
      await expect(
        invoke(browserTools({ ...config, chromeEndpoint: endpoint }), 'screen', {
          action: 'list',
        }),
      ).rejects.toThrow();
    }
  });

  it('rejects HTTP redirects and bounded oversized metadata without following remote URLs', async () => {
    const { state, tools } = fakeChrome();

    state.metadataRedirect = true;
    await expect(invoke(tools, 'screen', { action: 'list' })).rejects.toThrow();
    state.metadataRedirect = false;
    state.oversizedMetadata = true;
    await expect(invoke(tools, 'screen', { action: 'list' })).rejects.toThrow('too large');
  });
};

const mutationGuardTests = () => {
  it('guards loader changes, disconnected nodes and origin redirects including the final mutation race', async () => {
    const { state, tools } = fakeChrome();
    let node = await snapshot(tools);

    state.loader = 'new-loader';
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node }),
    ).rejects.toThrow('Stale');
    node = await snapshot(tools);
    state.connected = false;
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node }),
    ).rejects.toThrow('no longer on the page');
    state.connected = true;
    node = await snapshot(tools);
    state.redirectAt = state.frameReads + 2;
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node }),
    ).rejects.toThrow();
    expect(state.clicks).toBe(0);
    state.redirectAt = 0;
    state.url = `${origin}/login`;
    node = await snapshot(tools);
    state.raceUrl = 'https://remote.invalid/';
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node }),
    ).rejects.toThrow('moved to another address');
    expect(state.clicks).toBe(0);
  });

  it('never fills password fields through generic fill, though usernames and codes are plain text', async () => {
    const { state, tools } = fakeChrome();

    for (const field of [
      { type: 'password', autocomplete: '' },
      { type: 'text', autocomplete: 'current-password' },
      { type: 'text', autocomplete: 'new-password' },
      { type: 'text', autocomplete: 'webauthn' },
    ]) {
      Object.assign(state, field);
      await expect(
        invoke(tools, 'screen', {
          action: 'type',
          screen: 'page1',
          node: await snapshot(tools),
          text: 'not-a-secret',
        }),
      ).rejects.toThrow('credential');
      expect(state.value).toBe('');
    }

    Object.assign(state, { type: 'text', autocomplete: 'section-login username' });
    await invoke(tools, 'screen', {
      action: 'type',
      screen: 'page1',
      node: await snapshot(tools),
      text: 'pi-agent',
    });
    expect(state.value).toBe('pi-agent');
  });
};

const credentialFillTests = () => {
  it('privately parses only allowlisted credential keys; output, errors and model args never contain values', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, workspace: await credentials() });
    const args = { screen: 'page1', node: await snapshot(tools), key: 'ADMIN_PASSWORD' };

    state.type = 'password';

    const result = await invoke(tools, 'screen', { action: 'fill_credential', ...args });

    expect(state.value).toBe('fake-private-password#123');
    expect(textOf(result)).toBe('filled credential field textbox "Email"');
    expect(JSON.stringify({ args, result })).not.toContain(state.value);
    state.axName = `echo ${state.value}`;
    expect(
      JSON.stringify(await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' })),
    ).not.toContain(state.value);
    state.maliciousError = `remote error ${state.value}`;
    let failure: string | undefined;

    await invoke(tools, 'screen', {
      action: 'fill_credential',
      ...args,
      node: await snapshot(tools),
    }).catch((error: unknown) => {
      failure = String(error);
    });
    expect(failure).toContain('Chrome command failed');
    expect(failure).not.toContain(state.value);
    await expect(
      invoke(tools, 'screen', { action: 'fill_credential', ...args, key: 'MEMBER_NAME' }),
    ).rejects.toThrow('_EMAIL, _PASSWORD or _USERNAME');
    expect(JSON.stringify(args)).not.toContain('fake-private');
  });

  it('fills any sign-in key the file has, not only the usual roles', async () => {
    const { state, config } = fakeChrome();
    const workspace = await credentials('BILLING_ADMIN_USERNAME="billing"\n');
    const tools = browserTools({ ...config, workspace });

    await invoke(tools, 'screen', {
      action: 'fill_credential',
      screen: 'page1',
      node: await snapshot(tools),
      key: 'BILLING_ADMIN_USERNAME',
    });
    expect(state.value).toBe('billing');
  });

  it('fills credentials on a .localhost dev host, one action at a time', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, workspace: await credentials() });

    expect(tools.find((tool) => tool.name === 'screen')?.executionMode).toBe('sequential');

    state.url = 'http://app.localhost:5173/login';
    state.type = 'password';
    await invoke(tools, 'screen', {
      action: 'fill_credential',
      screen: 'page1',
      node: await snapshot(tools),
      key: 'ADMIN_PASSWORD',
    });
    expect(state.value).toBe('fake-private-password#123');
  });

  it('never inserts a privately loaded credential after a redirect or a mutation-time race', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, workspace: await credentials() });
    const node = await snapshot(tools);

    state.raceUrl = 'https://remote.invalid/login';
    await expect(
      invoke(tools, 'screen', {
        action: 'fill_credential',
        screen: 'page1',
        node,
        key: 'ADMIN_PASSWORD',
      }),
    ).rejects.toThrow('moved to another address');
    expect(state.value).toBe('');
  });
};

const credentialFileTests = () => {
  it('rejects missing, symlinked, oversized credential files and disabled workspaces without exposing file data', async () => {
    const { state, config } = fakeChrome();
    const root = await credentials('ADMIN_PASSWORD="fake-private"\n');
    const linkRoot = await mkdtemp(join(tmpdir(), 'visor-browser-link-'));

    cleanup.push(() => rm(linkRoot, { force: true, recursive: true }));
    await symlink(join(root, '.env.agent.local'), join(linkRoot, '.env.agent.local'));

    const bigRoot = await credentials('ADMIN_PASSWORD=' + 'x'.repeat(65_537));
    const missingRoot = await mkdtemp(join(tmpdir(), 'visor-browser-missing-'));

    cleanup.push(() => rm(missingRoot, { force: true, recursive: true }));

    for (const extra of [
      { workspace: undefined },
      { workspace: linkRoot },
      { workspace: bigRoot },
      { workspace: missingRoot },
    ]) {
      const tools = browserTools({ ...config, ...extra });
      const node = await snapshot(tools);
      const before = state.metadataReads;

      await expect(
        invoke(tools, 'screen', {
          action: 'fill_credential',
          screen: 'page1',
          node,
          key: 'ADMIN_PASSWORD',
        }),
      ).rejects.toThrow(/credential/i);
      expect(state.metadataReads).toBe(before);
      expect(state.value).toBe('');
    }

    const tools = browserTools({ ...config, workspace: root });

    await expect(
      invoke(tools, 'screen', {
        action: 'fill_credential',
        screen: 'page1',
        node: await snapshot(tools),
        key: 'EDITOR_PASSWORD',
      }),
    ).rejects.toThrow('Local credential unavailable');
  });
};

const scopeAndRedactionTests = () => {
  it('isolates snapshot handles and credentials by dynamically resolved owner workspace', async () => {
    const { state, config } = fakeChrome();
    let workspace = await credentials('ADMIN_PASSWORD="owner-one-private"\n');
    const second = await credentials('ADMIN_PASSWORD="owner-two-private"\n');

    const tools = createBrowserTools(
      async () => ({ ...config, workspace }),
      createConfinement('/memory'),
      noDeviceScreens,
    );

    const firstHandle = await snapshot(tools);

    workspace = second;
    expect(await snapshot(tools)).not.toBe(firstHandle);
    await expect(
      invoke(tools, 'screen', {
        action: 'fill_credential',
        screen: 'page1',
        node: firstHandle,
        key: 'ADMIN_PASSWORD',
      }),
    ).rejects.toThrow('Stale');
    expect(state.value).toBe('');
    await invoke(tools, 'screen', {
      action: 'fill_credential',
      screen: 'page1',
      node: await snapshot(tools),
      key: 'ADMIN_PASSWORD',
    });
    expect(state.value).toBe('owner-two-private');
  });

  it('omits what a field holds, and redacts escaped credentials before truncation/serialization', async () => {
    const { state, config } = fakeChrome();
    const secret = String.raw`private-"quote\backslash-` + 'x'.repeat(350);
    const workspace = await credentials(`ADMIN_PASSWORD='${secret}'\n`);
    const tools = browserTools({ ...config, workspace });

    const initial = JSON.stringify(
      await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }),
    );

    expect(initial).not.toContain(state.axValue);
    expect(initial).not.toContain('input-descendant-content');
    await invoke(tools, 'screen', {
      action: 'fill_credential',
      screen: 'page1',
      node: await snapshot(tools),
      key: 'ADMIN_PASSWORD',
    });
    expect(state.value).toBe(secret);
    state.axName = secret;

    const result = JSON.stringify(
      await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }),
    );

    expect(result).toContain('[redacted]');
    expect(result).not.toContain('private-');
    expect(result).not.toContain('backslash');
  });
};

const boundsTests = () => {
  it('numbers elements for the whole document and reports only what changed', async () => {
    const { state, tools } = fakeChrome();

    expect(await snapshotText(tools)).toContain('- textbox "Email" [e1]');
    expect(await snapshotText(tools, { changes: true })).toContain('unchanged since your last');
    state.axName = 'Work email';

    const changed = await snapshotText(tools, { changes: true });

    expect(changed).toContain('added:\n- textbox "Work email" [e1]');
    expect(changed).toContain('removed:\n- textbox "Email" [e1]');
    await invoke(tools, 'screen', { action: 'navigate', screen: 'page1', url: `${origin}/next` });
    expect(await snapshotText(tools, { changes: true })).toContain('- textbox "Work email" [e2]');
  });

  it('acts on an element by its name, on the newest page when none is named', async () => {
    const { state, tools } = fakeChrome();

    expect(
      textOf(
        await invoke(tools, 'screen', { action: 'type', node: 'textbox "Email"', text: 'pi' }),
      ),
    ).toBe('filled textbox "Email"\nNothing on the page changed.');
    expect(state.value).toBe('pi');

    state.extraAxNodes = 2;
    await expect(
      invoke(tools, 'screen', { action: 'type', node: 'button "Action"', text: 'pi' }),
    ).rejects.toThrow(/2 elements match button "Action".*\n- button "Action 0" \[e\d+\]\n/);
    expect(state.value).toBe('pi');
  });

  it('clicks only what has the whole name, so an open menu never gets a dialog’s click', async () => {
    const { state, tools } = fakeChrome();

    state.extraAxNodes = 1;
    await expect(
      invoke(tools, 'screen', { action: 'click', node: 'button "Action"' }),
    ).rejects.toThrow(
      /Nothing on the page matched button "Action".*nothing happened.*\n- button "Action 0" \[e\d+\]$/,
    );
    expect(state.clicks).toBe(0);
  });

  it('waits for an element that comes late or is disabled, and says what is there when it never comes', async () => {
    const { state, tools } = fakeChrome();
    const late = invoke(tools, 'screen', { action: 'click', node: 'button "Action 0"' });

    const tried = (method: string) => state.commands.some((command) => command.method === method);

    await eventually(() => tried('Accessibility.getFullAXTree'));
    state.disabled = true;
    state.extraAxNodes = 1;
    await eventually(() => tried('Runtime.callFunctionOn'));
    expect(state.clicks).toBe(0);
    state.disabled = false;
    await late;
    expect(state.clicks).toBe(1);

    await expect(
      invoke(tools, 'screen', { action: 'click', node: 'button "Delete"' }),
    ).rejects.toThrow('The page has:\n- button "Action 0"');
    await expect(invoke(tools, 'screen', { action: 'snapshot', waitFor: 'Saved' })).rejects.toThrow(
      "Saved didn't appear within 0.6 seconds. The page shows:\n- textbox",
    );
  });

  it('a navigate turned down for its address still makes the earlier numbers stale', async () => {
    const { tools } = fakeChrome();
    const node = await snapshot(tools);

    await expect(
      invoke(tools, 'screen', { action: 'navigate', screen: 'page1', url: 'javascript:alert(1)' }),
    ).rejects.toThrow('Only HTTP(S)');
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node }),
    ).rejects.toThrow('Stale');
  });

  it('bounds rendered snapshots and rejects oversized accessibility trees', async () => {
    const { state, tools } = fakeChrome();

    state.extraAxNodes = 2000;

    const shown = await snapshotText(tools);

    expect(shown.length).toBeLessThan(17_000);
    expect(shown).not.toContain('Action 1000"');
    expect(shown).toContain('not shown');

    const as = async (callId: string) => {
      const caller = { caller: 'tools', callId } as ToolExecutionApi;

      return invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }, undefined, caller);
    };

    const byScript = await as('turn/3');
    const byClient = await as('turn/mcp-3');

    expect(byScript.structuredOutput).toContain('Action 1000"');
    expect(textOf(byClient)).toContain('not shown');
    expect(JSON.stringify(byClient.structuredOutput)).toBe(JSON.stringify(byClient.output));
    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page1', node: 'e9000' }),
    ).rejects.toThrow('Stale');
    await invoke(tools, 'screen', { action: 'click', node: 'button "Action 1999"' });
    expect(state.clicks).toBe(1);
    state.extraAxNodes = 60_001;
    await expect(snapshot(tools)).rejects.toThrow();
  });

  it('does not follow WebSocket upgrade redirects to a different endpoint', async () => {
    const { state, tools } = fakeChrome();
    let contacted = 0;

    const other = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch() {
        contacted++;

        return new Response('refused', { status: 400 });
      },
    });

    cleanup.push(() => other.stop(true));
    state.socketRedirect = `http://127.0.0.1:${other.port}/devtools/page/page1`;
    await expect(snapshot(tools)).rejects.toThrow();
    expect(contacted).toBe(0);
    expect(state.active).toBe(0);
  });

  it('bounds metadata timeouts and honors an already-aborted request without opening a socket', async () => {
    const { state, tools } = fakeChrome();
    const expired = new AbortController();
    // oxlint-disable-next-line visor/comments -- Bun fake timers quirk
    // Bun's fake timers leave AbortSignal.timeout alone.
    const timeouts = spyOn(AbortSignal, 'timeout').mockReturnValue(expired.signal);

    state.metadataSilent = true;

    const listing = invoke(tools, 'screen', { action: 'list' }, new AbortController().signal);

    await eventually(() => state.metadataReads, { interval: 2 });
    expired.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    await expect(listing).rejects.toThrow();
    timeouts.mockRestore();

    const controller = new AbortController();

    controller.abort();
    await expect(
      invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }, controller.signal),
    ).rejects.toThrow();
    expect(state.active).toBe(0);
  });
};

const cdpFailureTests = () => {
  const reasons = {
    malformed: 'Chrome connection closed.',
    oversized: 'The page is too large to snapshot',
    abort: 'Browser operation cancelled.',
  };

  for (const failure of ['malformed', 'oversized', 'abort'] as const) {
    it(`bounds ${failure} CDP responses and closes the socket`, async () => {
      const { state, tools } = fakeChrome();

      if (failure === 'abort') {
        state.silent = true;
      } else {
        state[failure] = true;
      }

      const controller = new AbortController();
      const pending = snapshotWithSignal(tools, controller.signal);

      if (failure === 'abort') {
        await eventually(() => state.active, { interval: 2 });

        controller.abort();
      }

      await expect(pending).rejects.toThrow(reasons[failure]);
      await connectionsClosed(state);
      expect(state.closed).toBe(1);
    });
  }

  it('bounds silent CDP responses and closes the socket', async () => {
    const { state, tools } = fakeChrome();

    state.silent = true;
    vi.useFakeTimers();

    const asked = commandArrives(state, 'Page.getFrameTree');
    const pending = invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' });

    await asked;
    vi.advanceTimersByTime(10_000);
    await expect(pending).rejects.toThrow("Chrome didn't answer Page.getFrameTree in time.");
    vi.useRealTimers();
    await connectionsClosed(state);
    expect(state.closed).toBe(1);
  });

  it('says a page that could not load could not, at its address without the query', async () => {
    const { state, tools } = fakeChrome();

    state.navigateError = 'net::ERR_CONNECTION_REFUSED';
    await expect(
      invoke(tools, 'screen', {
        action: 'navigate',
        screen: 'page1',
        url: `${origin}/next?token=private`,
      }),
    ).rejects.toThrow(
      `The page at ${origin}/next couldn't load (net::ERR_CONNECTION_REFUSED). The browser is open`,
    );
  });

  it('loads a page however many requests it makes', async () => {
    const { state, tools } = fakeChrome();

    state.requests = 300;
    expect(
      textOf(
        await invoke(tools, 'screen', {
          action: 'navigate',
          screen: 'page1',
          url: `${origin}/dev`,
        }),
      ),
    ).toBe(`loaded ${origin}/dev`);
  });

  it('waits for a loading page whose own script keeps it busy', async () => {
    const { state, tools } = fakeChrome();

    // oxlint-disable-next-line visor/comments -- CDP command timeouts are 2 s and 10 s
    // Past the 2 s other commands get.
    state.slow = { method: 'Page.createIsolatedWorld', ms: 5000 };
    vi.useFakeTimers();

    const busy = commandArrives(state, state.slow.method);

    const navigating = invoke(tools, 'screen', {
      action: 'navigate',
      screen: 'page1',
      url: `${origin}/busy`,
    });

    await busy;
    vi.advanceTimersByTime(state.slow.ms);
    expect(textOf(await navigating)).toBe(`loaded ${origin}/busy`);
    vi.useRealTimers();
    await connectionsClosed(state);
  });

  it('follows a page to Chrome when it opened there and not in the pane', async () => {
    const chrome = fakeChrome();
    const pane = fakeChrome();

    const owned = {
      list: async () => new Set<string>(),
      open: async () => ({ page: 'page1', chrome: chrome.config }),
    };

    expect(
      parsed(
        await invoke(browserTools({ ...pane.config, owned }), 'screen', {
          action: 'open',
          url: `${origin}/login`,
        }),
      ),
    ).toEqual({ screen: 'page:page1', status: `opened ${origin}/login` });
  });

  it('says a page slow to start loading was, and that the browser is open', async () => {
    const { config } = fakeChrome();

    const owned = {
      list: async () => new Set(['page1']),
      open: async () => {
        throw new CommandTimedOut('Page.navigate');
      },
    };

    const failure = invoke(browserTools({ ...config, owned }), 'screen', {
      action: 'open',
      url: `${origin}/slow?token=private`,
    });

    await expect(failure).rejects.toThrow(
      `The page at ${origin}/slow took too long to start loading. The browser is open`,
    );
    await expect(failure).rejects.not.toThrow('private');
  });
};

const clearFailureTests = () => {
  it('says an answer from Chrome was too big, not that the connection closed', async () => {
    const { state, tools } = fakeChrome();

    state.oversized = true;
    await expect(snapshot(tools)).rejects.toThrow('too large');
    await expect(snapshot(tools)).rejects.toThrow('screenshot');
  });

  it('says a page has too many elements to snapshot, and what to use instead', async () => {
    const { state, tools } = fakeChrome();

    state.extraAxNodes = 60_001;
    await expect(snapshot(tools)).rejects.toThrow('screenshot');
  });

  it('says why a field was not filled instead of pointing at credentials', async () => {
    const { state, tools } = fakeChrome();

    state.type = 'checkbox';

    const fill = invoke(tools, 'screen', {
      action: 'type',
      screen: 'page1',
      node: await snapshot(tools),
      text: 'yes',
    });

    await expect(fill).rejects.toThrow('isn’t one that takes text');
    await expect(fill).rejects.not.toThrow('fill_credential');
  });

  it('says why each refused action did nothing, in its own words and none of the page’s', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, workspace: await credentials() });

    state.axName = 'page-private-label';

    const cases = [
      [{ disabled: true }, 'click', 'disabled'],
      [{ readOnly: true }, 'type', 'read-only'],
      [{ inFrame: true }, 'click', 'inside a frame'],
      [{ plain: true }, 'type', 'isn’t a text field'],
      [{ type: 'file' }, 'type', 'picks a file'],
      [{ type: 'password' }, 'type', 'fill_credential'],
      [{ url: 'https://news.example.org/login?q=query-private' }, 'fill_credential', 'local page'],
    ] as const;

    for (const [page, action, reason] of cases) {
      const fresh = chromeState();

      Object.assign(state, page);

      const failure = await invoke(tools, 'screen', {
        action,
        screen: 'page1',
        node: await snapshot(tools),
        ...(action === 'fill_credential' ? { key: 'ADMIN_PASSWORD' } : {}),
        ...(action === 'type' ? { text: 'typed-private-text' } : {}),
      }).then(() => '', String);

      expect(failure, reason).toContain(reason);

      for (const hidden of ['typed-private', 'fake-private', 'page-private', 'query-private']) {
        expect(failure, reason).not.toContain(hidden);
      }

      if (reason !== 'fill_credential' && reason !== 'local page') {
        expect(failure, reason).not.toContain('fill_credential');
      }

      expect(state.value).toBe('');
      expect(state.clicks).toBe(0);
      Object.assign(state, {
        disabled: fresh.disabled,
        readOnly: fresh.readOnly,
        inFrame: fresh.inFrame,
        plain: fresh.plain,
        type: fresh.type,
        url: fresh.url,
      });
    }
  });

  it('says the browser itself is not answering, and what the owner can do', async () => {
    const closed = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
    const endpoint = `http://127.0.0.1:${closed.port}`;

    await closed.stop(true);

    const failure = invoke(browserTools({ chromeEndpoint: endpoint }), 'screen', {
      action: 'list',
    });

    await expect(failure).rejects.toThrow(`The browser at ${endpoint} isn't answering`);
    await expect(failure).rejects.toThrow('Visor desktop app');
    await expect(failure).rejects.not.toThrow('ECONNREFUSED');
  });

  it('says a page address too long to read is, without the address', async () => {
    const { state, tools } = fakeChrome();

    state.url = `${origin}/${'a'.repeat(9000)}`;

    const failure = invoke(tools, 'screen', { action: 'list' });

    await expect(failure).rejects.toThrow('longer than 8192 characters');
    await expect(failure).rejects.not.toThrow('aaaa');
  });

  it('keeps the other pages working beside one whose address is too long to read', async () => {
    const { state, tools } = fakeChrome();

    state.secondUrl = `${origin}/${'a'.repeat(9000)}`;

    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([
      { screen: 'page:page1', kind: 'page', url: `${origin}/login` },
    ]);
    expect(
      textOf(await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' })),
    ).toContain('Email');

    for (const screen of ['page2', undefined]) {
      await expect(invoke(tools, 'screen', { action: 'snapshot', screen })).rejects.toThrow(
        'longer than 8192 characters',
      );
    }
  });

  it('leaves out a page it may not open, however long its address', async () => {
    const { config, state, tools } = fakeChrome();
    const sandboxed = browserTools({ ...config, sandboxed: true });
    const long = 'a'.repeat(9000);

    const refused = [
      { on: tools, url: `data:text/html,${long}`, socket: '' },
      { on: sandboxed, url: `file:///tmp/${long}`, socket: '' },
      { on: tools, url: `${origin}/${long}`, socket: 'ws://remote.invalid/socket' },
    ];

    for (const { on, url, socket } of refused) {
      state.secondUrl = url;
      state.secondSocket = socket;

      expect(textOf(await invoke(on, 'screen', { action: 'snapshot' }))).toContain('Email');
      await expect(invoke(on, 'screen', { action: 'snapshot', screen: 'page2' })).rejects.toThrow(
        'Browser page not found',
      );
    }
  });

  it('gives a screenshot longer than other commands while Chrome draws the page', async () => {
    const { state, tools } = fakeChrome();

    // oxlint-disable-next-line visor/comments -- CDP command timeouts are 2 s and 10 s
    // Past the 2 s other commands get, inside the screenshot's own 10 s.
    state.slow = { method: 'Page.captureScreenshot', ms: 5000 };
    vi.useFakeTimers();

    const drawing = commandArrives(state, state.slow.method);
    const shot = screenshot(tools);

    await drawing;
    vi.advanceTimersByTime(state.slow.ms);
    expect((await shot).output).toEqual([{ type: 'image', mimeType: 'image/png', data: PNG }]);
    vi.useRealTimers();
    await connectionsClosed(state);
  });

  it('keeps an earlier number working after a snapshot within one element', async () => {
    const { state, tools } = fakeChrome();

    state.extraAxNodes = 2;

    const page = await snapshotText(tools);
    const field = /textbox "Email" \[(e\d+)\]/.exec(page)?.[1];
    const button = /button "Action 0" \[(e\d+)\]/.exec(page)?.[1];

    expect(await snapshotText(tools, { within: button })).not.toContain(`[${field}]`);
    await invoke(tools, 'screen', { action: 'click', screen: 'page1', node: field });
    await invoke(tools, 'screen', { action: 'type', screen: 'page1', node: field, text: 'later' });
    expect(state).toMatchObject({ clicks: 1, value: 'later' });
  });
};

const screenshot = (tools: ToolRegistration[], pageId = 'page1') =>
  invoke(tools, 'screen', { action: 'screenshot', screen: pageId });

const hiddenPageTests = () => {
  it('keeps a page nobody is looking at awake between steps, and lets it sleep after them', async () => {
    const { state, tools } = fakeChrome();

    const wakings = () =>
      state.commands
        .filter(({ method }) => method === 'Emulation.setFocusEmulationEnabled')
        .map(({ params }) => params.enabled);

    await snapshotText(tools);
    expect(wakings()).toEqual([]);

    state.hidden = true;
    vi.useFakeTimers();
    await snapshotText(tools);
    vi.advanceTimersByTime(9000);
    await snapshotText(tools);
    vi.advanceTimersByTime(9000);
    await snapshotText(tools);
    expect(wakings()).toEqual([true]);

    const asleep = commandArrives(state, 'Emulation.setFocusEmulationEnabled');

    vi.advanceTimersByTime(10_000);
    await asleep;
    vi.useRealTimers();
    await connectionsClosed(state);
    expect(wakings()).toEqual([true, false]);
  });
};

const screenshotTests = () => {
  it('shows an owned page as an image and refuses the pages a snapshot refuses', async () => {
    const { state, config, tools } = fakeChrome();

    expect((await screenshot(tools)).output).toEqual([
      { type: 'image', mimeType: 'image/png', data: PNG },
    ]);

    for (const pageId of ['remote', 'other']) {
      await expect(screenshot(tools, pageId)).rejects.toThrow('not found');
    }

    const owned = { list: async () => new Set(['other']), open: async () => ({ page: 'other' }) };

    await expect(screenshot(browserTools({ ...config, owned }))).rejects.toThrow('not found');
    state.screenshot = PNG.slice(0, 20);

    const failed = await screenshot(tools);

    expect(failed.isError).toBe(true);
    expect(failed.structuredOutput).toBeUndefined();
    await connectionsClosed(state);
  });

  it('waits for a loading page to finish before capturing it', async () => {
    const { state, tools } = fakeChrome();

    state.loading = 2;
    await screenshot(tools);

    expect(state.loading).toBe(-1);

    const methods = state.commands.map(({ method }) => method);

    expect(methods.lastIndexOf('Runtime.evaluate')).toBeLessThan(
      methods.indexOf('Page.captureScreenshot'),
    );
  });

  it('shows nothing of a page that moved to another address while it waited', async () => {
    const { state, tools } = fakeChrome();

    await screenshot(tools);
    state.redirectAt = state.frameReads * 2;
    await expect(screenshot(tools)).rejects.toThrow('moved to another address');
  });

  it('saves the full-size PNG where asked, and nowhere for a sandboxed chat', async () => {
    const { config } = fakeChrome();
    const home = await mkdtemp(join(tmpdir(), 'visor-browser-shots-'));

    cleanup.push(() => rm(home, { recursive: true, force: true }));

    const tools = browserTools(config);

    const apiFor = (item: { sandboxed?: true }) =>
      ({
        env: new NodeExecutionEnv({ cwd: home }),
        snapshot: async () => ({ item }),
      }) as unknown as ToolExecutionApi;

    const save = (path: string, item: { sandboxed?: true } = {}) =>
      invoke(
        tools,
        'screen',
        { action: 'screenshot', screen: 'page1', path },
        undefined,
        apiFor(item),
      );

    expect((await save('shots/home.png')).output).toEqual([
      { type: 'text', text: `Saved the screenshot to ${join(home, 'shots', 'home.png')}.` },
      { type: 'image', mimeType: 'image/png', data: PNG },
    ]);
    expect((await readFile(join(home, 'shots', 'home.png'))).toString('base64')).toBe(PNG);
    await expect(save('shots/sandboxed.png', { sandboxed: true })).rejects.toThrow(
      "This chat runs sandboxed, so it can't use files.",
    );
  });

  it('shows a page even while a field shows a privately filled value', async () => {
    const { state, config } = fakeChrome();
    const tools = browserTools({ ...config, workspace: await credentials() });

    state.type = 'password';
    await invoke(tools, 'screen', {
      action: 'fill_credential',
      screen: 'page1',
      node: await snapshot(tools),
      key: 'ADMIN_PASSWORD',
    });
    state.type = 'text';
    expect((await screenshot(tools)).output).toEqual([
      { type: 'image', mimeType: 'image/png', data: PNG },
    ]);
  });
};

const fakeDevices = () => {
  const asked: unknown[] = [];

  const devices = {
    list: async () => [
      {
        screen: 'device:SIM-1',
        kind: 'device' as const,
        name: 'iPhone',
        platform: 'ios' as const,
        version: 'iOS 27.0',
        booted: true,
      },
    ],
    boot: async (screen: string) => `${screen}-booted`,
    screenshot: async () => Buffer.from(PNG, 'base64'),
    tap: async (screen: string, point: unknown) => void asked.push({ tap: screen, point }),
    swipe: async (screen: string, from: unknown, to: unknown) =>
      void asked.push({ swipe: screen, from, to }),
    type: async (screen: string, text: string) => void asked.push({ type: screen, text }),
    press: async (screen: string, button: string) => void asked.push({ press: screen, button }),
  };

  return { asked, devices: () => devices };
};

const textOf = (result: { output?: readonly { type: string; text?: string }[] }) =>
  result.output?.flatMap((item) => (item.type === 'text' ? [item.text ?? ''] : [])).join('\n') ??
  '';

const deviceTests = () => {
  it('lists devices beside pages, and alone when there is no browser', async () => {
    const { config } = fakeChrome();
    const { devices } = fakeDevices();

    const listed = (tools: ToolRegistration[]) =>
      invoke(tools, 'screen', { action: 'list' }).then(
        (result) => JSON.parse(textOf(result)) as { screen: string }[],
      );

    expect((await listed(browserTools(config, devices))).map((item) => item.screen)).toEqual([
      'page:page1',
      'device:SIM-1',
    ]);
    expect((await listed(browserTools({}, devices))).map((item) => item.screen)).toEqual([
      'device:SIM-1',
    ]);

    const sandboxed = browserTools({ ...config, sandboxed: true }, devices);

    expect((await listed(sandboxed)).map((item) => item.screen)).toEqual(['page:page1']);
    await expect(
      invoke(sandboxed, 'screen', { action: 'screenshot', screen: 'device:SIM-1' }),
    ).rejects.toThrow('sandboxed');
  });

  it('shows a device, then clicks, swipes and types where its screenshot says', async () => {
    const { config } = fakeChrome();
    const { asked, devices } = fakeDevices();
    const tools = browserTools(config, devices);
    const screen = 'device:SIM-1';

    await expect(invoke(tools, 'screen', { action: 'click', screen, x: 0, y: 0 })).rejects.toThrow(
      'Take a screenshot',
    );

    const shot = await invoke(tools, 'screen', { action: 'screenshot', screen });

    expect(shot.output?.[0]).toEqual({ type: 'image', mimeType: 'image/png', data: PNG });
    expect(textOf(shot)).toContain('1 by 1 pixels');

    await invoke(tools, 'screen', { action: 'click', screen, x: 1, y: 0 });
    await invoke(tools, 'screen', { action: 'swipe', screen, fromX: 0, fromY: 1, toX: 0, toY: 0 });
    await invoke(tools, 'screen', { action: 'type', screen, text: 'hi' });
    await invoke(tools, 'screen', { action: 'press', screen, button: 'home' });
    expect(asked).toEqual([
      { tap: screen, point: { x: 1, y: 0 } },
      { swipe: screen, from: { x: 0, y: 1 }, to: { x: 0, y: 0 } },
      { type: screen, text: 'hi' },
      { press: screen, button: 'home' },
    ]);

    await expect(invoke(tools, 'screen', { action: 'click', screen, x: 5, y: 0 })).rejects.toThrow(
      'off the 1 by 1',
    );
    await expect(invoke(tools, 'screen', { action: 'click', screen, node: 'e1' })).rejects.toThrow(
      'x and y',
    );
    expect(textOf(await invoke(tools, 'screen', { action: 'boot', screen }))).toContain(
      'device:SIM-1-booted',
    );
  });

  it('keeps each kind of screen to the tools that work on it', async () => {
    const { config } = fakeChrome();
    const { asked, devices } = fakeDevices();
    const tools = browserTools(config, devices);

    for (const args of [
      { action: 'snapshot' },
      { action: 'navigate', url: `${origin}/` },
      { action: 'fill_credential', node: 'e1', key: 'ADMIN_EMAIL' },
    ]) {
      await expect(invoke(tools, 'screen', { screen: 'device:SIM-1', ...args })).rejects.toThrow(
        'browser pages',
      );
    }

    for (const args of [
      { action: 'swipe', fromX: 0, fromY: 0, toX: 0, toY: 0 },
      { action: 'press', button: 'home' },
      { action: 'boot' },
    ]) {
      await expect(invoke(tools, 'screen', { screen: 'page:page1', ...args })).rejects.toThrow(
        'works on devices',
      );
    }

    await expect(
      invoke(tools, 'screen', { action: 'click', screen: 'page:page1', x: 1, y: 1 }),
    ).rejects.toThrow('node');
    await expect(
      invoke(browserTools(config), 'screen', {
        action: 'press',
        screen: 'device:SIM-1',
        button: 'home',
      }),
    ).rejects.toThrow('No such device');
    expect(asked).toEqual([]);
  });
};

const SECRETS = { username: 'pi', password: 'vault-private-pass', code: '654321' };

const fakeVault = () => {
  const saved: NewLogin[] = [];

  const vault: Vault = {
    check: async () => ({ connected: true }),
    logins: async () => [
      { id: 'login-1', name: 'Forum', username: 'pi', sites: ['forum.example.com'], code: true },
    ],
    secret: async (_id, field) => SECRETS[field],
    saveLogin: async (login) => {
      saved.push(login);

      return { id: 'login-2', password: 'generated-private-pass' };
    },
    reset: async () => {},
  };

  return { vault, saved };
};

const generalChat = () => {
  const chrome = fakeChrome();
  const { vault, saved } = fakeVault();
  const owned = { list: async () => new Set(['page1']), open: async () => ({ page: 'page1' }) };
  const tools = browserTools({ ...chrome.config, vault, owned });

  chrome.state.url = 'https://forum.example.com/login';
  chrome.state.type = 'password';

  return { ...chrome, tools, saved };
};

const fillLogin = async (tools: ToolRegistration[], field: string) =>
  invoke(tools, 'vault', {
    action: 'fill_login',
    screen: 'page1',
    node: await snapshot(tools),
    login: 'login-1',
    field,
  });

const vaultFillTests = () => {
  it("fills vault logins only on the login's own sites over HTTPS, and passwords only into password fields", async () => {
    const { state, tools } = generalChat();
    const result = JSON.stringify(await fillLogin(tools, 'password'));

    expect(state.value).toBe('vault-private-pass');
    expect(result).not.toContain('vault-private-pass');

    for (const url of [
      'https://evil.example.net/login',
      'http://forum.example.com/login',
      'https://forum.example.com.evil.net/login',
    ]) {
      state.value = '';
      state.url = url;
      await expect(fillLogin(tools, 'password')).rejects.toThrow('login’s own sites');
      expect(state.value).toBe('');
    }

    state.url = 'https://accounts.forum.example.com/login';
    await fillLogin(tools, 'password');
    expect(state.value).toBe('vault-private-pass');

    state.value = '';
    state.type = 'text';
    await expect(fillLogin(tools, 'password')).rejects.toThrow('only into a password field');
    await fillLogin(tools, 'code');
    expect(state.value).toBe('654321');
    state.type = 'password';
    await expect(fillLogin(tools, 'username')).rejects.toThrow('doesn’t go into a password field');
  });

  it('keeps filled vault secrets out of later snapshots', async () => {
    const { state, tools } = generalChat();

    await fillLogin(tools, 'password');
    state.axName = 'vault-private-pass';
    expect(
      JSON.stringify(await invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' })),
    ).not.toContain('vault-private-pass');
  });

  it("saves a new login for the page's own site and fills the password it made", async () => {
    const { state, tools, saved } = generalChat();

    const result = JSON.stringify(
      await invoke(tools, 'vault', {
        action: 'save_login',
        screen: 'page1',
        node: await snapshot(tools),
        name: 'Forum',
        username: 'pi',
      }),
    );

    expect(saved).toEqual([{ name: 'Forum', site: 'https://forum.example.com', username: 'pi' }]);
    expect(state.value).toBe('generated-private-pass');
    expect(result).not.toContain('generated-private-pass');
  });
};

const vaultTurnTests = () => {
  it('fills a login only once an earlier step on the same page is done', async () => {
    const { state, tools } = generalChat();
    const node = await snapshot(tools);

    state.slow = { method: 'Page.createIsolatedWorld', ms: 20 };
    state.commands = [];

    await Promise.all([
      invoke(tools, 'screen', { action: 'click', node }),
      invoke(tools, 'vault', { action: 'fill_login', node, login: 'login-1', field: 'password' }),
    ]);

    const methods = state.commands.map(({ method }) => method);
    const starts = methods.flatMap((method, at) => (method === 'Network.enable' ? [at] : []));

    expect(starts).toHaveLength(2);
    expect(methods.lastIndexOf('Input.dispatchMouseEvent')).toBeLessThan(starts[1] ?? 0);
  });
};

const vaultAccessTests = () => {
  it('finds its own page however many other pages Chrome holds', async () => {
    const { state, tools } = generalChat();

    state.parked = 250;
    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([
      { screen: 'page:page1', kind: 'page', url: state.url },
    ]);
  });

  it('opens the whole web, still keeping passwords out of plain fills', async () => {
    const { state, tools } = generalChat();

    state.url = 'https://news.example.org/';
    expect(parsed(await invoke(tools, 'screen', { action: 'list' }))).toEqual([
      { screen: 'page:page1', kind: 'page', url: 'https://news.example.org/' },
    ]);
    await expect(
      invoke(tools, 'screen', {
        action: 'type',
        screen: 'page1',
        node: await snapshot(tools),
        text: 'x',
      }),
    ).rejects.toThrow('fill_credential');

    state.type = 'text';
    state.autocomplete = 'one-time-code';
    await invoke(tools, 'screen', {
      action: 'type',
      screen: 'page1',
      node: await snapshot(tools),
      text: '111222',
    });
    expect(state.value).toBe('111222');
  });

  it('lists logins without passwords, and the vault tools need a vault', async () => {
    const { tools } = generalChat();

    expect(parsed(await invoke(tools, 'vault', { action: 'logins', search: 'forum' }))).toEqual([
      { login: 'login-1', name: 'Forum', username: 'pi', sites: ['forum.example.com'], code: true },
    ]);
    await expect(invoke(fakeChrome().tools, 'vault', { action: 'logins' })).rejects.toThrow(
      'Vault logins only work',
    );
    await expect(invoke(tools, 'vault', { action: 'fill_login', screen: 'page1' })).rejects.toThrow(
      'fill_login needs `login`.',
    );
    await expect(invoke(tools, 'vault', { action: 'logins', node: 'e1' })).rejects.toThrow(
      "logins doesn't take `node`.",
    );
  });
};

describe(suite, () => {
  pageListTests();
  endpointTests();
  mutationGuardTests();
  credentialFillTests();
  credentialFileTests();
  scopeAndRedactionTests();
  vaultFillTests();
  vaultTurnTests();
  vaultAccessTests();
  boundsTests();
  cdpFailureTests();
  clearFailureTests();
  hiddenPageTests();
  screenshotTests();
  deviceTests();
});

const snapshotWithSignal = (tools: ToolRegistration[], signal: AbortSignal) =>
  invoke(tools, 'screen', { action: 'snapshot', screen: 'page1' }, signal);
