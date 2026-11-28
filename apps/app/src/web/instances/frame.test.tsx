import { afterEach, expect, it, mock } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { WithRouter } from '~/web/router/test-router.fixture';

import {
  framedInsets,
  heardFrom,
  insetsMessage,
  insetsRequest,
  measureInsets,
  resumeInstance,
  showInstance,
  switchPage,
  switchRequest,
} from './frame';
import { InstanceFrame } from './InstanceFrame';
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

// The server's answer to the check right before switching.
const answer = (online: boolean) => {
  globalThis.fetch = (async () => Response.json({ online })) as unknown as typeof fetch;
};

afterEach(() => {
  showInstance(null);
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
  // Switching back to the Mac later waits for a new answer, so a Mac asleep by then falls back.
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

it('leaves the installed app for an instance on another site, which would refuse its frame', async () => {
  const stub = stubWindow(true);

  globalThis.fetch = (async (path) =>
    String(path).startsWith('/api/instances/status')
      ? Response.json({ online: true })
      : Response.json({
          url: `${local}/api/auth/linked?claim=abc`,
          from: stub.location.origin,
        })) as typeof fetch;

  // Two `.local` names are two sites, as two subdomains of one domain aren't.
  expect(await switchInstance(local)).toBe(true);
  expect(stub.location.assign).toHaveBeenCalledWith(`${local}/api/auth/linked?claim=abc`);
  expect(render()).toBe('');

  stub.location.origin = 'https://visor-tower.local:3141';
  await switchInstance(local);
  expect(stub.location.assign).toHaveBeenCalledTimes(2);
  expect(render()).toBe('');

  // The same address on another port is the same site.
  stub.location.origin = 'https://10.0.1.20:3141';
  await switchInstance('https://10.0.1.20:3142');
  expect(render()).toContain('<iframe src="https://10.0.1.20:3142/"');
});

const cake = 'https://visor-cake.local.home.example';
const m3 = 'https://visor-mac-m3.local.home.example';
const m1 = 'https://visor-mac-m1.local:3141';

// Every instance answers, and signs the owner in for the one the group knows by `from`.
const signsInFrom = (from: string) => {
  globalThis.fetch = (async (path, init) =>
    String(path).startsWith('/api/instances/status')
      ? Response.json({ online: true })
      : Response.json({
          url: `${(JSON.parse(String(init?.body)) as { url: string }).url}/api/auth/linked?claim=abc`,
          from,
        })) as typeof fetch;
};

for (const [where, installed] of [
  ['the installed app', true],
  ['a browser tab', false],
] as const) {
  it(`frames an instance beside it on the proxy domain in ${where}, and leaves between a proxy and a .local name`, async () => {
    const stub = stubWindow(installed);

    stub.location.origin = cake;
    signsInFrom(cake);
    await switchInstance(m3);
    expect(render()).toContain(`<iframe src="${m3}/api/auth/linked?claim=abc"`);
    expect(stub.location.assign).not.toHaveBeenCalled();

    await switchInstance(m1);
    expect(stub.location.assign).toHaveBeenCalledWith(`${m1}/api/auth/linked?claim=abc`);

    showInstance(null);
    stub.location.origin = m1;
    signsInFrom(m1);
    await switchInstance(cake);
    expect(stub.location.assign).toHaveBeenLastCalledWith(`${cake}/api/auth/linked?claim=abc`);
    expect(render()).toBe('');
  });

  it(`leaves ${where} from a proxy address the group does not know this instance by, which the others would not let frame them`, async () => {
    const stub = stubWindow(installed);

    stub.location.origin = cake;
    signsInFrom('https://visor-cake.local:3141');
    await switchInstance(m3);

    expect(stub.location.assign).toHaveBeenCalledWith(`${m3}/api/auth/linked?claim=abc`);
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

  // The app around it checks, so the framed page doesn't hold the switch up with its own.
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
    if (String(path).startsWith('/api/instances/status')) return Response.json({ online: true });

    bodies.push(JSON.parse(String(init?.body)));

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

  expect(await switchInstance(tower, '/development/PROJ-123')).toBe(true);
  expect(stub.location.assign).toHaveBeenCalledWith('/development/PROJ-123');
});

it('reads only switch requests', () => {
  expect(switchPage({ next: '/chat/chat-1' })).toBe('/chat/chat-1');

  for (const next of [
    '//evil',
    '/\\\\evil',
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
  expect(framedInsets({ type: 'visor:frame-insets', insets: { ...insets, top: NaN } })).toBe(
    undefined,
  );
  expect(framedInsets({ type: 'other', insets })).toBeUndefined();
  expect(insetsRequest({ type: 'visor:frame-insets' })).toBe(false);
});
