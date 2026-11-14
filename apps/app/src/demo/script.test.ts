import { expect, it } from 'bun:test';

import type { TranscriptContext } from '@earendil-works/pi-ai';

import { createDemoResponder } from './script';

const respond = createDemoResponder([]);

const transcript = (content: string) =>
  ({ messages: [{ role: 'user', content, timestamp: 0 }] }) as unknown as TranscriptContext;

it('works a local task like a ticket, starting with a checklist', async () => {
  const reply = await respond(
    transcript('You are working on the local task task-1: Plan\n\n## Stage: research'),
  );

  expect(reply.stopReason).toBe('toolUse');
  expect(JSON.stringify(reply.content)).toContain('"name":"checklist"');
});

it('follows the stage script when the workflow names a stage', async () => {
  const reply = await respond(transcript('TEST-409\n\n## Stage: research'));

  expect(reply.stopReason).toBe('toolUse');
});

it('gives a chat that asks to explain at length the same reply of about 5 KB', async () => {
  const replies = await Promise.all([
    respond(transcript('Explain it at length.')),
    respond(transcript('Please explain it at length, step by step.')),
  ]);

  const [first, second] = replies.map((reply) => JSON.stringify(reply.content));

  expect(first).toBe(second);
  expect(first.length).toBeGreaterThan(4500);
  expect(first.length).toBeLessThan(5500);
});
