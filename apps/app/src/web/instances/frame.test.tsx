import { afterEach, expect, it, mock } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RECOVERY_KEY } from '@visor/shared/link/instances';
import { clearPersistedStores } from '@visor/ui/state/persisted';
import { renderToStaticMarkup } from 'react-dom/server';

import { WithRouter } from '~/web/router/test-router.fixture';

import {
  activeMessage,
  displayedFrameUrl,
  dropInstance,
  framedActive,
  framedInsets,
  framedNavigate,
  hasWarmFrame,
  heardFrom,
  insetsMessage,
  insetsRequest,
  insetsRequestNavigates,
  measureInsets,
  navigateMessage,
  resumeInstance,
  showInstance,
  switchPage,
  switchRequest,
  useFramedState,
} from './frame';
import { InstanceFrame } from './InstanceFrame';
import { rememberInstancePage } from './recovery';
import { switchInstance } from './useInstances';

const tower = 'https://visor-tower.example.com';
const mac = 'https://pi-mac.example.com';
const local = 'https://visor-mac.local:3141';
const page = globalThis as { window?: unknown };

type Stub = { location: { origin: string; assign: (url: string) => void }; parent?: unknown };

const stubWindow = (installed: boolean) => {
  const stub: Stub & Record<string, unknown> = {
    location: { origin: tower, assign: mock() },
    matchMedia: () => ({ matches: installed }),
  };

  stub.parent = stub;
  page.window = stub;

  return stub;
};

const render = () =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <WithRouter>
        <InstanceFrame />
      </WithRouter>
    </QueryClientProvider>,
  );

const realFetch = globalThis.fetch;

const answer = (online: boolean) => {
  globalThis.fetch = (async () => Response.json({ online })) as unknown as typeof fetch;
};

afterEach(() => {
  showInstance(null);
  dropInstance(mac);
  dropInstance(tower);
  dropInstance(local);
  clearPersistedStores([RECOVERY_KEY]);
  delete page.window;
  globalThis.fetch = realFetch;
});

it('shows another instance inside the installed app and comes back to its own', async () => {
  answer(true);

  const stub = stubWindow(true);

  await switchInstance(mac);
  expect(render()).toContain(`<iframe src="${mac}/" title="pi-mac.example.com"`);
  expect(stub.location.assign).not.toHaveBeenCalled();

  await switchInstance(tower);
  expect(render()).toBe('');
});

it('keeps recovery controls when an instance switched to does not answer', async () => {
  answer(true);

  stubWindow(true);

  const timers: (() => void)[] = [];
  const clock = globalThis as { setTimeout: unknown };
  const realTimeout = clock.setTimeout;

  clock.setTimeout = (run: () => void) => timers.push(run);
  await switchInstance('https://pi-offline.example.com');
  clock.setTimeout = realTimeout;

  expect(render()).toContain('<iframe src="https://pi-offline.example.com/"');
  timers[0]?.();
  expect(render()).toContain('is not responding');
  expect(render()).toContain('Retry this instance');
});

it("opens a notice's page in the instance already shown", () => {
  stubWindow(true);

  showInstance(mac);
  expect(render()).toContain(`<iframe src="${mac}/"`);

  showInstance(mac, '/chat/chat-1');
  expect(render()).toContain(`<iframe src="${mac}/chat/chat-1"`);
});

it('keeps an unanswered destination and ignores obsolete attempt timers', () => {
  stubWindow(true);

  const timers: (() => void)[] = [];
  const clock = globalThis as { setTimeout: unknown };
  const realTimeout = clock.setTimeout;

  clock.setTimeout = (run: () => void) => timers.push(run);
  resumeInstance(mac, '/chat/chat-1');
  heardFrom(mac);
  resumeInstance(tower, '/chat/chat-2');
  clock.setTimeout = realTimeout;

  expect(render()).toContain(`<iframe src="${tower}/chat/chat-2"`);
  timers[1]?.();
  expect(render()).toContain('Retry this instance');
  expect(render()).toContain(`${tower}/chat/chat-2`);

  showInstance(mac, '/chat/chat-1');
  timers[0]?.();
  expect(render()).toContain(`<iframe src="${mac}/chat/chat-1"`);
  clock.setTimeout = (run: () => void) => timers.push(run);
  resumeInstance(mac, '/chat/chat-1');
  clock.setTimeout = realTimeout;
  timers[2]?.();
  expect(render()).toContain('Retry this instance');
  expect(render()).toContain(`${mac}/chat/chat-1`);
});

