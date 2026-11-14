import type { Section, ViewTable } from '../app/definition';
import { viewNames } from '../app/sections';
import type { Paint } from '../theme/colors';
import type { ViewName } from '../types/view';

export const LEADER_KEY = 'space';
const LEADER_KEY_LABEL = 'SPC';

/** Space starts a leader sequence, and so does ?, for help when you don't know the keys. */
export const isLeaderKey = (key: string) => key === LEADER_KEY || key === '?';
export const SEQUENCE_TIMEOUT = 5000;
export const WHICH_KEY_DELAY = 300;

type KeybindLeaf = {
  view: ViewName;
  label: string;
  icon: string;
  iconColor: Paint;
};

type KeybindGroup = {
  label: string;
  icon: string;
  iconColor: Paint;
  binds: LeaderTree;
};

export type LeaderTree = Record<string, KeybindLeaf | KeybindGroup>;

const isGroup = (node: KeybindLeaf | KeybindGroup): node is KeybindGroup => 'binds' in node;

/** A build's leader keys, from its views' own; a group takes its name from its views' section. */
export const leaderTree = (views: ViewTable, sections: readonly Section[]): LeaderTree => {
  const tree: LeaderTree = {};
  const sectionsById = new Map(sections.map((section) => [section.id, section]));

  for (const name of viewNames(views)) {
    const spec = views[name];
    const leader = spec?.leader;

    if (!leader) continue;

    const leaf = {
      view: name,
      label: leader.label,
      icon: leader.icon,
      iconColor: leader.iconColor,
    };

    for (const [first = '', second] of leader.keys) {
      const node = tree[first];

      if (!second) {
        tree[first] = leaf;
      } else if (node && isGroup(node)) {
        node.binds[second] = leaf;
      } else {
        const { label, icon, iconColor } = sectionsById.get(spec.section ?? '') ?? leader;

        tree[first] = { label, icon, iconColor, binds: { [second]: leaf } };
      }
    }
  }

  return tree;
};

export type SequenceBuffer = { keys: string; time: number } | null;

type WhichKeyItem = {
  key: string;
  label: string;
  icon: string;
  iconColor: Paint;
};

export const getGroupTitle = (tree: LeaderTree, prefix: string): string => {
  if (!prefix) return 'Leader';

  let current = tree;

  for (const char of prefix) {
    const node = current[char];

    if (!node || !isGroup(node)) return LEADER_KEY_LABEL;

    if (char === prefix[prefix.length - 1]) return node.label;

    current = node.binds;
  }

  return LEADER_KEY_LABEL;
};

const resolveLevel = (tree: LeaderTree, keys: string): LeaderTree | null => {
  let current = tree;

  for (const char of keys) {
    const node = current[char];

    if (!node || !isGroup(node)) return null;

    current = node.binds;
  }

  return current;
};

const flattenTree = (tree: LeaderTree, prefix = ''): Record<string, KeybindLeaf> => {
  const result: Record<string, KeybindLeaf> = {};

  for (const [key, node] of Object.entries(tree)) {
    const path = prefix + key;

    if (isGroup(node)) {
      Object.assign(result, flattenTree(node.binds, path));
    } else {
      result[path] = node;
    }
  }

  return result;
};

export const getCompletions = (tree: LeaderTree, prefix: string): WhichKeyItem[] => {
  const level = resolveLevel(tree, prefix);

  if (!level) return [];

  return Object.entries(level).map(([key, node]) => ({
    key,
    label: isGroup(node) ? `+${node.label}` : node.label,
    icon: node.icon,
    iconColor: node.iconColor,
  }));
};

export const processKeybind = (
  tree: LeaderTree,
  key: string,
  buffer: SequenceBuffer,
  now: number,
): { buffer: SequenceBuffer; match: ViewName | null } => {
  if (isLeaderKey(key) && !buffer) {
    return { buffer: { keys: '', time: now }, match: null };
  }

  if (!buffer || now - buffer.time > SEQUENCE_TIMEOUT) {
    return { buffer: null, match: null };
  }

  const sequence = buffer.keys + key;
  const leaf = flattenTree(tree)[sequence];

  if (leaf) return { buffer: null, match: leaf.view };

  if (resolveLevel(tree, sequence)) {
    return { buffer: { keys: sequence, time: buffer.time }, match: null };
  }

  return { buffer: null, match: null };
};
