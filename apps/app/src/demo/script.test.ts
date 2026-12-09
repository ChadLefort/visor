import { expect, it } from 'bun:test';

import type { TranscriptContext } from '@earendil-works/pi-ai';

import { COMMIT_MESSAGE_SYSTEM_PROMPT } from '~/server/git/commit-message';

import { createDemoResponder } from './script';

const respond = createDemoResponder([], 'test-chambers');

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

it('returns a deterministic commit message for commit-message generation prompts', async () => {
  const reply = await respond({
    messages: [
      { role: 'system', content: COMMIT_MESSAGE_SYSTEM_PROMPT, timestamp: 0 },
      { role: 'user', content: 'Staged summary:\n styles/site.css | 4 ++--', timestamp: 0 },
    ],
  } as unknown as TranscriptContext);

  expect(reply.stopReason).toBe('stop');
  expect(reply.content).toEqual([{ type: 'text', text: 'Make chamber grid responsive on phones' }]);
});
