import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import { adoptOpenedPages, chromePages, disposeChromeContext, openChromePage } from './context';
import { fakeApi, fakeChrome, owner, stopFakeChromes } from './context.fixture';

afterEach(stopFakeChromes);

test('a primary and its subagent opening at once share one private context', async () => {
  const chrome = fakeChrome();
  const { api, doc } = fakeApi();

  const pages = await Promise.all([
    openChromePage(api, chrome.endpoint, 'http://localhost:3000/', BACKGROUND_CONTEXT),
    openChromePage(api, chrome.endpoint, 'http://localhost:3000/a', BACKGROUND_CONTEXT),
  ]);

  const contextId = doc.context?.contextId;

  expect(doc.context?.pageIds.toSorted()).toEqual(pages.toSorted());
  expect([...chrome.state.contexts]).toEqual([contextId ?? '']);

  for (const page of pages) expect(chrome.state.targets.get(page)).toBe(contextId ?? '');
});

test('a chat that moved into a project no longer reaches its shared pages', async () => {
  const chrome = fakeChrome();
  const { api } = fakeApi();

  const page = await openChromePage(
    api,
    chrome.endpoint,
    'http://a.test/',
    BACKGROUND_CONTEXT,
    true,
  );

  expect([...(await chromePages(api, BACKGROUND_CONTEXT, true))]).toEqual([page]);
  expect((await chromePages(api, BACKGROUND_CONTEXT, false)).size).toBe(0);
});

test('closing uses the Chrome the context was opened in, and keeps it when that fails', async () => {
  const chrome = fakeChrome();
  const { api, doc } = fakeApi();

  await openChromePage(api, chrome.endpoint, 'http://a.test/', BACKGROUND_CONTEXT);

  const contextId = doc.context?.contextId ?? '';

  await disposeChromeContext(api, owner, BACKGROUND_CONTEXT);

  expect(chrome.state.disposed).toEqual([contextId]);
  expect(doc.context).toBeUndefined();

  await openChromePage(api, chrome.endpoint, 'http://a.test/', BACKGROUND_CONTEXT);
  await chrome.server.stop(true);

  await expect(disposeChromeContext(api, owner, BACKGROUND_CONTEXT)).rejects.toThrow();
  expect(doc.context?.pageIds).toHaveLength(1);
});

test('a tab that a chat’s page opened is the chat’s to use and to close, and no other tab is', async () => {
  const chrome = fakeChrome();
  const { api } = fakeApi();

  const page = await openChromePage(
    api,
    chrome.endpoint,
    'http://a.test/',
    BACKGROUND_CONTEXT,
    true,
  );

  for (const [tab, opener] of [
    ['docs', page],
    ['owners', undefined],
    ['from-owners', 'owners'],
  ] as const) {
    chrome.state.targets.set(tab, '');

    if (opener) chrome.state.openers.set(tab, opener);
  }

  await adoptOpenedPages(api, chrome.endpoint, BACKGROUND_CONTEXT, true);
  expect([...(await chromePages(api, BACKGROUND_CONTEXT, true))]).toEqual([page, 'docs']);

  await disposeChromeContext(api, owner, BACKGROUND_CONTEXT);
  expect([...chrome.state.targets.keys()]).toEqual(['owners', 'from-owners']);
});
