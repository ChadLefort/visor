/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { eventually } from '@visor/testing/eventually.fixture';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { fromDisk } from './file-editor/setup';
import { createIdleReconnect } from './idle-reconnect';
import { flushMicrotasks } from './testing/event-source.fixture';

const connectedView = () => {
  const parent = document.createElement('div');
  const slot = new Compartment();
  const holds: { stop: () => void; answer: (client?: string) => void }[] = [];
  const attached: string[] = [];

  document.body.append(parent);

  const view = new EditorView({ state: EditorState.create({ extensions: slot.of([]) }), parent });

  const connection = createIdleReconnect({
    view,
    enabled: () => true,
    load: async () => 'modules',
    hold: (_loaded, onStop) => {
      const ready = Promise.withResolvers<string | undefined>();

      holds.push({ stop: onStop, answer: ready.resolve });

      return { ready: ready.promise, release: () => {} };
    },
    attach: (_loaded, client: string) => attached.push(client),
    clear: (_loaded, fallback) => view.dispatch({ effects: slot.reconfigure(fallback) }),
  });

  restoreAfterTest(() => {
    connection.dispose();
    view.destroy();
    parent.remove();
  });

  return { view, connection, holds, attached };
};

const edit = (view: EditorView, fromTheDisk = false) =>
  view.dispatch({
    changes: { from: 0, insert: 'x' },
    ...(fromTheDisk
      ? { annotations: [Transaction.addToHistory.of(false), fromDisk.of(true)] }
      : {}),
  });

test('a connection stopped while idle comes back on an edit, but not on a disk reload', async () => {
  const { view, connection, holds, attached } = connectedView();

  void connection.connect();
  await eventually(() => holds.length === 1);
  holds[0]?.answer('first');
  await eventually(() => attached.length === 1);

  holds[0]?.stop();
  edit(view, true);
  await flushMicrotasks();
  expect(holds).toHaveLength(1);

  edit(view);
  await eventually(() => holds.length === 2);
  holds[1]?.answer('second');
  await eventually(() => attached.length === 2);
  expect(attached).toEqual(['first', 'second']);
});

test('focusing the editor brings back a connection stopped while idle', async () => {
  const { view, connection, holds } = connectedView();

  void connection.connect();
  await eventually(() => holds.length === 1);
  holds[0]?.answer('first');
  await flushMicrotasks();
  holds[0]?.stop();

  view.dom.dispatchEvent(new FocusEvent('focusin'));
  await eventually(() => holds.length === 2);
});

test('a server that stops before it is ready is not retried on edits or focus', async () => {
  const { view, connection, holds, attached } = connectedView();

  void connection.connect();
  await eventually(() => holds.length === 1);
  holds[0]?.stop();
  holds[0]?.answer(undefined);
  await flushMicrotasks();

  view.dom.dispatchEvent(new FocusEvent('focusin'));
  edit(view);
  await flushMicrotasks();
  expect(holds).toHaveLength(1);
  expect(attached).toEqual([]);
});
