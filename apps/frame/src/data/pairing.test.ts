import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { pairFromLocation } from './pairing';

const CODE = 'abcdefghijklmnop-0123';

const realFetch = globalThis.fetch;

const realPage = (['location', 'history'] as const).map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);

const sent: unknown[] = [];

const answer = (...responses: (Response | Error)[]) => {
  globalThis.fetch = Object.assign(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(typeof init?.body === 'string' ? init.body : ''));

      const next = responses.shift() ?? Response.json({ ok: true });

      if (next instanceof Error) throw next;

      return next;
    },
    { preconnect: realFetch.preconnect },
  );
};

const waitAtOnce = () =>
  spyOn(globalThis, 'setTimeout').mockImplementation(((handler: () => void) => {
    handler();

    return 0;
  }) as unknown as typeof setTimeout);

afterEach(() => {
  globalThis.fetch = realFetch;
  sent.length = 0;
  mock.restore();

  for (const [name, descriptor] of realPage) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

// oxlint-disable-next-line visor/comments -- Bun's test runtime has no location or history
// The frame's page, opened at the given address hash; Bun's test runtime has none of its own.
const page = (hash: string) => {
  const replaced: string[] = [];

  Object.defineProperty(globalThis, 'location', {
    value: { hash, pathname: '/frame/', search: '' },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'history', {
    value: {
      replaceState: (_state: unknown, _title: string, url?: string | URL | null) =>
        replaced.push(String(url)),
    },
    configurable: true,
  });

  return replaced;
};

it('drops the code from the address before pairing, and pairs once', async () => {
  const replaced = page(`#pair=${CODE}`);

  answer();

  expect(await pairFromLocation()).toBe('paired');
  expect(replaced).toEqual(['/frame/']);
  expect(sent).toEqual([{ code: CODE }]);
});

it('tries again while Visor is unreachable or restarting, and stops when it refuses the code', async () => {
  const waits = waitAtOnce();

  answer(new TypeError('offline'), Response.json({ error: 'Restarting' }, { status: 503 }));

  page(`#pair=${CODE}`);

  expect(await pairFromLocation()).toBe('paired');
  expect(sent).toHaveLength(3);
  expect(waits).toHaveBeenCalledTimes(2);

  sent.length = 0;
  answer(Response.json({ error: 'Unknown code' }, { status: 400 }));

  page(`#pair=${CODE}`);

  expect(await pairFromLocation()).toBe('failed');
  expect(sent).toHaveLength(1);
});

it('does nothing without a code, and fails a malformed one without sending it', async () => {
  const none = page('');

  answer();

  expect(await pairFromLocation()).toBe('none');
  expect(none).toEqual([]);

  for (const hash of ['#pair=x', '#pair=short']) {
    const bad = page(hash);

    expect(await pairFromLocation()).toBe('failed');
    expect(bad).toEqual(['/frame/']);
  }

  expect(sent).toEqual([]);
});
