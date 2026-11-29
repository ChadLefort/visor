import { expect, test } from 'bun:test';

import { ownerKeys } from './keys';

const bind = (keys: string[], action: string, line: number, args?: Record<string, unknown>) => ({
  keys,
  action,
  source: `init.lua:${line}`,
  ...(args ? { args } : {}),
});

test('a plain letter reads better than the same letter with Shift', () => {
  const { keys } = ownerKeys({
    bindings: [
      bind(['ctrl+b', 'p'], 'client.tab.previous', 105),
      bind(['ctrl+b', 'shift+p'], 'client.tab.previous', 106),
      bind(['alt+shift+h'], 'client.tab.previous', 107),
      bind(['ctrl+b', 'shift+c'], 'session_new_numbered', 140),
    ],
  });

  expect(keys['previous-tab']).toEqual(['ctrl+b', 'p']);
  // With no plain c for it, the shifted one is the owner's key.
  expect(keys['new-session']).toEqual(['ctrl+b', 'shift+c']);
});

test('popups keep the order the config gives them', () => {
  const { popups } = ownerKeys({
    bindings: [
      bind(['cmd+a'], 'popup', 86, { name: 'usage' }),
      bind(['cmd+g'], 'popup', 84, { name: 'lazygit' }),
    ],
  });

  expect(popups).toEqual(['lazygit', 'usage']);
});
