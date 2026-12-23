import type { ChatResult } from './record';

export const chatResult = (changes: Partial<ChatResult> = {}): ChatResult => ({
  name: 'todo-add',
  rep: 0,
  codemode: true,
  problems: [],
  calls: [{ name: 'todos', args: {}, via: 'model' }],
  scripts: 0,
  replies: 2,
  usage: { input: 100, output: 50, cacheRead: 1000, cacheWrite: 200 },
  cost: 0.1,
  models: ['claude-code/claude-opus-5-6'],
  seconds: 5,
  ...changes,
});
