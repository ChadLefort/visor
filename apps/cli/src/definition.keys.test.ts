import { expect, it } from 'bun:test';

import { homeSection } from '@visor/cli-shared/app/sections';
import {
  getCompletions,
  LEADER_KEY,
  leaderTree,
  processKeybind,
} from '@visor/cli-shared/which-key/keybind-sequences';
import type { LeaderTree } from '@visor/cli-shared/which-key/keybind-sequences';

import { definition } from '~/definition';

const TREE = leaderTree(definition.views, [homeSection, ...definition.sections.flat()]);

const pressSequence = (keys: string) => {
  let { buffer, match } = processKeybind(TREE, LEADER_KEY, null, 0);

  for (const key of keys) ({ buffer, match } = processKeybind(TREE, key, buffer, 0));

  return match;
};

it('opens the view of every leaf in the keymap by its keys', () => {
  const checkLeaves = (map: LeaderTree, prefix = '') => {
    for (const [key, node] of Object.entries(map)) {
      if ('binds' in node) {
        checkLeaves(node.binds, prefix + key);
      } else {
        expect(pressSequence(prefix + key), `${prefix}${key}`).toBe(node.view);
      }
    }
  };

  checkLeaves(TREE);
});

it('gives every completion an icon and its color', () => {
  const groups = Object.entries(TREE).flatMap(([key, node]) => ('binds' in node ? [key] : []));

  for (const prefix of ['', ...groups]) {
    for (const item of getCompletions(TREE, prefix)) {
      expect(item.icon, `${prefix}${item.key} missing icon`).toBeTruthy();
      expect(item.iconColor, `${prefix}${item.key} missing iconColor`).toBeTruthy();
    }
  }
});