it("takes a browser tab to an instance that didn't sign the owner in, which may refuse its frame", async () => {
  answer(true);

  const stub = stubWindow(false);

  await switchInstance(mac);
  expect(stub.location.assign).toHaveBeenCalledWith(`${mac}/`);
  expect(render()).toBe('');
});

const requestUrl = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const requestBody = (init?: RequestInit) => (typeof init?.body === 'string' ? init.body : '');

it('leaves the installed app for an instance on another site, which would refuse its frame', async () => {
  const stub = stubWindow(true);

  globalThis.fetch = (async (path) =>
    requestUrl(path).startsWith('/api/instances/status')
      ? Response.json({ online: true })
      : Response.json({
          url: `${local}/api/auth/linked?claim=abc`,
          from: stub.location.origin,
        })) as typeof fetch;

  expect(await switchInstance(local)).toBe(true);
  expect(stub.location.assign).toHaveBeenCalledWith(`${local}/api/auth/linked?claim=abc`);
  expect(render()).toBe('');

  stub.location.origin = 'https://visor-tower.local:3141';
  await switchInstance(local);
  expect(stub.location.assign).toHaveBeenCalledTimes(2);
  expect(render()).toBe('');

  stub.location.origin = 'https://10.0.1.20:3141';
  await switchInstance('https://10.0.1.20:3142');
  expect(render()).toContain('<iframe src="https://10.0.1.20:3142/"');
});

const studio = 'https://visor-studio.local.home.example';
const lab = 'https://visor-lab.local.home.example';
const den = 'https://visor-den.local:3141';

const signsInFrom = (from: string) => {
  globalThis.fetch = (async (path, init) =>
    requestUrl(path).startsWith('/api/instances/status')
      ? Response.json({ online: true })
      : Response.json({
          url: `${(JSON.parse(requestBody(init)) as { url: string }).url}/api/auth/linked?claim=abc`,
          from,
        })) as typeof fetch;
};

for (const [where, installed] of [
  ['the installed app', true],
  ['a browser tab', false],
] as const) {
  it(`frames an instance beside it on the proxy domain in ${where}, and leaves between a proxy and a .local name`, async () => {
    const stub = stubWindow(installed);

    stub.location.origin = studio;
    signsInFrom(studio);
    await switchInstance(lab);
    expect(render()).toContain(`<iframe src="${lab}/api/auth/linked?claim=abc"`);
    expect(stub.location.assign).not.toHaveBeenCalled();

    await switchInstance(den);
    expect(stub.location.assign).toHaveBeenCalledWith(`${den}/api/auth/linked?claim=abc`);

    showInstance(null);
    stub.location.origin = den;
    signsInFrom(den);
    await switchInstance(studio);
    expect(stub.location.assign).toHaveBeenLastCalledWith(`${studio}/api/auth/linked?claim=abc`);
    expect(render()).toBe('');
  });

  it(`leaves ${where} from a proxy address the group does not know this instance by, which the others would not let frame them`, async () => {
    const stub = stubWindow(installed);

    stub.location.origin = studio;
    signsInFrom('https://visor-studio.local:3141');
    await switchInstance(lab);

    expect(stub.location.assign).toHaveBeenCalledWith(`${lab}/api/auth/linked?claim=abc`);
    expect(render()).toBe('');
  });
}

it("stays put when the instance doesn't answer right before switching", async () => {
  const stub = stubWindow(false);

  answer(false);
  expect(await switchInstance(mac)).toBe(false);
  expect(stub.location.assign).not.toHaveBeenCalled();
});

it('asks the app it is shown in to do the switching', async () => {
  answer(true);

  const stub = stubWindow(true);
  const postMessage = mock();

  stub.parent = { postMessage };
  await switchInstance(tower);
  expect(postMessage).toHaveBeenCalledWith(
    { type: 'visor:switch-instance', url: tower, next: '/' },
    '*',
  );

  answer(false);
  await switchInstance(mac, '/chat/chat-1');
  expect(postMessage).toHaveBeenCalledWith(
    { type: 'visor:switch-instance', url: mac, next: '/chat/chat-1' },
    '*',
  );
  expect(stub.location.assign).not.toHaveBeenCalled();
});

it('signs a browser tab in to the remote conversation and shows it inside the tab', async () => {
  const stub = stubWindow(false);
  const bodies: unknown[] = [];

  globalThis.fetch = (async (path, init) => {
    if (requestUrl(path).startsWith('/api/instances/status')) {
      return Response.json({ online: true });
    }

    bodies.push(JSON.parse(requestBody(init)));

    return Response.json({
      url: `${mac}/api/auth/linked?claim=abc&next=%2Fchat%2Fchat-1`,
      from: tower,
    });
  }) as typeof fetch;

  expect(await switchInstance(mac, '/chat/chat-1')).toBe(true);
  expect(bodies).toEqual([{ url: mac, next: '/chat/chat-1' }]);
  expect(render()).toContain(
    `<iframe src="${mac}/api/auth/linked?claim=abc&amp;next=%2Fchat%2Fchat-1"`,
  );
  expect(stub.location.assign).not.toHaveBeenCalled();
});

