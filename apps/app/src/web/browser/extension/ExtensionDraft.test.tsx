/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { clearPicks, pendingPicks } from '~/web/browser/picks';
import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { extensionPick, extensionTicket } from './extension-draft.fixture';
import {
  extensionDraftClient,
  extensionDraftDesktop,
  extensionDraftRequests,
  extensionDraftRoutes,
  ExtensionDraftWindow,
  pairingsChanged,
} from './ExtensionDraft.fixture';
import { extensionDraftBackend, OWNER_COOKIE } from './ExtensionDraftBackend.fixture';

/**
 * happy-dom has no 2D canvas, which a send draws each pick's screenshot on. This one draws nothing
 * and gives back the pick's own PNG, since these tests are about which picks a send takes.
 */
const fakeCanvas = () => {
  const { getContext, toDataURL } = HTMLCanvasElement.prototype;
  const context = new Proxy({}, { get: () => () => {} });

  Object.assign(HTMLCanvasElement.prototype, {
    getContext: () => context,
    toDataURL: () => `data:image/png;base64,${extensionPick().image}`,
  });
  restoreAfterTest(() => Object.assign(HTMLCanvasElement.prototype, { getContext, toDataURL }));
};

// A desktop window on the extension's real backend routes, with an extension ready to pair.
const open = async ({ desktop = true, signedOut = false } = {}) => {
  fakeCanvas();

  const fixture = extensionDraftRequests();
  const queryClient = extensionDraftClient(signedOut);

  const backend = extensionDraftBackend(location.origin, {
    until: (check) => waitFor(() => expect(check()).toBe(true)),
    changed: () => void pairingsChanged(queryClient),
  });

  // Picks wait in a store of the page's, which outlives a test here.
  restoreAfterTest(() => {
    backend.close();
    clearPicks(extensionTicket.key);
    clearPicks('chat-next');
  });

  const view = await renderWebComponent(<ExtensionDraftWindow signedOut={signedOut} />, {
    queryClient,
    dashboard: null,
    validateSearch: DashboardSearchSchema,
    routes: extensionDraftRoutes,
    ...(desktop ? { desktop: extensionDraftDesktop() } : {}),
    handleRequest: (request) => {
      const path = new URL(request.url).pathname;

      fixture.requests.push(path);

      if (!path.startsWith('/api/browser-extension/')) return fixture.answer(request);

      // The page's cookie, which the browser sends with its own requests.
      request.headers.set('cookie', OWNER_COOKIE);

      return backend.handle(request);
    },
  });

  await waitFor(() =>
    expect(document.querySelector(signedOut ? '[data-signin]' : '.composer .cm-content')).not.toBe(
      null,
    ),
  );

  return {
    ...view,
    ...backend,
    ...fixture,
    // Its reply waits for the window's next poll, whose picks render as it lands.
    deliverOnInterval: (...capture: Parameters<typeof backend.deliver>) =>
      act(() => backend.deliver(...capture)),
    // The window's poll, run now rather than on its interval, until it has taken the capture.
    deliver: (...capture: Parameters<typeof backend.deliver>) =>
      act(async () => {
        let settled = false;

        const reply = backend.deliver(...capture).finally(() => {
          settled = true;
        });

        while (!settled) {
          // A turn of the event loop, so the capture is pending before the poll looks for it.
          await new Promise((resolve) => setTimeout(resolve, 0));
          await queryClient.refetchQueries({ queryKey: ['browser-extension', 'receiver'] });
        }

        return reply;
      }),
  };
};

type Page = Awaited<ReturnType<typeof open>>;

const chips = () =>
  Array.from(
    document.querySelectorAll('.composer .pick-chip-open'),
    (element) => element.textContent,
  );

const text = () => document.querySelector('.composer .cm-content')?.textContent;

const waitForChips = (labels: string[]) => waitFor(() => expect(chips()).toEqual(labels));

const element = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);

  if (!found) throw new Error(`Missing ${selector}`);

  return found;
};

const click = ({ user }: Page, name: string) => user.click(element(`[data-${name}]`));

const send = ({ user }: Page) => user.click(element('.send-button'));

const seed = async (page: Page) => {
  await click(page, 'seed');
  await waitFor(() => expect(text()).toBe('Keep my unsent draft.'));
};

const titles = (key: string) => pendingPicks(key).map((item) => item.pick.title);

// A send whose response was lost, leaving the draft to try again.
const loseSend = async (page: Page) => {
  await send(page);
  await waitFor(() => expect(page.sends).toHaveLength(1));
  act(() => page.completeSend(502));
  await waitFor(() => {
    expect(element('.composer-wrap').textContent).toContain(
      'Fixture response lost after acceptance.',
    );
    expect(element<HTMLButtonElement>('.send-button').disabled).toBe(false);
  });
};

