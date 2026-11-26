/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { LSPPlugin } from '@codemirror/lsp-client';
import { Transaction } from '@codemirror/state';
import { eventually } from '@visor/testing/eventually.fixture';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { stopLspServer } from '../lsp/sessions';
import { attachSession, createFileSession } from './session';
import { fromDisk } from './setup';

type Listener = (event: { data: string }) => void;

class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, Listener>();
  readonly language: string;

  constructor(url: string) {
    this.language = new URL(url, 'http://fixture').searchParams.get('language') ?? '';
    FakeEventSource.opened.push(this);
  }

  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, listener);
  }

  emit(name: string, value: unknown = '') {
    this.listeners.get(name)?.({ data: JSON.stringify(value) });
  }

  close() {
    this.closed = true;
  }
}

const realEventSource = globalThis.EventSource;
const realFetch = globalThis.fetch;

afterEach(() => {
  stopLspServer('/wake-edit', 'typescript');
  stopLspServer('/wake-focus', 'typescript');
  stopLspServer('/wake-missing', 'rust');
  FakeEventSource.opened = [];
  globalThis.EventSource = realEventSource;
  globalThis.fetch = realFetch;
});

const stubBackend = () => {
  FakeEventSource.opened = [];
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
};

const openEditor = (folder: string, path: string) => {
  const parent = document.createElement('div');

  document.body.append(parent);

  const session = createFileSession({
    folder,
    file: { path, text: 'const x = 1;\n', revision: 'rev-1', size: 13 },
    theme: 'github-dark',
    vim: false,
    readOnly: false,
    agent: {
      target: () => undefined,
      ask: async () => '',
      sendComments: async () => '',
      startChat: async () => '',
      diffKey: () => undefined,
      running: () => undefined,
    },
    navigation: {
      connect: () => () => {},
      connectDialogs: () => () => {},
      openFile: () => true,
      listedFiles: () => [],
      arrivalColumn: () => 1,
      showEditorDialog: () => false,
    },
    files: {
      read: async () => ({ path, text: '', revision: 'rev-1', size: 0 }),
      saved: () => {},
    },
    refreshTree: async () => {},
  });

  const detach = attachSession(session, parent, { onSaved: () => {} });

  restoreAfterTest(() => {
    detach();
    parent.remove();
  });

  return session;
};

const sourcesFor = (language: string) =>
  FakeEventSource.opened.filter((source) => source.language === language);

test('an edit reconnects a language server that stopped while idle, but a disk reload does not', async () => {
  stubBackend();

  const session = openEditor('/wake-edit', 'app.ts');

  await eventually(() => sourcesFor('typescript').length === 1);
  sourcesFor('typescript')[0]?.emit('session', 'first');
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));

  // Server idle timeout closes the SSE stream cleanly, which fires EventSource error.
  sourcesFor('typescript')[0]?.emit('error');
  expect(session.view && LSPPlugin.get(session.view)).toBeNull();

  // A reload from disk leaves the parked server asleep.
  session.view?.dispatch({
    changes: { from: 0, to: 0, insert: '// disk\n' },
    annotations: [Transaction.addToHistory.of(false), fromDisk.of(true)],
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(sourcesFor('typescript')).toHaveLength(1);

  // The first user edit wakes it back up.
  session.view?.dispatch({ changes: { from: 0, insert: 'x' } });
  await eventually(() => sourcesFor('typescript').length === 2);
  sourcesFor('typescript')[1]?.emit('session', 'second');
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));
});

test('focusing an open editor reconnects a language server that stopped while idle', async () => {
  stubBackend();

  const session = openEditor('/wake-focus', 'app.ts');

  await eventually(() => sourcesFor('typescript').length === 1);
  sourcesFor('typescript')[0]?.emit('session', 'first');
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));

  sourcesFor('typescript')[0]?.emit('error');
  expect(session.view && LSPPlugin.get(session.view)).toBeNull();

  session.view?.dom.dispatchEvent(new FocusEvent('focusin'));
  await eventually(() => sourcesFor('typescript').length === 2);
  sourcesFor('typescript')[1]?.emit('session', 'second');
  await eventually(() => Boolean(session.view && LSPPlugin.get(session.view)));
});

test('a language whose server is unavailable does not retry on edits or pane focus', async () => {
  stubBackend();

  const session = openEditor('/wake-missing', 'main.rs');

  await eventually(() => sourcesFor('rust').length === 1);
  sourcesFor('rust')[0]?.emit('unavailable', { reason: 'No Rust language server found.' });

  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  session.view?.dom.dispatchEvent(new FocusEvent('focusin'));
  session.view?.dispatch({ changes: { from: 0, insert: 'a' } });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(sourcesFor('rust')).toHaveLength(1);
});
