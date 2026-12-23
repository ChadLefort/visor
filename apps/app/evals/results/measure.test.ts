import { describe, expect, test } from 'bun:test';

import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import { isAnswered, measure, StopRun } from './measure';

const reply = (output: number, total: number) => {
  const message = fauxAssistantMessage('done');

  return {
    ...message,
    usage: { ...message.usage, output, cost: { ...message.usage.cost, total } },
  };
};

const asked = (content: string) => ({ role: 'user', content, timestamp: 0 }) as const;

describe('measure', () => {
  test('adds up every reply', () => {
    const { replies, usage, cost } = measure([asked('hi'), reply(10, 0.25), reply(30, 0.5)]);

    expect({ replies, output: usage.output, cost }).toEqual({ replies: 2, output: 40, cost: 0.75 });
  });

  test('stops the run when the model has no price', () => {
    expect(() => measure([reply(10, 0)])).toThrow(StopRun);
  });

  test('stops the run at a usage limit, and not at another error', () => {
    const failed = (errorMessage: string) => [
      { ...reply(1, 0.1), stopReason: 'error' as const, errorMessage },
    ];

    expect(() => measure(failed('Claude usage limit reached, resets at 5pm'))).toThrow(StopRun);
    expect(measure(failed('the connection closed')).errors).toEqual(['the connection closed']);
  });
});

test('a message is answered once a reply follows it, not one from an earlier turn', () => {
  const first = [asked('turn it on'), reply(1, 1)];

  expect(isAnswered(first, 'turn it on', 0)).toBe(true);
  expect(isAnswered([...first, asked('turn it on')], 'turn it on', first.length)).toBe(false);
});