it('preserves the requested local conversation when returning from a phone frame', async () => {
  const stub = stubWindow(true);

  expect(await switchInstance(tower, '/work/PROJ-123')).toBe(true);
  expect(stub.location.assign).toHaveBeenCalledWith('/work/PROJ-123');
});

it('reads only switch requests', () => {
  expect(switchPage({ next: '/chat/chat-1' })).toBe('/chat/chat-1');

  for (const next of [
    '//evil',
    String.raw`/\\evil`,
    'https://evil.example',
    '/%2f%2fevil',
    '/chat/../api/auth/sign-out',
  ]) {
    expect(switchPage({ next })).toBe('/');
  }

  expect(switchRequest({ type: 'visor:switch-instance', url: tower })).toBe(tower);
  expect(switchRequest({ type: 'other', url: tower })).toBeUndefined();
  expect(switchRequest({ type: 'visor:switch-instance', url: 1 })).toBeUndefined();
  expect(switchRequest('visor:switch-instance')).toBeUndefined();
});

it("hands the app's insets to the instance it frames", () => {
  const style = {
    paddingTop: '62px',
    paddingRight: '0px',
    paddingBottom: '34px',
    paddingLeft: '0px',
  };

  const measuring = globalThis as { getComputedStyle?: unknown };

  measuring.getComputedStyle = () => style;

  const insets = measureInsets({} as Element);

  delete measuring.getComputedStyle;
  expect(insets).toEqual({ top: 62, right: 0, bottom: 34, left: 0 });
  expect(framedInsets(insetsMessage(insets))).toEqual(insets);
  expect(insetsRequest({ type: 'visor:ask-frame-insets' })).toBe(true);
});

it('reads only whole insets', () => {
  const insets = { top: 62, right: 0, bottom: 34, left: 0 };

  expect(framedInsets({ type: 'visor:frame-insets', insets: { ...insets, left: '0' } })).toBe(
    undefined,
  );
  expect(framedInsets({ type: 'visor:frame-insets', insets: { top: 62 } })).toBeUndefined();
  expect(framedInsets({ type: 'visor:frame-insets', insets: { ...insets, top: Number.NaN } })).toBe(
    undefined,
  );
  expect(framedInsets({ type: 'other', insets })).toBeUndefined();
  expect(insetsRequest({ type: 'visor:frame-insets' })).toBe(false);
});

it('keeps ready frames warm across switches and skips network calls when returning to them', async () => {
  stubWindow(true);

  let calls = 0;

  globalThis.fetch = (async () => {
    calls += 1;

    return Response.json({ url: `${mac}/api/auth/linked?claim=abc`, from: tower });
  }) as unknown as typeof fetch;

  expect(await switchInstance(mac)).toBe(true);
  expect(calls).toBe(1);
  heardFrom(mac, true);
  expect(hasWarmFrame(mac)).toBe(true);

  await switchInstance(tower);
  expect(hasWarmFrame(mac)).toBe(true);
  expect(render()).toContain(`<iframe src="${mac}/api/auth/linked?claim=abc"`);
  expect(render()).not.toContain('data-visible');

  expect(await switchInstance(mac)).toBe(true);
  expect(calls).toBe(1);
  expect(render()).toContain('data-visible');

  expect(await switchInstance(mac, '/chat/chat-9')).toBe(true);
  expect(calls).toBe(1);
  expect(render()).toContain(`<iframe src="${mac}/api/auth/linked?claim=abc"`);

  let pendingPage: string | undefined;

  const Probe = () => {
    pendingPage = useFramedState().frames[mac]?.pendingNavigation?.page;

    return null;
  };

  renderToStaticMarkup(<Probe />);
  expect(pendingPage).toBe('/chat/chat-9');
});

