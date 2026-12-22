import { afterEach, test } from 'bun:test';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

test('a message that ran a skill opens to show what the skill says', async () => {
  const text = [
    '<skill name="unslop" location="/skills/unslop/SKILL.md">',
    'References are relative to /skills/unslop.',
    '',
    'Remove filler words.',
    '</skill>',
    '',
    'Clean up the docs',
  ].join('\n');

  chat = await openChat(conversationFixture({ messages: [{ id: 'asked', role: 'user', text }] }));

  const { enter, gone, press, sees } = chat;

  await sees('Clean up the docs');
  await gone('Remove filler words.');
  await press('k', { ctrl: true });
  await sees('enter Open');
  await enter();
  await sees('/skills/unslop/SKILL.md');
  await sees('Remove filler words.');
});
test('a stage starts with the ticket it is for, and folds its instructions', async () => {
  chat = await openChat(
    conversationFixture({
      ticket: { ...chatTicket, stages: [{ id: 'plan', name: 'Plan' }] },
      messages: [
        {
          id: 'stage',
          role: 'user',
          text: 'Write the plan to plan.md.',
          source: 'workflow',
          workflow: {
            stage: 'plan',
            ticket: { key: 'PROJ-7', summary: 'Keep the redirect', description: 'Login loses it.' },
          },
        },
      ],
    }),
  );

  const { enter, gone, press, sees } = chat;

  await sees('PROJ-7: Keep the redirect');
  await sees('Workflow · Plan');
  await sees('Login loses it.');
  await sees('Stage instructions');
  await gone('Write the plan to plan.md.');
  await press('k', { ctrl: true });
  await sees('enter Open');
  await enter();
  await sees('Write the plan to plan.md.');
});