const test = (name: string, body: (page: Page) => Promise<void>, sent = 0) =>
  it(name, async () => {
    const page = await open();

    await page.ready();
    await body(page);
    expect(
      page.requests.filter(
        (path) =>
          !path.endsWith('/models') &&
          !path.endsWith('/messages') &&
          path !== '/api/dashboard' &&
          !path.startsWith('/api/browser-extension/'),
      ),
    ).toEqual([]);
    expect(page.requests.filter((path) => path.endsWith('/messages'))).toHaveLength(sent);
    expect(page.sendMethods).toEqual(Array.from({ length: sent }, () => 'POST'));
  });

// Two frames, for anything the page would do once it has drawn.
const frames = () =>
  act(async () => {
    for (const _ of [1, 2]) await new Promise(requestAnimationFrame);
  });

it('an ordinary web page never registers as a desktop receiver', async () => {
  const page = await open({ desktop: false });

  await frames();
  expect(window.visorDesktop).toBeUndefined();
  expect(page.requests.some((path) => path.endsWith('/receiver/register'))).toBe(false);
  expect(page.service.inbox.receivers()).toEqual([]);
});

it('a signed-out desktop page never asks for the dashboard', async () => {
  const page = await open({ signedOut: true });

  await frames();
  expect(page.requests).not.toContain('/api/dashboard');
});

// The one delivery that waits for the receiver's own polling interval.
test('backend delivery imports into real PickChips without sending or replacing existing draft text and picks', async (page) => {
  await seed(page);
  expect((await page.deliverOnInterval()).ok).toBe(true);
  await waitForChips(['Page · existing.example', 'Page · imported.example']);
  expect(text()).toBe('Keep my unsent draft.');
  expect(
    document.querySelectorAll('.composer .pick-chip img[src^="data:image/png;base64,"]'),
  ).toHaveLength(2);
});

test('a capture arriving during an explicit send remains unsent after the older send completes', async (page) => {
  await seed(page);
  await send(page);
  await waitFor(() => expect(page.sends).toHaveLength(1));
  expect((await page.deliver(extensionPick('while-sending'))).ok).toBe(true);
  await waitForChips(['Page · existing.example', 'Page · while-sending.example']);
  act(() => page.completeSend());
  await waitForChips(['Page · while-sending.example']);
  expect(page.sends).toEqual([
    expect.objectContaining({
      content: expect.stringContaining('https://existing.example/'),
      images: [expect.anything()],
    }),
  ]);
  expect(page.sendBodies[0]?.includes('while-sending')).toBe(false);
}, 1);

test('retry after a lost response keeps the original body and request ID without sending a later capture', async (page) => {
  await seed(page);
  await loseSend(page);
  expect(chips()).toEqual(['Page · existing.example']);
  expect(text()).toBe('Keep my unsent draft.');
  expect((await page.deliver(extensionPick('after-failure'))).ok).toBe(true);
  await waitForChips(['Page · existing.example', 'Page · after-failure.example']);
  expect(page.sends).toHaveLength(1);
  await send(page);
  await waitFor(() => expect(page.sends).toHaveLength(2));
  expect(page.sendBodies[1]).toBe(page.sendBodies[0]);

  const [first] = page.sends;

  expect(page.sends).toEqual([
    expect.objectContaining({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      content: expect.stringContaining('https://existing.example/'),
      images: [expect.anything()],
    }),
    expect.objectContaining({
      requestId: (first as { requestId: string }).requestId,
      content: expect.stringContaining('https://existing.example/'),
      images: [expect.anything()],
    }),
  ]);
  expect(page.sendBodies.some((body) => body.includes('after-failure'))).toBe(false);
  act(() => page.completeSend());
  await waitForChips(['Page · after-failure.example']);
  expect(text()).not.toContain('Keep my unsent draft.');
}, 2);

// The Composer's own voice callback, as a finished recording calls it.
const sendVoice = (message: string) => {
  // From inside the form: happy-dom lists a form's fields, not React's key, as its own keys.
  const composer = element('.composer-wrap > .composer');
  const key = Object.keys(composer).find((name) => name.startsWith('__reactFiber$'));
  let fiber: unknown = key ? Reflect.get(composer, key) : undefined;

  const onVoice = (node: unknown) => {
    const props: unknown = node && typeof node === 'object' && Reflect.get(node, 'memoizedProps');
    const callback: unknown = props && typeof props === 'object' && Reflect.get(props, 'onVoice');

    return typeof callback === 'function' ? callback : undefined;
  };

  while (fiber && typeof fiber === 'object' && !onVoice(fiber))
    fiber = Reflect.get(fiber, 'return');

  const callback = onVoice(fiber);

  if (!callback) throw new Error('No real Composer voice callback found.');

  act(() => callback(message));
};

