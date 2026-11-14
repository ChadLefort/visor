import { afterEach, expect, jest, test } from 'bun:test';

import { autosaveReadiness, startAutosave } from './autosave';
import { setAutosaveMode } from './autosave-mode';

afterEach(() => {
  jest.useRealTimers();
  setAutosaveMode('off');
});

const file = (status: object = {}, rest: object = {}) => ({
  readOnly: false,
  mixedEndings: false,
  vim: true,
  typing: false,
  status: { dirty: true, saving: false, changedOnDisk: false, mode: 'normal', ...status },
  ...rest,
});

test('a settled file with edits is ready', () => {
  expect(autosaveReadiness(file())).toBe('save');
});

test.each([
  ['nothing to save', file({ dirty: false })],
  ['a conflict showing', file({ changedOnDisk: true })],
  ['read-only', file({}, { readOnly: true })],
  ['line endings it can’t keep', file({}, { mixedEndings: true })],
])('%s never saves', (_name, state) => {
  expect(autosaveReadiness(state)).toBe('never');
});

test.each([
  ['in the middle of inserting', file({ mode: 'insert' })],
  ['with a selection', file({ mode: 'visual' })],
  ['with a command half typed', file({ pendingKeys: { typed: 'd' } })],
  ['with a prompt open', file({ prompt: 'search' })],
  ['with a save still going', file({ saving: true })],
  ['with an input method or menu open', file({}, { typing: true })],
])('%s waits', (_name, state) => {
  expect(autosaveReadiness(state)).toBe('wait');
});

test('only normal mode’s rule is Vim’s', () => {
  expect(autosaveReadiness(file({ mode: 'insert' }, { vim: false }))).toBe('save');
});

// Edits and readiness changes on fake timers; `pass` moves time on by that much.
const counting = (readiness: () => 'save' | 'wait' | 'never') => {
  const count = { saves: 0 };

  jest.useFakeTimers();

  return {
    count,
    pass: (ms: number) => jest.advanceTimersByTime(ms),
    autosave: startAutosave({
      readiness,
      save: () => {
        count.saves += 1;
      },
    }),
  };
};

test('it saves once, a second after the last edit in a run', () => {
  setAutosaveMode('delay');

  const { count, pass, autosave } = counting(() => 'save');

  autosave.edited();
  pass(500);
  autosave.edited();
  pass(500);
  autosave.edited();
  pass(999);
  expect(count.saves).toBe(0);
  pass(1);
  expect(count.saves).toBe(1);
  pass(5000);
  expect(count.saves).toBe(1);
  autosave.stop();
});

test('it keeps waiting while typing goes on, and gives up on what can’t be saved', () => {
  setAutosaveMode('delay');

  let now: 'save' | 'wait' | 'never' = 'wait';
  const { count, pass, autosave } = counting(() => now);

  autosave.edited();
  pass(4000);
  expect(count.saves).toBe(0);
  now = 'save';
  pass(1000);
  expect(count.saves).toBe(1);

  now = 'never';
  autosave.edited();
  pass(1000);
  now = 'save';
  pass(5000);
  expect(count.saves).toBe(1);
  autosave.stop();
});

test('off, or only on leaving, nothing saves after a delay', () => {
  const { count, pass, autosave } = counting(() => 'save');

  autosave.edited();
  pass(5000);
  expect(count.saves).toBe(0);

  setAutosaveMode('leave');
  autosave.edited();
  pass(5000);
  expect(count.saves).toBe(0);
  autosave.stop();
});

test('leaving saves at once, unless it’s off or something’s being typed', () => {
  let now: 'save' | 'wait' = 'save';
  const { count, pass, autosave } = counting(() => now);

  autosave.left();
  expect(count.saves).toBe(0);

  setAutosaveMode('leave');
  autosave.left();
  expect(count.saves).toBe(1);

  now = 'wait';
  autosave.left();
  expect(count.saves).toBe(1);

  setAutosaveMode('delay');
  now = 'save';
  autosave.edited();
  autosave.left();
  expect(count.saves).toBe(2);
  // The timer it had going went with it.
  pass(5000);
  expect(count.saves).toBe(2);
  autosave.stop();
});
