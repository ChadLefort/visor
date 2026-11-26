/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { eventually } from '@visor/testing/eventually.fixture';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { fileEditorState, fromDisk } from '../file-editor/setup';
import { stopLspServer } from '../lsp/sessions';
import { editorSettings } from '../settings/store';
import { connectCopilot } from './connect';
import { ghostField } from './ghost';

type Listener = (event: { data: string }) => void;

class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, Listener>();

  constructor() {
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
  editorSettings.setState({ copilot: false });
  stopLspServer('/copilot-wake', 'copilot');
  stopLspServer('/copilot-missing', 'copilot');
  FakeEventSource.opened = [];
  globalThis.EventSource = realEventSource;
  globalThis.fetch = realFetch;
});

const openCopilotView = (folder: string) => {
  FakeEventSource.opened = [];
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
  editorSettings.setState({ copilot: true });

  const parent = document.createElement('div');

  document.body.append(parent);

  const view = new EditorView({
    state: fileEditorState({
      path: 'app.ts',
      text: 'const x = 1;\n',
      theme: 'github-dark',
      vim: false,
      readOnly: false,
      plain: true,
    }),
    parent,
  });

  const detach = connectCopilot(view, { folder, path: 'app.ts', off: false, say: () => {} });

  restoreAfterTest(() => {
    detach();
    view.destroy();
    parent.remove();
  });

  return view;
};

const attached = (view: EditorView) => view.state.field(ghostField, false) !== undefined;

test('Copilot reconnects on edit or pane focus after an idle stop, and ignores disk reloads', async () => {
  const view = openCopilotView('/copilot-wake');

  await eventually(() => FakeEventSource.opened.length === 1);
  FakeEventSource.opened[0]?.emit('session', 'first');
  await eventually(() => attached(view));

  // First idle stop -> disk reload stays asleep -> focusin wakes it.
  FakeEventSource.opened[0]?.emit('error');
  expect(attached(view)).toBe(false);

  view.dispatch({
    changes: { from: 0, insert: '// disk\n' },
    annotations: [Transaction.addToHistory.of(false), fromDisk.of(true)],
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(FakeEventSource.opened).toHaveLength(1);

  view.dom.dispatchEvent(new FocusEvent('focusin'));
  await eventually(() => FakeEventSource.opened.length === 2);
  FakeEventSource.opened[1]?.emit('session', 'second');
  await eventually(() => attached(view));

  // Second idle stop -> user edit wakes it.
  FakeEventSource.opened[1]?.emit('error');
  expect(attached(view)).toBe(false);

  view.dispatch({ changes: { from: 0, insert: 'a' } });
  await eventually(() => FakeEventSource.opened.length === 3);
  FakeEventSource.opened[2]?.emit('session', 'third');
  await eventually(() => attached(view));
});

test('Copilot does not retry on edits or pane focus when unavailable', async () => {
  const view = openCopilotView('/copilot-missing');

  await eventually(() => FakeEventSource.opened.length === 1);
  FakeEventSource.opened[0]?.emit('unavailable', { reason: 'Not installed' });
  await eventually(() => FakeEventSource.opened[0]?.closed === true);

  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  view.dom.dispatchEvent(new FocusEvent('focusin'));
  view.dispatch({ changes: { from: 0, insert: 'a' } });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(FakeEventSource.opened).toHaveLength(1);
});
