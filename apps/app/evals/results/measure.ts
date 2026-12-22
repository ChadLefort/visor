import type { Message } from '@earendil-works/pi-ai';

const LIMIT = /usage limit|limit reached|hit your .*limit|out of credit|billing|quota/i;

export class StopRun extends Error {}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

const textOf = (content: Message['content']) =>
  typeof content === 'string'
    ? content
    : content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');

export const saidIn = (messages: readonly Message[]) =>
  messages
    .filter(({ role }) => role === 'assistant')
    .map(({ content }) => textOf(content))
    .join('\n');

export const isAnswered = (messages: readonly Message[], sent: string, from: number) => {
  const asked = messages.findIndex(
    ({ role, content }, index) =>
      index >= from && role === 'user' && textOf(content).includes(sent.slice(0, 60)),
  );

  return asked >= 0 && messages.slice(asked + 1).some(({ role }) => role === 'assistant');
};

export const measure = (messages: readonly Message[]) => {
  const replies = messages.filter((message) => message.role === 'assistant');

  const errors = replies.flatMap(({ stopReason, errorMessage }) =>
    stopReason === 'error' ? [errorMessage ?? 'a reply failed'] : [],
  );

  const limit = errors.find((error) => LIMIT.test(error));

  if (limit) throw new StopRun(limit);

  const total = (field: 'input' | 'output' | 'cacheRead' | 'cacheWrite') =>
    sum(replies.map(({ usage }) => usage[field]));

  const usage = {
    input: total('input'),
    output: total('output'),
    cacheRead: total('cacheRead'),
    cacheWrite: total('cacheWrite'),
  };

  const cost = sum(replies.map((reply) => reply.usage.cost.total));

  if (cost === 0 && usage.output > 0) {
    throw new StopRun('This model has no list price here, so its costs would all read as zero.');
  }

  return {
    replies: replies.length,
    usage,
    cost,
    models: [...new Set(replies.map(({ provider, model }) => `${provider}/${model}`))],
    errors,
  };
};
