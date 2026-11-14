import { expect, it, mock } from 'bun:test';

import { FrameRequestError } from './api';
import { pairCodeFrom, pairFromLocation } from './pairing';

const CODE = 'abcdefghijklmnop-0123';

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

it('reads a valid setup code from the fragment', () => {
  expect(pairCodeFrom(`#pair=${CODE}`)).toBe(CODE);
  expect(pairCodeFrom('#pair=short')).toBeUndefined();
  expect(pairCodeFrom('')).toBeUndefined();
});

it('drops the code from the address before pairing, and pairs once', async () => {
  const { location, history, replaced } = page(`#pair=${CODE}`);
  const pair = mock((code: string) => Promise.resolve(code));

  expect(await pairFromLocation({ location, history, pair })).toBe('paired');
  expect(replaced).toEqual(['/frame/']);
  expect(pair.mock.calls).toEqual([[CODE]]);
});

it('tries again while Visor is unreachable or restarting, and stops when it refuses the code', async () => {
  const { location, history } = page(`#pair=${CODE}`);
  const answers = [new FrameRequestError(undefined), new FrameRequestError(503), undefined];
  const waits: number[] = [];

  const pair = mock(() => {
    const answer = answers.shift();

    return answer ? Promise.reject(answer) : Promise.resolve();
  });

  expect(
    await pairFromLocation({
      location,
      history,
      pair,
      wait: (ms) => Promise.resolve(void waits.push(ms)),
    }),
  ).toBe('paired');
  expect(pair).toHaveBeenCalledTimes(3);
  expect(waits).toHaveLength(2);

  const refused = mock(() => Promise.reject(new FrameRequestError(400)));

  expect(await pairFromLocation({ ...page(`#pair=${CODE}`), pair: refused })).toBe('failed');
  expect(refused).toHaveBeenCalledTimes(1);
});

it('does nothing without a code, and fails a malformed one without sending it', async () => {
  const none = page('');
  const pair = mock(() => Promise.resolve());

  expect(await pairFromLocation({ ...none, pair })).toBe('none');
  expect(none.replaced).toEqual([]);

  const bad = page('#pair=x');

  expect(await pairFromLocation({ ...bad, pair })).toBe('failed');
  expect(bad.replaced).toEqual(['/frame/']);
  expect(pair).not.toHaveBeenCalled();
});
