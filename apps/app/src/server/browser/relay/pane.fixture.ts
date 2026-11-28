import { PANE_CHECK_PATH, type PaneSeen } from '@visor/shared/browser-pane-check';

import { desktopBrowserMarker } from '@/server/browser/desktop';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { savedLinks, signedPost } from '@/server/link/link-state.fixture';
import { createLinkService } from '@/server/link/service';

import { CAKE, MAC, PNG, STUDIO } from './link.fixture';

type FakeView = {
  id: string;
  title: string;
  url: string;
  view: number;
  partition: string | null;
  loader: number;
};

type Report = (view: FakeView, nonce: string) => void;

export const fakePane = (origin: string, seen: (report: PaneSeen) => void) => {
  const views: FakeView[] = [];
  const checks: string[] = [];
  const commands: { view: string; method: string }[] = [];

  const behaviour = {
    report: ((view, nonce) =>
      seen({ nonce, view: view.view, partition: view.partition })) as Report,
    checkAnswer: { errorText: 'net::ERR_ABORTED' } as Record<string, unknown> | 'error',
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

const offline = (async () => {
  throw new TypeError('That instance is offline.');
}) as unknown as typeof fetch;

/**
 * The Mac's own link to Cake and Studio, which never answer. Calls are signed and checked as real
 * ones are; only the network is missing.
 */
export const fakeLink = async () => {
  const links = savedLinks(
    [MAC, CAKE, STUDIO].map((url) => ({ url, name: new URL(url).hostname })),
  );

  const link = createLinkService({
    row: createMemorySecretRows({ link: links.row(MAC) })('link'),
    fields: {},
    own: async () => ({ name: new URL(MAC).hostname }),
    setInstances: async () => {},
    fetch: offline,
  });

  await link.start();

  return {
    link,
    /** A member as the pane routes hand it to the host: its address and the key it signs with. */
    caller: (url: string) => ({ url, signer: links.signer(url).signing.publicKey }),
    /** The headers a member signs a call to the Mac with. */
    signed: (url: string, path: string, body: string) =>
      new Headers(signedPost(links.signer(url), MAC, path, body)),
    remove: (url: string) => link.remove({ url }),
    /** A member that was removed links again, under the key it had. */
    rejoin: async (url: string) => {
      const { code } = await link.invite({ origin: MAC });
      const { token } = JSON.parse(Buffer.from(code, 'base64url').toString()) as { token: string };
      const member = { url, name: new URL(url).hostname, key: links.signer(url).signing.publicKey };

      await link.accept({ token, member });
    },
  };
};

export const REBOUND = 'rebound.example';

// Lent panes check the names they open against DNS; in tests only REBOUND resolves, to loopback.
export const fixtureResolve = async (hostname: string) =>
  hostname === REBOUND ? ['127.0.0.1'] : [];
