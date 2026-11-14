import { afterEach, beforeEach, describe, expect, it, jest, mock, setSystemTime } from 'bun:test';

import {
  SEQUENCE_TIMEOUT,
  type SequenceBuffer,
  WHICH_KEY_DELAY,
} from '@visor/cli-shared/utils/keybind-sequences';
import { createWhichKeySession } from '@visor/cli-shared/utils/which-key/session';

const NOW = 1000000;

const createRecorder = (options?: {
  onHide?: () => void;
  onActiveChange?: (active: boolean) => void;
}) => {
  const updates: Array<string | null> = [];
  const activeUpdates: boolean[] = [];

  const session = createWhichKeySession({
    onPrefixChange: (prefix) => {
      updates.push(prefix);
    },
    onHide: options?.onHide,
    onActiveChange: (active) => {
      activeUpdates.push(active);
      options?.onActiveChange?.(active);
    },
  });

  return { session, updates, activeUpdates };
};

const sync = (session: ReturnType<typeof createWhichKeySession>, buffer: SequenceBuffer) => {
  session.syncBuffer(buffer);
};

describe('createWhichKeySession', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the current prefix after the reveal delay', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    jest.advanceTimersByTime(WHICH_KEY_DELAY - 1);
    expect(updates).toEqual([]);

    jest.advanceTimersByTime(1);
    expect(updates).toEqual(['']);
  });

  it('keeps the reveal delay anchored to leader press while using the latest prefix', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    jest.advanceTimersByTime(100);
    sync(session, { keys: 'g', time: NOW });

    jest.advanceTimersByTime(WHICH_KEY_DELAY - 100 - 1);
    expect(updates).toEqual([]);

    jest.advanceTimersByTime(1);
    expect(updates).toEqual(['g']);
  });

  it('updates immediately once the popup is already visible', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    jest.advanceTimersByTime(WHICH_KEY_DELAY);

    sync(session, { keys: 'g', time: NOW });

    expect(updates).toEqual(['', 'g']);
  });

  it('hides automatically when the sequence timeout expires', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    jest.advanceTimersByTime(WHICH_KEY_DELAY);

    jest.advanceTimersByTime(SEQUENCE_TIMEOUT - WHICH_KEY_DELAY);

    expect(updates).toEqual(['', null]);
  });

  it('notifies the caller when a timeout-driven hide should clear the external buffer', () => {
    const onHide = mock();
    const { session } = createRecorder({ onHide });

    sync(session, { keys: '', time: NOW });
    jest.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('marks the session active immediately when leader capture starts', () => {
    const { session, activeUpdates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    expect(activeUpdates).toEqual([true]);

    jest.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(activeUpdates).toEqual([true, false]);
  });

  it('cancels a pending popup when input becomes locked', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    jest.advanceTimersByTime(WHICH_KEY_DELAY / 2);

    session.setInputLocked(true);
    jest.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(updates).toEqual([null]);
  });

  it('hides an already visible popup when input becomes locked', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    jest.advanceTimersByTime(WHICH_KEY_DELAY);

    session.setInputLocked(true);

    expect(updates).toEqual(['', null]);
  });
});
