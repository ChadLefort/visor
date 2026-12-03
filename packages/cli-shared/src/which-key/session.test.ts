import { afterEach, beforeEach, describe, expect, it, mock, setSystemTime, vi } from 'bun:test';

import { SEQUENCE_TIMEOUT, WHICH_KEY_DELAY } from '@visor/cli-shared/which-key/keybind-sequences';
import type { SequenceBuffer } from '@visor/cli-shared/which-key/keybind-sequences';
import { createWhichKeySession } from '@visor/cli-shared/which-key/session';

const NOW = 1_000_000;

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
    vi.useFakeTimers();
    setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the current prefix after the reveal delay', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    vi.advanceTimersByTime(WHICH_KEY_DELAY - 1);
    expect(updates).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(updates).toEqual(['']);
  });

  it('keeps the reveal delay anchored to leader press while using the latest prefix', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    vi.advanceTimersByTime(100);
    sync(session, { keys: 'g', time: NOW });

    vi.advanceTimersByTime(WHICH_KEY_DELAY - 100 - 1);
    expect(updates).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(updates).toEqual(['g']);
  });

  it('updates immediately once the popup is already visible', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    vi.advanceTimersByTime(WHICH_KEY_DELAY);

    sync(session, { keys: 'g', time: NOW });

    expect(updates).toEqual(['', 'g']);
  });

  it('hides automatically when the sequence timeout expires', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    vi.advanceTimersByTime(WHICH_KEY_DELAY);

    vi.advanceTimersByTime(SEQUENCE_TIMEOUT - WHICH_KEY_DELAY);

    expect(updates).toEqual(['', null]);
  });

  it('notifies the caller when a timeout-driven hide should clear the external buffer', () => {
    const onHide = mock();
    const { session } = createRecorder({ onHide });

    sync(session, { keys: '', time: NOW });
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('marks the session active immediately when leader capture starts', () => {
    const { session, activeUpdates } = createRecorder();

    sync(session, { keys: '', time: NOW });

    expect(activeUpdates).toEqual([true]);

    vi.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(activeUpdates).toEqual([true, false]);
  });

  it('cancels a pending popup when input becomes locked', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    vi.advanceTimersByTime(WHICH_KEY_DELAY / 2);

    session.setInputLocked(true);
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT);

    expect(updates).toEqual([null]);
  });

  it('hides an already visible popup when input becomes locked', () => {
    const { session, updates } = createRecorder();

    sync(session, { keys: '', time: NOW });
    vi.advanceTimersByTime(WHICH_KEY_DELAY);

    session.setInputLocked(true);

    expect(updates).toEqual(['', null]);
  });
});
