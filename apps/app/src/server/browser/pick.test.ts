import { afterEach, expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { connect } from './cdp';
import type { CdpConnect } from './cdp';
import { captureView, pickElement } from './pick';

const servers: { stop: (force?: boolean) => unknown }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

const MEASURED = {
  url: 'http://localhost:5173/settings',
  title: 'Settings',
  viewport: { x: 0, y: 100, width: 800, height: 600 },
  rect: { x: 40, y: 140, width: 120, height: 36 },
  element: {
    selector: 'main > form > button.primary',
    html: '<button class="primary">Save</button>',
    text: 'Save',
    styles: { display: 'inline-flex' },
    source: {
      framework: 'React',
      components: ['Settings', 'SaveButton'],
      file: '/src/Save.tsx:12',
    },
  },
};

type Message = { id: number; method: string; params?: Record<string, unknown> };

const fakePage = ({ click = true, reload = false } = {}) => {
  const commands: Message[] = [];
  let inspectCalls = 0;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, bun) =>
      bun.upgrade(request) ? undefined : new Response('no', { status: 404 }),
    websocket: {
      message: (socket, raw) => {
        const message: Message = JSON.parse(String(raw));

        commands.push(message);

        const results: Record<string, unknown> = {
          'DOM.resolveNode': { object: { objectId: 'node-7' } },
          'Runtime.callFunctionOn': { result: { value: MEASURED } },
          'Runtime.evaluate': {
            result: {
              value: { url: MEASURED.url, title: 'Settings', viewport: MEASURED.viewport },
            },
          },
          'Page.captureScreenshot': { data: 'iVBORw0KGgo=' },
        };

        socket.send(JSON.stringify({ id: message.id, result: results[message.method] ?? {} }));

        if (message.method === 'Overlay.setInspectMode' && message.params?.mode !== 'none') {
          inspectCalls += 1;

          if (reload && inspectCalls === 1) {
            setTimeout(() => {
              socket.send(JSON.stringify({ method: 'DOM.documentUpdated', params: {} }));
            }, 10);

            return;
          }

          if (click) {
            setTimeout(() => {
              socket.send(
                JSON.stringify({
                  method: 'Overlay.inspectNodeRequested',
                  params: { backendNodeId: 7 },
                }),
              );
            }, 10);
          }
        }
      },
    },
  });

  servers.push(server);

  const url = new URL(`ws://127.0.0.1:${server.port}/devtools/page/one`);

  return {
    connect: ((signal, options) => connect(url, signal, options)) satisfies CdpConnect,
    commands,
  };
};

test('a click in the pane picks the element with its details and a screenshot around it', async () => {
  const page = fakePage();
  const pick = await pickElement(page.connect, AbortSignal.timeout(5000));

  expect(pick).toMatchObject({
    kind: 'element',
    url: MEASURED.url,
    image: 'iVBORw0KGgo=',
    size: { width: 168, height: 84 },
    box: { x: 24, y: 24, width: 120, height: 36 },
    element: { selector: 'main > form > button.primary', source: { file: '/src/Save.tsx:12' } },
  });
  expect(page.commands.map((command) => command.method)).toEqual([
    'DOM.enable',
    'Overlay.enable',
    'Overlay.setInspectMode',
    'Overlay.setInspectMode',
    'DOM.resolveNode',
    'Runtime.callFunctionOn',
    'Page.captureScreenshot',
  ]);
  expect(
    page.commands.find((command) => command.method === 'Page.captureScreenshot')?.params,
  ).toEqual({
    format: 'png',
    clip: { x: 16, y: 116, width: 168, height: 84, scale: 1 },
  });
});

test('leaving before a click turns the picker off and picks nothing', async () => {
  const page = fakePage({ click: false });
  const leave = new AbortController();
  const picking = pickElement(page.connect, leave.signal);

  await eventually(() =>
    page.commands.some((command) => command.method === 'Overlay.setInspectMode'),
  );
  leave.abort();

  expect(await picking).toBeUndefined();
  expect(page.commands.at(-1)).toMatchObject({
    method: 'Overlay.setInspectMode',
    params: { mode: 'none' },
  });
});

test('leaving before the picker is even on still turns it off', async () => {
  const page = fakePage();
  const leave = new AbortController();

  leave.abort();

  expect(await pickElement(page.connect, leave.signal)).toBeUndefined();
  expect(page.commands.at(-1)).toMatchObject({
    method: 'Overlay.setInspectMode',
    params: { mode: 'none' },
  });
});

test('capturing the view takes what the pane shows, with no element', async () => {
  const page = fakePage();
  const pick = await captureView(page.connect, AbortSignal.timeout(5000));

  expect(pick).toMatchObject({
    kind: 'view',
    title: 'Settings',
    size: { width: 800, height: 600 },
  });
  expect(pick.element).toBeUndefined();
  expect(pick.box).toBeUndefined();
});

test('re-arms inspect mode after a document reload while waiting for a click', async () => {
  const page = fakePage({ reload: true });
  const pick = await pickElement(page.connect, AbortSignal.timeout(5000));

  expect(pick?.kind).toBe('element');
  expect(
    page.commands.filter(
      (command) =>
        command.method === 'Overlay.setInspectMode' && command.params?.mode === 'searchForNode',
    ),
  ).toHaveLength(2);
});
