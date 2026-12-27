/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { act, fireEvent, within } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';

import { toast, toastQueue } from './toast';
import { Toasts } from './Toasts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const renderToasts = () => {
  const view = renderComponent(<Toasts />);
  const shown = () => view.queryAllByRole('alertdialog');
  const named = (title: string) => view.queryByRole('alertdialog', { name: title });

  return { ...view, shown, named };
};

test('each kind sets how a screen reader hears it and its icon', () => {
  const { named } = renderToasts();

  act(() => {
    toast.show('Dismissed PROJ-1');
    toast.success('Workflow imported');
    toast.error("Couldn't save PROJ-2", { error: new Error('The disk is full.') });
  });

  const dismissed = named('Dismissed PROJ-1');
  const imported = named('Workflow imported');
  const failed = named("Couldn't save PROJ-2");

  expect(dismissed && within(dismissed).getByRole('status').textContent).toBe('Dismissed PROJ-1');
  expect(dismissed?.querySelector('.toast-icon')).toBeNull();
  expect(imported?.querySelector('.lucide-circle-check')).not.toBeNull();
  expect(failed && within(failed).getByRole('alert').textContent).toContain('The disk is full.');
  expect(failed?.querySelector('.lucide-circle-alert')).not.toBeNull();
});

test('a toast told to stay waits for its close button', () => {
  const { named } = renderToasts();

  act(() => void toast.info('Version 2 is out', { stays: true }));
  pass(60_000);

  const release = named('Version 2 is out');

  if (!release) throw new Error('The toast closed by itself.');

  fireEvent.click(within(release).getByRole('button', { name: 'Close' }));
  expect(named('Version 2 is out')).toBeNull();
});

test('neutral and success close after 5 seconds, info after 8, and errors stay', () => {
  const { named } = renderToasts();

  act(() => {
    toast.success('Copied');
    toast.info('Tower is back online');
    toast.error("Couldn't reach Tower");
  });
  pass(4999);
  expect(named('Copied')).not.toBeNull();
  pass(1);
  expect(named('Copied')).toBeNull();
  pass(2999);
  expect(named('Tower is back online')).not.toBeNull();
  pass(1);
  expect(named('Tower is back online')).toBeNull();
  pass(60_000);
  expect(named("Couldn't reach Tower")).not.toBeNull();
});

test('the timer holds while the region asks and counts on after', () => {
  const { named } = renderToasts();

  act(() => void toast.show('Dismissed PROJ-3'));
  pass(3000);
  act(() => toastQueue.pauseAll());
  pass(10_000);
  expect(named('Dismissed PROJ-3')).not.toBeNull();
  act(() => toastQueue.resumeAll());
  pass(5000);
  expect(named('Dismissed PROJ-3')).toBeNull();
});

test('the action runs once and closes its toast', () => {
  const undo = vi.fn();
  const { named, getByRole } = renderToasts();

  act(() => void toast.show('Dismissed PROJ-4', { action: { label: 'Undo', onPress: undo } }));
  fireEvent.click(getByRole('button', { name: 'Undo' }));

  expect(undo).toHaveBeenCalledTimes(1);
  expect(named('Dismissed PROJ-4')).toBeNull();
});

test('Escape closes the focused toast and the close button closes it too', () => {
  const { named, getAllByRole } = renderToasts();

  act(() => {
    toast.warning('Automatic runs are paused');
    toast.error("Couldn't move PROJ-5");
  });
  fireEvent.keyDown(named('Automatic runs are paused') ?? document.body, { key: 'Escape' });
  expect(named('Automatic runs are paused')).toBeNull();

  const [close] = getAllByRole('button', { name: 'Close' });

  fireEvent.click(close ?? document.body);
  expect(named("Couldn't move PROJ-5")).toBeNull();
});

test('a promise shows working, then turns into its result in place', async () => {
  const { named, shown } = renderToasts();
  let finish = (_count: number) => {};
  let key = '';

  act(() => {
    key = toast.promise(
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
      {
        working: 'Starting workflows',
        success: (count) => `Started ${count} workflows`,
        error: "Couldn't start the workflows",
      },
    );
  });

  const working = named('Starting workflows');

  expect(working?.querySelector('.loading-ring')).not.toBeNull();
  pass(60_000);
  expect(named('Starting workflows')).not.toBeNull();

  await act(async () => finish(3));

  expect(shown()).toHaveLength(1);
  expect(named('Started 3 workflows')?.isSameNode(working ?? null)).toBe(true);
  expect(toastQueue.visibleToasts[0]?.key).toBe(key);
  pass(5000);
  expect(shown()).toHaveLength(0);
});

