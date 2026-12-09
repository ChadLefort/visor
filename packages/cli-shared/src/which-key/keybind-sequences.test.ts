import { describe, expect, it } from 'bun:test';

import type { ViewName } from '../app/view';
import { getCompletions, getGroupTitle, LEADER_KEY, processKeybind } from './keybind-sequences';
import type { LeaderTree, SequenceBuffer } from './keybind-sequences';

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
    binds: { p: leaf('github-my-prs', 'Mine'), r: leaf('github-review-requests', 'Asked') },
  },
};

const press = (key: string, buffer: SequenceBuffer) => processKeybind(TREE, key, buffer);

const leader = () => press(LEADER_KEY, null);

describe('leader key', () => {
  it('starts the buffer on leader press, and on ? for anyone looking for the keys', () => {
    expect(leader()).toEqual({ buffer: '', match: null });

    const started = press('?', null);

    expect(started).toEqual({ buffer: '', match: null });
    expect(press('h', started.buffer).match).toBe('main-menu');
  });

  it('ignores other keys with no buffer, and the leader once one exists', () => {
    expect(press('h', null)).toEqual({ buffer: null, match: null });
    expect(press(LEADER_KEY, leader().buffer)).toEqual({ buffer: null, match: null });
  });

  it('buffers a group prefix and matches the leaf after it', () => {
    const grouped = press('g', leader().buffer);

    expect(grouped).toEqual({ buffer: 'g', match: null });
    expect(press('r', grouped.buffer).match).toBe('github-review-requests');
  });
});

describe('invalid sequences', () => {
  it('resets the buffer on an unknown key after the leader or inside a group', () => {
    expect(press('x', leader().buffer)).toEqual({ buffer: null, match: null });
    expect(press('x', press('g', leader().buffer).buffer)).toEqual({
      buffer: null,
      match: null,
    });
  });
});

describe('completions', () => {
  it('lists a level, marking groups with +', () => {
    expect(getCompletions(TREE, '').map(({ key, label }) => [key, label])).toEqual([
      ['h', 'Home'],
      ['g', '+Forge'],
    ]);
    expect(getCompletions(TREE, 'g').map(({ key }) => key)).toEqual(['p', 'r']);
  });

  it('lists nothing past a leaf or for an unknown prefix', () => {
    expect(getCompletions(TREE, 'h')).toEqual([]);
    expect(getCompletions(TREE, 'x')).toEqual([]);
  });

  it("titles the leader, a group by its label, and anything else by the leader's key", () => {
    expect(getGroupTitle(TREE, '')).toBe('Leader');
    expect(getGroupTitle(TREE, 'g')).toBe('Forge');
    expect(getGroupTitle(TREE, 'x')).toBe('SPC');
  });
});