it('cancels an in-flight cold switch when returning home or jumping to a warm frame', async () => {
  stubWindow(true);

  const studio = 'https://studio.example.com';
  let release!: (response: Response) => void;

  globalThis.fetch = (async () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    })) as unknown as typeof fetch;

  resumeInstance(mac, '/chat/mac-1');
  heardFrom(mac, true);

  const slow = switchInstance(studio);

  await switchInstance(tower);
  release(Response.json({ url: `${studio}/api/auth/linked?claim=slow`, from: tower }));
  expect(await slow).toBe(true);
  expect(render()).not.toContain(studio);

  const slowAgain = switchInstance(studio);

  await switchInstance(mac, '/chat/mac-2');
  release(Response.json({ url: `${studio}/api/auth/linked?claim=slow2`, from: tower }));
  expect(await slowAgain).toBe(true);
  expect(render()).not.toContain(studio);
  expect(render()).toContain('data-visible');
});

it('keeps a warm frame visible while a cold peer loads behind it', () => {
  stubWindow(true);

  const studio = 'https://studio.example.com';

  resumeInstance(mac, '/chat/mac-1');
  heardFrom(mac, true);
  resumeInstance(studio, '/chat/studio-1', { cover: false });

  expect(
    displayedFrameUrl({
      active: studio,
      previous: mac,
      mounted: [mac, studio],
      recent: [mac, studio],
      frames: {
        [mac]: {
          url: mac,
          src: '/chat/mac-1',
          page: '/chat/mac-1',
          opened: 1,
          state: 'ready',
          navigates: true,
          cover: false,
        },
        [studio]: {
          url: studio,
          src: '/chat/studio-1',
          page: '/chat/studio-1',
          opened: 2,
          state: 'loading',
          navigates: false,
          cover: false,
        },
      },
      opened: 2,
    }),
  ).toBe(mac);

  const markup = render();

  expect(markup).toContain(`data-visible="true"`);
  expect(markup).toContain(`<iframe src="${mac}/chat/mac-1"`);
  expect(markup).toContain(`<iframe src="${studio}/chat/studio-1"`);

  heardFrom(studio, true);
  expect(render()).toContain(`data-visible="true"`);
  dropInstance(studio);
});

it('strips query strings from remembered pages for linked sign-in and does not poison cross-site switches', async () => {
  const assigned: string[] = [];
  const stub = stubWindow(false);

  stub.location.assign = (url: string) => assigned.push(url);
  rememberInstancePage(mac, '/work/PROJ-7?tab=diff');

  const sent: unknown[] = [];

  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      url: string;
      next?: string;
    };

    sent.push(body);

    return Response.json({
      url: `${body.url}/api/auth/linked?claim=abc${body.next ? `&next=${encodeURIComponent(body.next)}` : ''}`,
      from: tower,
    });
  }) as unknown as typeof fetch;

  expect(await switchInstance(mac)).toBe(true);
  expect(sent[0]).toEqual({ url: mac, next: '/work/PROJ-7' });

  expect(await switchInstance(local, '/chat/deep-1')).toBe(true);
  expect(await switchInstance(local)).toBe(true);
  expect(sent.slice(1)).toEqual([{ url: local, next: '/chat/deep-1' }, { url: local }]);
  expect(assigned).toEqual([
    `${local}/api/auth/linked?claim=abc&next=%2Fchat%2Fdeep-1`,
    `${local}/api/auth/linked?claim=abc`,
  ]);
});

it('stops after one roundtrip when linked sign-in succeeds or reports the peer unreachable', async () => {
  stubWindow(false);

  const paths: string[] = [];

  globalThis.fetch = (async (input) => {
    paths.push(requestUrl(input));

    return Response.json({ url: `${mac}/api/auth/linked?claim=abc`, from: tower });
  }) as typeof fetch;

  expect(await switchInstance(mac)).toBe(true);
  expect(paths).toEqual(['/api/link/sign-in']);

  dropInstance(mac);
  showInstance(null);
  paths.length = 0;
  globalThis.fetch = (async (input) => {
    paths.push(requestUrl(input));

    return Response.json({ error: 'Offline' }, { status: 503 });
  }) as typeof fetch;

  expect(await switchInstance(mac)).toBe(false);
  expect(paths).toEqual(['/api/link/sign-in']);
});

it('reads warm frame lifecycle and navigation messages safely', () => {
  expect(insetsRequestNavigates({ type: 'visor:ask-frame-insets', navigates: true })).toBe(true);
  expect(insetsRequestNavigates({ type: 'visor:ask-frame-insets' })).toBe(false);
  expect(framedActive(activeMessage(false))).toBe(false);
  expect(framedActive(activeMessage(true))).toBe(true);
  expect(framedActive({ type: 'visor:frame-active', active: 'yes' })).toBeUndefined();
  expect(framedNavigate(navigateMessage('/chat/chat-1'))).toBe('/chat/chat-1');
  expect(framedNavigate({ type: 'visor:frame-navigate', page: '//evil' })).toBeUndefined();
});
