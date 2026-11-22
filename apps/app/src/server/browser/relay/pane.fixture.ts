import { PANE_CHECK_PATH, type PaneSeen } from '@visor/shared/browser-pane-check';
import { LINK_INSTANCE_HEADER } from '@visor/shared/link';

import { hashKey } from '@/server/auth/key-hash';
import { desktopBrowserMarker } from '@/server/browser/desktop';

export const MAC = 'https://visor-mac.example';
export const CAKE = 'https://visor-cake.example';
export const OTHER = 'https://visor-other.example';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

type FakeView = {
  id: string;
  title: string;
  url: string;
  view: number;
  partition: string | null;
  loader: number;
};

type Report = (view: FakeView, nonce: string) => void;

/**
 * This Mac's CEF with a desktop host beside it: a view sent to a check address is reported to
 * `seen` with the partition it was made with, unless a test changes how the host reports.
 */
export const fakePane = (origin: string, seen: (report: PaneSeen) => void) => {
  const views: FakeView[] = [];
  const checks: string[] = [];
  const commands: { view: string; method: string }[] = [];

  const behaviour = {
    report: ((view, nonce) =>
      seen({ nonce, view: view.view, partition: view.partition })) as Report,
    // What a check's Page.navigate answers once the host has reported, or an error for a CDP failure.
    checkAnswer: { errorText: 'net::ERR_ABORTED' } as Record<string, unknown> | 'error',
    // What the page's own check answers to a click or a fill.
    answer: 'done',
    screenshot: PNG,
  };

  const results = (view: FakeView, method: string): Record<string, unknown> =>
    ({
      'Page.getFrameTree': {
        frameTree: { frame: { id: 'frame', loaderId: `loader${view.loader}`, url: view.url } },
      },
      'Page.createIsolatedWorld': { executionContextId: 3 },
      'Accessibility.getFullAXTree': {
        nodes: [
          { nodeId: '1', role: { value: 'button' }, name: { value: 'Save' }, backendDOMNodeId: 5 },
        ],
      },
      'DOM.resolveNode': { object: { objectId: 'object1' } },
      'Runtime.callFunctionOn': { result: { value: behaviour.answer } },
      'Runtime.evaluate': { result: { value: true } },
      'Page.captureScreenshot': { data: behaviour.screenshot },
    })[method] ?? {};

  const navigate = (view: FakeView, url: string) => {
    const check = `${origin}${PANE_CHECK_PATH}/`;

    if (!url.startsWith(check)) {
      view.url = url;
      view.title = 'Fixture';
      view.loader += 1;

      return { frameId: 'frame' };
    }

    checks.push(view.id);
    behaviour.report(view, url.slice(check.length));

    return behaviour.checkAnswer;
  };

  const server = Bun.serve<{ id: string }>({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request, bun) => {
      const id = /^\/devtools\/page\/([\w-]+)$/.exec(new URL(request.url).pathname)?.[1];

      if (id && bun.upgrade(request, { data: { id } })) return;

      return Response.json(
        views.map(({ id: page, title, url }) => ({
          id: page,
          title,
          url,
          type: 'page',
          webSocketDebuggerUrl: `ws://127.0.0.1:${bun.port}/devtools/page/${page}`,
        })),
      );
    },
    websocket: {
      message: (socket, raw) => {
        const message = JSON.parse(String(raw));
        const view = views.find((item) => item.id === socket.data.id);

        if (!view) return;

        commands.push({ view: view.id, method: message.method });

        const result =
          message.method === 'Page.navigate'
            ? navigate(view, String(message.params.url))
            : results(view, message.method);

        socket.send(
          JSON.stringify(
            result === 'error'
              ? { id: message.id, error: { code: -32000, message: 'Navigation failed.' } }
              : { id: message.id, result },
          ),
        );
      },
    },
  });

  return {
    endpoint: `http://127.0.0.1:${server.port}`,
    views,
    checks,
    commands,
    behaviour,
    /** What the window does when a board shows a tab: a view in `partition`, on its start page. */
    mount: (tab: string, partition: string | null) => {
      const view = {
        id: `view-${views.length + 1}`,
        title: desktopBrowserMarker(tab),
        url: 'about:blank',
        view: views.length + 2,
        partition,
        loader: 1,
      };

      views.push(view);

      return view;
    },
    stop: () => server.stop(true),
  };
};

/** A link with this Mac, Cake and another member, each calling with its own key. */
export const fakeLink = () => {
  const keys = new Map([
    [CAKE, `pil_${'c'.repeat(43)}`],
    [OTHER, `pil_${'o'.repeat(43)}`],
  ]);

  const members = [MAC, CAKE, OTHER];

  const caller = (headers: Headers) => {
    const url = headers.get(LINK_INSTANCE_HEADER) ?? '';
    const key = keys.get(url);

    return members.includes(url) && key && headers.get('authorization') === `Bearer ${key}`
      ? { url, keyHash: hashKey(key) }
      : undefined;
  };

  return {
    members,
    headers: (url: string) =>
      new Headers({
        authorization: `Bearer ${keys.get(url) ?? 'pil_unknown'}`,
        [LINK_INSTANCE_HEADER]: url,
      }),
    link: {
      view: () =>
        ({
          linked: true,
          self: MAC,
          master: MAC,
          members: members.map((url) => ({ url, name: new URL(url).hostname })),
          sync: { todos: false, calendar: false },
        }) as const,
      keyedCaller: caller,
      fromLinkedInstance: (headers: Headers) => caller(headers) !== undefined,
    },
  };
};
