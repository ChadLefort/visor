import { expect, test } from 'bun:test';

import { PANE_LINK_PATH } from '@visor/shared/browser-pane-relay';
import { LINK_INSTANCE_HEADER } from '@visor/shared/link';

import { linkedState, LOCAL, REMOTE } from './link-state.fixture';
import { PaneRefusedError, paneRequest } from './pane';

const PARTITION = 'persist:visor-linked-0123456789abcdef-0123456789abcdef';

const browser = {
  id: 'tab-1',
  url: 'https://example.com/',
  tabs: [{ id: 'tab-1', url: 'https://example.com/', title: 'Example' }],
  active: 'tab-1',
  partition: PARTITION,
};

const refusedWith = (value: unknown, status = 409) =>
  linkedState(() => Response.json(value, { status }));

test('only a current member is asked, signed and never redirected', async () => {
  const f = linkedState(() => Response.json({ browser, screen: 'T1' }));

  for (const origin of [LOCAL, 'https://unlinked.example', 'https://remote.example/path'])
    await expect(paneRequest(f.state, origin, 'open', { conversation: '7' })).rejects.toThrow(
      'currently linked',
    );

  expect(f.requests).toEqual([]);
  expect(await paneRequest(f.state, REMOTE, 'open', { conversation: '7' })).toEqual({
    browser,
    screen: 'T1',
  });
  expect(f.requests[0]).toMatchObject({
    url: `${REMOTE}${PANE_LINK_PATH}/open`,
    init: {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${f.key}`, [LINK_INSTANCE_HEADER]: LOCAL },
    },
  });
});

test('a request the contract turns down never leaves', async () => {
  const f = linkedState(() => Response.json({ text: 'page' }));

  await expect(
    paneRequest(f.state, REMOTE, 'snapshot', { conversation: '7', screen: 'a/b' }),
  ).rejects.toMatchObject({ issues: [expect.objectContaining({ path: ['screen'] })] });
  expect(f.requests).toEqual([]);

  // The same call for a screen the contract allows goes out.
  expect(
    await paneRequest(f.state, REMOTE, 'snapshot', { conversation: '7', screen: 'T1' }),
  ).toEqual({ text: 'page' });
  expect(f.requests).toHaveLength(1);
});

test('a reply past its limit, or not in its shape, is refused', async () => {
  const over = linkedState(() =>
    Response.json({ pages: [{ screen: 'T1', url: `https://example.com/${'x'.repeat(300_000)}` }] }),
  );

  await expect(paneRequest(over.state, REMOTE, 'list', { conversation: '7' })).rejects.toThrow(
    'couldn’t read',
  );

  const malformed = linkedState(() => Response.json({ pages: [{ screen: 'page:T1', url: '' }] }));

  await expect(paneRequest(malformed.state, REMOTE, 'list', { conversation: '7' })).rejects.toThrow(
    'couldn’t read',
  );
});

test('a member removed while the call is out never gets its reply used', async () => {
  const f = linkedState(() => Response.json({ pages: [] }));

  f.response.before = () => {
    if (f.state.config) f.state.config.group.members = [];
  };

  await expect(paneRequest(f.state, REMOTE, 'list', { conversation: '7' })).rejects.toThrow(
    'changed',
  );
});

test.each([
  { code: 'off' },
  { code: 'pane-missing' },
  { code: 'not-found' },
  { code: 'failed' },
  { code: 'refused', reason: 'secret' },
  { code: 'refused', reason: 'address' },
] as const)('the refusal $code $reason comes back as itself', async (refusal) => {
  const f = refusedWith(refusal);
  const failure = paneRequest(f.state, REMOTE, 'list', { conversation: '7' });

  await expect(failure).rejects.toBeInstanceOf(PaneRefusedError);
  await expect(failure).rejects.toMatchObject({ refusal });
});

test('anything else that fails is a plain failure, whatever it says', async () => {
  for (const f of [
    refusedWith({ code: 'unknown' }),
    refusedWith({ code: 'refused', reason: 'because' }),
    refusedWith({ code: 'refused' }),
    refusedWith({ error: 'x'.repeat(4096) }, 500),
    linkedState(() => new Response('not JSON', { status: 502 })),
  ])
    await expect(paneRequest(f.state, REMOTE, 'list', { conversation: '7' })).rejects.toMatchObject(
      { refusal: { code: 'failed' } },
    );
});
