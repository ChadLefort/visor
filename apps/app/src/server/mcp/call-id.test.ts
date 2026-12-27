import { expect, test } from 'bun:test';

import { isMcpCall, mcpParent, newMcpKey } from './call-id';

test('a client’s own call is told from a script’s, and from what a client’s script calls', () => {
  expect(isMcpCall(`turn-1/${newMcpKey()}`)).toBe(true);
  expect(isMcpCall(`${mcpParent('42')}/call`)).toBe(true);
  expect(isMcpCall('turn-1/3')).toBe(false);
  expect(isMcpCall(`turn-1/${newMcpKey()}/3`)).toBe(false);
  expect(isMcpCall(`${mcpParent('42')}/call/3`)).toBe(false);
});
