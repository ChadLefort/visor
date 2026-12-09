import { expect, mock, test } from 'bun:test';

import { createIssueReconciler } from './reconcile';

const TTL_MS = 5 * 60_000;
const JIRA_CLOUD_LIMIT = 50;

test('remembers numeric issue IDs and returns only written IDs within the TTL window', async () => {
  let clock = 1000;
  const reconciler = createIssueReconciler(() => clock);
  const resolve = mock(async () => ({}));

  reconciler.remember({ id: '10042', key: 'PROJ-1' });
  reconciler.remember({ id: 10_043, key: 'PROJ-2' });
  reconciler.remember({ id: '10044', key: 'PROJ-3' });
  reconciler.markWritten('PROJ-1');
  clock += 1000;
  reconciler.markWritten('PROJ-2');

  expect(await reconciler.ids(resolve)).toEqual([10_042, 10_043]);
  expect(resolve).not.toHaveBeenCalled();

  clock = 1000 + TTL_MS;
  expect(await reconciler.ids(resolve)).toEqual([10_043]);

  clock += 1000;
  expect(await reconciler.ids(resolve)).toEqual([]);
});

test('keeps a known numeric id when a later payload omits it, and skips re-fetching issues seen without one', async () => {
  const reconciler = createIssueReconciler();
  const resolve = mock(async () => ({}));

  reconciler.remember({ id: '10001', key: 'PROJ-1' });
  reconciler.remember({ key: 'PROJ-1' });
  reconciler.remember({ key: 'PROJ-2' });
  reconciler.markWritten('PROJ-1');
  reconciler.markWritten('PROJ-2');

  expect(await reconciler.ids(resolve)).toEqual([10_001]);
  expect(resolve).not.toHaveBeenCalled();
});

test('caps reconcileIssues at Jira Cloud’s limit, keeping the most recently written issues', async () => {
  const reconciler = createIssueReconciler();

  for (let index = 1; index <= JIRA_CLOUD_LIMIT + 5; index += 1) {
    reconciler.remember({ id: String(index), key: `PROJ-${index}` });
    reconciler.markWritten(`PROJ-${index}`);
  }

  reconciler.markWritten('PROJ-1');

  const ids = await reconciler.ids(async () => ({}));

  expect(ids).toHaveLength(JIRA_CLOUD_LIMIT);
  expect(ids[0]).toBe(7);
  expect(ids.at(-1)).toBe(1);
});

test('lazily resolves written keys unseen since startup, and preserves them when aborted', async () => {
  const reconciler = createIssueReconciler();
  const abort = new AbortController();

  reconciler.markWritten('PROJ-9');
  reconciler.markWritten('PROJ-10');

  await expect(
    reconciler.ids(async () => {
      abort.abort();
      throw new Error('aborted');
    }, abort.signal),
  ).rejects.toThrow();

  const resolve = mock(async (key: string) => {
    if (key === 'PROJ-10') throw new Error('temporary failure');

    return { id: '9009', key };
  });

  expect(await reconciler.ids(resolve)).toEqual([9009]);
  expect(resolve).toHaveBeenCalledTimes(2);

  resolve.mockClear();
  expect(await reconciler.ids(resolve)).toEqual([9009]);
  expect(resolve).not.toHaveBeenCalled();
});
