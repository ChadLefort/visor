import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';

import type { ViewName } from '../app/view';
import { LEADER_KEY, SEQUENCE_TIMEOUT, WHICH_KEY_DELAY } from './keybind-sequences';
import type { LeaderTree } from './keybind-sequences';
import { isWhichKeyActive, selectWhichKeyPrefix, useWhichKeyStore } from './store';

const leaf = (view: ViewName, label: string) => ({
  view,
  label,
  icon: '*',
  iconColor: 'primary' as const,
});

const TREE: LeaderTree = {
  h: leaf('main-menu', 'Home'),
  g: {
    label: 'Forge',
    icon: '+',
    iconColor: 'primary',
    binds: { p: leaf('github-my-prs', 'Mine') },
  },
};

const press = (key: string) => useWhichKeyStore.getState().press(TREE, key);
const prefix = () => selectWhichKeyPrefix(useWhichKeyStore.getState());

describe('which-key store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    useWhichKeyStore.getState().reset();
    vi.useRealTimers();
  });

  it('is active on leader press and shows the prefix after the reveal delay', () => {
    press(LEADER_KEY);

    expect(isWhichKeyActive()).toBe(true);

    vi.advanceTimersByTime(WHICH_KEY_DELAY - 1);
    expect(prefix()).toBeNull();

    vi.advanceTimersByTime(1);
    expect(prefix()).toBe('');
  });

  it('keeps the reveal delay anchored to the leader press while showing the latest prefix', () => {
    press(LEADER_KEY);
    vi.advanceTimersByTime(100);
    press('g');

    vi.advanceTimersByTime(WHICH_KEY_DELAY - 100 - 1);
    expect(prefix()).toBeNull();

    vi.advanceTimersByTime(1);
    expect(prefix()).toBe('g');
  });

  it('updates the prefix immediately once the popup is visible', () => {
    press(LEADER_KEY);
    vi.advanceTimersByTime(WHICH_KEY_DELAY);
    press('g');

    expect(prefix()).toBe('g');
  });

  it('hides and ends the sequence when the timeout from the leader press expires', () => {
    press(LEADER_KEY);
    vi.advanceTimersByTime(SEQUENCE_TIMEOUT - 100);
    press('g');

    vi.advanceTimersByTime(100);

    expect(prefix()).toBeNull();
    expect(isWhichKeyActive()).toBe(false);
    expect(press('p')).toBeNull();
  });

  it('returns the matched view and ends the sequence', () => {
    press(LEADER_KEY);
    press('g');

    expect(press('p')).toBe('github-my-prs');
    expect(isWhichKeyActive()).toBe(false);

    vi.advanceTimersByTime(WHICH_KEY_DELAY);
    expect(prefix()).toBeNull();
  });

  it('cancels a pending popup on reset', () => {
    press(LEADER_KEY);
    vi.advanceTimersByTime(WHICH_KEY_DELAY / 2);

    useWhichKeyStore.getState().reset();
    vi.advanceTimersByTime(WHICH_KEY_DELAY);

    expect(prefix()).toBeNull();
    expect(isWhichKeyActive()).toBe(false);
  });

  it('hides a visible popup on reset', () => {
    press(LEADER_KEY);
    vi.advanceTimersByTime(WHICH_KEY_DELAY);

    useWhichKeyStore.getState().reset();

    expect(prefix()).toBeNull();
  });
});
