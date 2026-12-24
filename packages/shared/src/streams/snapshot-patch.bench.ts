import { applyPatch, splitChanges } from './snapshot-patch';

const message = (index: number) => ({
  id: `message-${index}`,
  role: index % 2 ? 'assistant' : 'user',
  text: `Message ${index}: ${'the pricing card wraps on narrow screens. '.repeat(8)}`,
});

const messages = Array.from({ length: 40 }, (_, index) => message(index));
const reply = 'The layout fix moves the price under the plan name on small screens. '.repeat(72);

const conversation = (partial: string) => ({
  messages,
  partial,
  tools: [],
  usage: { input: 18_400, output: 1250 },
  status: 'running',
});

const before = conversation(reply.slice(0, -40));
const after = conversation(reply);
const held = splitChanges(undefined, before, 'messages', messages, { stable: true }).held;

const patch: unknown = JSON.parse(
  splitChanges(held, after, 'messages', messages, { stable: true }).data ?? '',
);

export const benchmarks: Record<string, () => unknown> = {
  'snapshot-patch: split 5 KB tail': () =>
    splitChanges(held, after, 'messages', messages, { stable: true }),
  'snapshot-patch: apply': () => applyPatch(before, patch, 'messages'),
};
