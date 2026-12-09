import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { pairFromLocation } from './pairing';

const CODE = 'abcdefghijklmnop-0123';

const realFetch = globalThis.fetch;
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
});

const page = (hash: string) => {
  const replaced: string[] = [];

  return {
    location: { hash, pathname: '/frame/', search: '' },
    history: {
      replaceState: (_state: unknown, _title: string, url?: string | URL | null) =>
        replaced.push(String(url)),
    },
    replaced,
  };
};

it('drops the code from the address before pairing, and pairs once', async () => {
  const { location, history, replaced } = page(`#pair=${CODE}`);

  answer();

  expect(await pairFromLocation({ location, history })).toBe('paired');
  expect(replaced).toEqual(['/frame/']);
  expect(sent).toEqual([{ code: CODE }]);
});

it('tries again while Visor is unreachable or restarting, and stops when it refuses the code', async () => {
  const waits = waitAtOnce();

  answer(new TypeError('offline'), Response.json({ error: 'Restarting' }, { status: 503 }));

  expect(await pairFromLocation(page(`#pair=${CODE}`))).toBe('paired');
  expect(sent).toHaveLength(3);
  expect(waits).toHaveBeenCalledTimes(2);

  sent.length = 0;
  answer(Response.json({ error: 'Unknown code' }, { status: 400 }));

  expect(await pairFromLocation(page(`#pair=${CODE}`))).toBe('failed');
  expect(sent).toHaveLength(1);
});

it('does nothing without a code, and fails a malformed one without sending it', async () => {
  const none = page('');

  answer();

  expect(await pairFromLocation(none)).toBe('none');
  expect(none.replaced).toEqual([]);

  for (const hash of ['#pair=x', '#pair=short']) {
    const bad = page(hash);

    expect(await pairFromLocation(bad)).toBe('failed');
    expect(bad.replaced).toEqual(['/frame/']);
  }

  expect(sent).toEqual([]);
});
