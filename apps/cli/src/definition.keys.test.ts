import { describe, expect, it } from 'bun:test';

import { homeSection } from '@visor/cli-shared/app/sections';
import {
  getCompletions as completionsIn,
  getGroupTitle as groupTitleIn,
  LEADER_KEY,
  leaderTree,
  processKeybind,
  SEQUENCE_TIMEOUT,
} from '@visor/cli-shared/which-key/keybind-sequences';
import type { SequenceBuffer } from '@visor/cli-shared/which-key/keybind-sequences';

import { definition } from '~/definition';

const TREE = leaderTree(definition.views, [homeSection, ...definition.sections.flat()]);
const getCompletions = (prefix: string) => completionsIn(TREE, prefix);
const getGroupTitle = (prefix: string) => groupTitleIn(TREE, prefix);

const NOW = 1_000_000;

const press = (key: string, buffer: SequenceBuffer, offset = 0) =>
  processKeybind(TREE, key, buffer, NOW + offset);

const leader = () => press(LEADER_KEY, null);

const pressSequence = (keys: string) => {
  let { buffer } = leader();
  let result = { buffer, match: null as string | null };

  for (let i = 0; i < keys.length; i++) {
    result = press(keys[i], buffer, (i + 1) * 100);
    buffer = result.buffer;
  }

  return result;
};

describe('leader key', () => {
  it('starts the buffer on leader press', () => {
    const result = leader();

    expect(result.buffer).toEqual({ keys: '', time: NOW });
    expect(result.match).toBeNull();
  });

  it('starts the buffer on ? too, for anyone looking for the keys', () => {
    const started = press('?', null);

    expect(started).toEqual({ buffer: { keys: '', time: NOW }, match: null });
    expect(press('a', started.buffer, 100).match).toBe('ai-usage');
  });

  it('ignores non-leader keys when no buffer exists', () => {
    const result = press('h', null);

    expect(result.buffer).toBeNull();
    expect(result.match).toBeNull();
  });

  it('does not re-trigger leader when buffer already exists', () => {
    const { buffer } = leader();
    const result = press(LEADER_KEY, buffer, 100);

    expect(result.buffer).toBeNull();
    expect(result.match).toBeNull();
  });
});

describe('github group', () => {
  it('g alone buffers as a group prefix', () => {
    const result = pressSequence('g');

    expect(result.match).toBeNull();
    expect(result.buffer).toEqual<unknown>({ keys: 'g', time: NOW });
  });
});

describe('timeout behavior', () => {
  it('expires the buffer after the timeout window', () => {
    const { buffer } = leader();
    const result = press('h', buffer, SEQUENCE_TIMEOUT + 1);

    expect(result.match).toBeNull();
    expect(result.buffer).toBeNull();
  });

  it('still matches within the timeout window', () => {
    const { buffer } = leader();
    const result = press('h', buffer, SEQUENCE_TIMEOUT - 1);

    expect(result.match).toBe('main-menu');
  });

  it('expires mid-sequence for group combos', () => {
    const { buffer: b1 } = leader();
    const { buffer: b2 } = press('g', b1, 100);
    const result = press('p', b2, SEQUENCE_TIMEOUT + 1);

    expect(result.match).toBeNull();
    expect(result.buffer).toBeNull();
  });
});

describe('invalid sequences', () => {
  it('resets buffer on unrecognized key after leader', () => {
    expect(pressSequence('x').buffer).toBeNull();
    expect(pressSequence('x').match).toBeNull();
  });

  it('resets buffer on unrecognized key inside a group', () => {
    const { buffer: b1 } = leader();
    const { buffer: b2 } = press('g', b1, 100);
    const result = press('x', b2, 200);

    expect(result.match).toBeNull();
    expect(result.buffer).toBeNull();
  });
});

describe('keybind tree structure', () => {
  it('all leaf entries have a view', () => {
    const checkLeaves = (map: Record<string, unknown>, prefix = '') => {
      for (const [key, node] of Object.entries(map)) {
        const n = node as Record<string, unknown>;

        if ('binds' in n) {
          checkLeaves(n.binds as Record<string, unknown>, prefix + key);
        } else {
          expect(n.view, `${prefix}${key} missing view`).toBeTruthy();
          expect(pressSequence(prefix + key).match).toBe<unknown>(n.view);
        }
      }
    };

    checkLeaves(TREE);
  });
});

describe('getCompletions', () => {
  it('returns all top-level options for empty prefix (leader just pressed)', () => {
    const items = getCompletions('');
    const keys = items.map((i) => i.key);

    expect(keys).toContain('h');
    expect(keys).toContain('a');
    expect(keys).toContain('p');
    expect(keys).toContain('g');
    expect(keys).toContain('w');
    expect(keys).toContain('t');
  });

  it('marks direct entries with their label', () => {
    const items = getCompletions('');
    const home = items.find((i) => i.key === 'h');

    expect(home?.label).toBe('Home');
  });

  it('marks group entries with + prefix', () => {
    const items = getCompletions('');
    const github = items.find((i) => i.key === 'g');

    expect(github?.label).toBe('+GitHub');
  });

  it('returns github sub-items for g prefix', () => {
    const items = getCompletions('g');
    const keys = items.map((i) => i.key);

    expect(keys).toEqual(['p', 'r', 'a']);
    expect(items.find((i) => i.key === 'p')?.label).toBe('My PRs');
  });

  it('includes icons on all completion items', () => {
    for (const prefix of ['', 'g', 'w', 't']) {
      const items = getCompletions(prefix);

      for (const item of items) {
        expect(item.icon, `${prefix}${item.key} missing icon`).toBeTruthy();
        expect(item.iconColor, `${prefix}${item.key} missing iconColor`).toBeTruthy();
      }
    }
  });

  it('returns empty for a fully resolved leaf', () => {
    expect(getCompletions('h')).toEqual([]);
  });

  it('returns empty for an unknown prefix', () => {
    expect(getCompletions('x')).toEqual([]);
  });
});

describe('getGroupTitle', () => {
  it('returns Leader for empty prefix', () => {
    expect(getGroupTitle('')).toBe('Leader');
  });

  it('returns GitHub for g prefix', () => {
    expect(getGroupTitle('g')).toBe('GitHub');
  });

  it('falls back to LEADER_KEY_LABEL for unknown prefix', () => {
    expect(getGroupTitle('x')).toBe('SPC');
  });
});
