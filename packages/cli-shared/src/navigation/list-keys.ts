import { useRef } from 'react';

export type ListAction =
  'next' | 'prev' | 'page-down' | 'page-up' | 'select' | 'back' | 'first' | 'last';

type ListKey = { name: string; ctrl: boolean; shift: boolean };

const LIST_KEYS: Record<string, ListAction> = {
  j: 'next',
  down: 'next',
  k: 'prev',
  up: 'prev',
  'ctrl+d': 'page-down',
  pagedown: 'page-down',
  'ctrl+u': 'page-up',
  pageup: 'page-up',
  l: 'select',
  return: 'select',
  h: 'back',
  q: 'back',
  escape: 'back',
};

const SEARCH_KEYS = new Set(['down', 'up', 'ctrl+d', 'ctrl+u', 'return']);

const keyNames = ({ name, ctrl }: ListKey) => (ctrl ? [`ctrl+${name}`, name] : [name]);

export const searchListAction = (key: ListKey) => {
  const name = keyNames(key).find((candidate) => SEARCH_KEYS.has(candidate));

  return name ? LIST_KEYS[name] : undefined;
};

export const useListKeys = () => {
  const pendingG = useRef(false);

  return (key: ListKey): ListAction | undefined => {
    const g = key.name === 'g' && !key.shift;
    const first = g && pendingG.current;

    pendingG.current = g && !first;

    if (first) return 'first';

    if (key.name === 'g' && key.shift) return 'last';

    return keyNames(key)
      .map((name) => LIST_KEYS[name])
      .find(Boolean);
  };
};
