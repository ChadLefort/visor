import { expect, it } from 'bun:test';

import { turnMessages } from './messages';

// The step as agy 1.5.2 reported a call to Visor's Home Assistant tool.
const step = {
  type: 'tool',
  id: 'call:6',
  title: 'visor_home_assistant',
  kind: 'other',
  status: 'completed',
  input: {
    arguments: { action: 'list_entities', domain: 'light' },
    action: 'list_entities',
    domain: 'light',
  },
  output: 'Home Assistant light listing',
};

it("shows a call to one of Visor's tools as that tool, with what it was called with", () => {
  const [call] = turnMessages({ steps: [step] }, 'turn');

  expect(call?.toolName).toBe('home_assistant');
  expect(JSON.parse(call?.toolArguments ?? '{}')).toEqual({
    action: 'list_entities',
    domain: 'light',
  });
});