test('an independent Composer voice send cannot replace the immutable typed retry', async (page) => {
  await seed(page);
  await loseSend(page);
  sendVoice('Independent voice message.');
  await waitFor(() => expect(page.sends).toHaveLength(2));
  act(() => page.completeSend());
  await waitFor(() =>
    expect(element('.send-button').getAttribute('aria-label')).toBe('Send message'),
  );
  expect(text()).toBe('Keep my unsent draft.');
  expect(chips()).toEqual(['Page · existing.example']);
  expect((await page.deliver(extensionPick('after-voice'))).ok).toBe(true);
  await waitForChips(['Page · existing.example', 'Page · after-voice.example']);
  await send(page);
  await waitFor(() => expect(page.sends).toHaveLength(3));
  expect(page.sendBodies[2]).toBe(page.sendBodies[0]);

  const sends = page.sends as { content: string; images: unknown[]; requestId: string }[];

  expect(sends.map((message) => message.images.length)).toEqual([1, 0, 1]);
  expect(sends[1]?.content).toBe('Independent voice message.');
  expect(sends[2]?.requestId).toBe(sends[0]?.requestId ?? '');
  expect(sends[1]?.requestId).not.toBe(sends[0]?.requestId ?? '');
  expect(page.sendBodies[2]?.includes('after-voice')).toBe(false);
  act(() => page.completeSend());
  await waitForChips(['Page · after-voice.example']);
}, 3);

test('repeated delivery UUIDs import exactly once and unknown conversation keys import nothing', async (page) => {
  expect((await page.deliver(extensionPick('wrong'), 'fixture-internal-id')).ok).toBe(false);
  expect(chips()).toEqual([]);

  const id = crypto.randomUUID();

  expect((await page.deliver(extensionPick(), 'chat-extension', id)).ok).toBe(true);
  expect((await page.deliver(extensionPick(), 'chat-extension', id)).ok).toBe(true);
  await waitForChips(['Page · imported.example']);
});

test('a full draft rejects delivery without dropping picks and accepts after removal', async (page) => {
  for (const name of ['first', 'second', 'third', 'fourth'])
    expect((await page.deliver(extensionPick(name))).ok).toBe(true);

  expect((await page.deliver(extensionPick('fifth'))).ok).toBe(false);
  await waitForChips([
    'Page · first.example',
    'Page · second.example',
    'Page · third.example',
    'Page · fourth.example',
  ]);
  await page.user.click(element('[aria-label="Remove Page · second.example"]'));
  await waitForChips(['Page · first.example', 'Page · third.example', 'Page · fourth.example']);
  expect((await page.deliver(extensionPick('fifth'))).ok).toBe(true);
  await waitForChips([
    'Page · first.example',
    'Page · third.example',
    'Page · fourth.example',
    'Page · fifth.example',
  ]);
});

test('signout unregisters the desktop receiver and signing in restores it without losing the draft', async (page) => {
  await seed(page);
  await click(page, 'signout');
  await waitFor(() => expect(page.service.inbox.receivers()).toHaveLength(0));
  expect(chips()).toEqual(['Page · existing.example']);
  expect(text()).toBe('Keep my unsent draft.');
  await click(page, 'signin');
  await page.ready();
  expect((await page.deliver()).ok).toBe(true);
  await waitForChips(['Page · existing.example', 'Page · imported.example']);
});

test('the desktop receiver keeps its identity across Workspace and Settings routes', async (page) => {
  const receivers = page.service.inbox.receivers();

  expect((await page.deliver(extensionPick('before-settings'))).ok).toBe(true);
  await click(page, 'settings');
  await waitFor(() => {
    expect(document.querySelector('.browser-extension-settings')).not.toBeNull();
    expect(document.querySelector('.composer')).toBeNull();
  });
  expect(page.service.inbox.receivers()).toEqual(receivers);
  expect((await page.deliver(extensionPick('in-settings'))).ok).toBe(true);
  expect(titles('chat-extension')).toEqual(['before-settings', 'in-settings']);
  await click(page, 'workspace');
  await waitForChips(['Page · before-settings.example', 'Page · in-settings.example']);
  expect(page.service.inbox.receivers()).toEqual(receivers);
  expect(page.requests.filter((path) => path.endsWith('/receiver/unregister'))).toEqual([]);
  expect((await page.deliver(extensionPick('after-settings'))).ok).toBe(true);
  await waitForChips([
    'Page · before-settings.example',
    'Page · in-settings.example',
    'Page · after-settings.example',
  ]);
});

test('delivery stays with its selected conversation when the desktop navigates', async (page) => {
  expect((await page.deliver(extensionPick('old'))).ok).toBe(true);
  await click(page, 'navigate');
  await waitForChips([]);
  expect((await page.deliver(extensionPick('background'))).ok).toBe(true);
  expect(chips()).toEqual([]);
  expect((await page.deliver(extensionPick('next'), 'chat-next')).ok).toBe(true);
  await waitForChips(['Page · next.example']);
  expect(titles('chat-extension')).toEqual(['old', 'background']);
});

test('receiver labels follow the current conversation', async (page) => {
  expect(page.service.inbox.receivers().map(({ name }) => name)).toEqual(['Fixture Visor']);
  await act(() => page.router.navigate({ to: '/chat/$key', params: { key: extensionTicket.key } }));
  await waitFor(() =>
    expect(page.service.inbox.receivers()[0]?.name).toBe('Extension draft fixture · Fixture Visor'),
  );
});