test('a failed promise becomes an error that stays and offers Try again', async () => {
  const retry = vi.fn();
  const { named, getByRole } = renderToasts();

  await act(async () => {
    toast.promise(Promise.reject(new Error('GitHub said no.')), {
      working: 'Asking for review',
      success: 'Asked for review',
      error: "Couldn't ask ada to review",
      retry,
    });
  });

  pass(60_000);
  expect(named("Couldn't ask ada to review")?.textContent).toContain('GitHub said no.');
  fireEvent.click(getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('the same toast again refreshes the one showing rather than stacking', () => {
  const { shown, named } = renderToasts();

  let first = '';

  act(() => void (first = toast.success('Copied')));
  pass(4000);
  act(() => {
    expect(toast.success('Copied')).toBe(first);
  });
  pass(4000);
  expect(shown()).toHaveLength(1);
  expect(named('Copied')).not.toBeNull();
  act(() => void toast.success('Copied', { detail: 'PROJ-6' }));
  expect(shown()).toHaveLength(2);
});

test('three show at once and the rest wait their turn', () => {
  const { shown, named } = renderToasts();

  act(() => {
    for (const n of [1, 2, 3, 4]) toast.error(`Couldn't save PROJ-${n}`);
  });
  expect(shown()).toHaveLength(3);
  expect(shown()[0]?.textContent).toContain('PROJ-4');
  expect(named("Couldn't save PROJ-1")).toBeNull();
  act(() => toastQueue.close(toastQueue.visibleToasts[0]?.key ?? ''));
  expect(named("Couldn't save PROJ-1")).not.toBeNull();
});

test('toasts with actions never merge, and an id refreshes its own toast in place', () => {
  const first = vi.fn();
  const second = vi.fn();
  const { shown, getAllByRole } = renderToasts();

  act(() => {
    toast.show('Dismissed', { detail: 'Standup', action: { label: 'Undo', onPress: first } });
    toast.show('Dismissed', { detail: 'Standup', action: { label: 'Undo', onPress: second } });
  });
  expect(shown()).toHaveLength(2);

  fireEvent.click(getAllByRole('button', { name: 'Undo' })[1] ?? document.body);
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 0]);

  const undo = { label: 'Undo', onPress: second };
  let key = '';

  act(() => void (key = toast.show('Dismissed', { id: 'dismiss:PROJ-2', action: undo })));
  act(() => {
    expect(toast.show('Not suggesting', { id: 'dismiss:PROJ-2', action: undo })).toBe(key);
  });
  expect(shown()).toHaveLength(2);
});

test('two promises with the same label each end in their own result', async () => {
  const { named } = renderToasts();
  let fail = (_error: Error) => {};

  act(() => {
    toast.promise(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
      {
        working: 'Saving',
        success: 'Saved PROJ-3',
        error: "Couldn't save PROJ-3",
      },
    );
    toast.promise(Promise.resolve(), { working: 'Saving', success: 'Saved PROJ-4', error: '' });
  });
  await act(async () => fail(new Error('The disk is full.')));

  expect(named("Couldn't save PROJ-3")).not.toBeNull();
  expect(named('Saved PROJ-4')).not.toBeNull();
});

test('a toast waiting in the queue keeps its time until it shows', () => {
  const { named } = renderToasts();

  act(() => {
    for (const n of [1, 2, 3, 4]) toast.show(`Dismissed PROJ-${n}`);
  });
  pass(3000);
  act(() => {
    toastQueue.pauseAll();
    toastQueue.resumeAll();
  });
  pass(2000);
  expect(named('Dismissed PROJ-4')).toBeNull();
  expect(named('Dismissed PROJ-1')).not.toBeNull();
  pass(4999);
  expect(named('Dismissed PROJ-1')).not.toBeNull();
  pass(1);
  expect(named('Dismissed PROJ-1')).toBeNull();
});

test('the timer waits while the page is hidden', () => {
  const { named } = renderToasts();

  const hide = (hidden: boolean) =>
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (hidden ? 'hidden' : 'visible'),
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });

  act(() => void toast.show('Dismissed PROJ-5'));
  pass(1000);
  hide(true);
  pass(60_000);
  expect(named('Dismissed PROJ-5')).not.toBeNull();
  hide(false);
  pass(4000);
  expect(named('Dismissed PROJ-5')).toBeNull();
  Reflect.deleteProperty(document, 'visibilityState');
});
