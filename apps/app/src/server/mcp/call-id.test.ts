import { expect, test } from 'bun:test';

import { fromScript, mcpParent, newMcpKey } from './call-id';

const scripted = (callId: string) => fromScript({ caller: 'tools', callId });

test('a client’s own call is told from a script’s, and from what a client’s script calls', () => {
  expect(scripted(`turn-1/${newMcpKey()}`)).toBe(false);
  expect(scripted(`${mcpParent('42')}/call`)).toBe(false);
  expect(scripted('turn-1/3')).toBe(true);
  expect(scripted(`turn-1/${newMcpKey()}/3`)).toBe(true);
  expect(scripted(`${mcpParent('42')}/call/3`)).toBe(true);
});
