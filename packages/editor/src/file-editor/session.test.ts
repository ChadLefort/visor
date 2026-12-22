/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { LSPPlugin } from '@codemirror/lsp-client';
import { eventually } from '@visor/testing/eventually.fixture';

import { stopLspServer } from '../lsp/sessions';
import { FakeEventSource } from '../testing/event-source.fixture';
import { openEditor } from './session.fixture';

const realEventSource = globalThis.EventSource;
const realFetch = globalThis.fetch;

afterEach(() => {
  stopLspServer('/wake-edit', 'typescript');
  FakeEventSource.opened = [];
  globalThis.EventSource = realEventSource;
  globalThis.fetch = realFetch;
});

const stubBackend = () => {
  FakeEventSource.opened = [];
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
};

const sourcesFor = (language: string) =>
  FakeEventSource.opened.filter((source) => source.language === language);

test('the language server attaches, and an edit brings it back after an idle stop', async () => {
  stubBackend();

  const session = openEditor('/wake-edit', 'app.ts');

  await eventually(() => sourcesFor('typescript').length === 1);
  sourcesFor('typescript')[0]?.emit('session', { id: 'first', provider: 'typescript' });
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));

  // Server idle timeout closes the SSE stream cleanly, which fires EventSource error.
  sourcesFor('typescript')[0]?.emit('error');
  expect(session.view && LSPPlugin.get(session.view)).toBeNull();

  session.view?.dispatch({ changes: { from: 0, insert: 'x' } });
  await eventually(() => sourcesFor('typescript').length === 2);
  sourcesFor('typescript')[1]?.emit('session', { id: 'second', provider: 'typescript' });
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));
});
