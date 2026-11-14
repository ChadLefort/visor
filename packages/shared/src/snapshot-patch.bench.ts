import { applyPatch, splitChanges } from './snapshot-patch';

// A conversation of 40 settled messages while a reply streams: the next value's partial reply is a
// few words longer, about 5 KB in all.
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
  usage: { input: 18_400, output: 1_250 },
  status: 'running',
});

const before = conversation(reply.slice(0, -40));
const after = conversation(reply);
const held = splitChanges(undefined, before, 'messages', messages, true).held;
const patch: unknown = JSON.parse(splitChanges(held, after, 'messages', messages, true).data ?? '');

export const benchmarks: Record<string, () => unknown> = {
  'snapshot-patch: split 5 KB tail': () => splitChanges(held, after, 'messages', messages, true),
  'snapshot-patch: apply': () => applyPatch(before, patch, 'messages'),
};
