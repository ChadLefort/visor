import { expect, it } from 'bun:test';

import { ModelCallSchema } from './call';

const many = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

const reads = (messages: unknown[]) =>
  ModelCallSchema.safeParse({
    fast: false,
    call: { model: { provider: 'openai', id: 'gpt' }, context: { messages }, options: {} },
  }).success;

const system = (changes: Record<string, unknown>) => ({
  role: 'system',
  content: '',
  timestamp: 1,
  ...changes,
});

const user = (content: unknown = 'Hi') => ({ role: 'user', content, timestamp: 1 });

const tool = (name: string, properties = 10) => ({
  name,
  description: 'Does something.',
  parameters: {
    type: 'object',
    properties: Object.fromEntries(many(properties, (index) => [`p${index}`, { type: 'string' }])),
  },
});

const words = (count: number) => many(count, () => ({ type: 'text', text: 'word' }));

it('reads a chat far bigger than real ones', () => {
  const messages = [
    system({ toolsAdded: many(300, (index) => tool(`mcp__server__tool-${index}`)) }),
    ...many(100, (index) =>
      system({ toolsRemoved: [{ name: `t${index}` }], toolsAdded: [tool(`t${index}`)] }),
    ),
    ...many(5000, () => user(words(3))),
  ];

  expect(reads(messages)).toBe(true);
});

it.each<[string, unknown[]]>([
  ['messages', many(20_001, () => user())],
  ['blocks in one message', [user(words(20_001))]],
  ['blocks in all messages', many(5000, () => user(words(5)))],
  ['system messages', many(2001, () => system({ content: 'Hi' }))],
  ['messages that add tools', many(501, () => system({ toolsAdded: [tool('same')] }))],
  ['removed tools', [system({ toolsRemoved: many(1001, (index) => ({ name: `t${index}` })) })]],
  ['added tools', [system({ toolsAdded: many(1001, (index) => tool(`t${index}`, 1)) })]],
  ['properties of a tool', [system({ toolsAdded: [tool('wide', 5000)] })]],
  ['tool definitions', [system({ toolsAdded: many(60, (index) => tool(`t${index}`, 3000)) })]],
  ['letters in a tool’s name', [system({ toolsRemoved: [{ name: 'n'.repeat(129) }] })]],
  ['values of any kind', many(500_000, () => ({}))],
])('refuses a call with too many %s', (_, messages) => {
  expect(reads(messages)).toBe(false);
});
