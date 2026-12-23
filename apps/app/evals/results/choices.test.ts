import { expect, test } from 'bun:test';

import { chatResult } from './chat-result.fixture';
import { scriptUse, scriptUseBySize } from './choices';

const call = { name: 'read', args: {}, via: 'script' } as const;

test('counts misses and overuse only where code mode was offered', () => {
  const chats = [
    chatResult({ script: 'better', scripts: 2 }),
    chatResult({ script: 'better' }),
    chatResult({ script: 'better', codemode: false }),
    chatResult({ script: 'worse', scripts: 1 }),
  ];

  expect(scriptUse(chats)).toEqual([
    { kind: 'better', count: 1, of: 2 },
    { kind: 'worse', count: 1, of: 1 },
  ]);
});

test('sorts chats by how many calls they made, scripts’ calls included', () => {
  const sized = (length: number, scripts: number) =>
    chatResult({ calls: Array.from({ length }, () => call), scripts });

  const chats = [sized(0, 0), sized(1, 0), sized(3, 1), sized(4, 0), sized(6, 1), sized(7, 1)];

  expect(scriptUseBySize(chats).map(({ count, of }) => [count, of])).toEqual([
    [0, 2],
    [1, 1],
    [1, 2],
    [1, 1],
  ]);
});
