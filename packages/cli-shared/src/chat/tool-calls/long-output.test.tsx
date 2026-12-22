import { afterEach, test } from 'bun:test';

import { conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

test('opens all of a long output, and scrolls to its end', async () => {
  chat = await openChat(
    conversationFixture({
      messages: [
        {
          id: 'ran',
          role: 'tool',
          text: Array.from({ length: 90 }, (_, line) => `output line ${line + 1}.`).join('\n'),
          toolName: 'bash',
          toolCallId: 'ran',
          toolPhase: 'result',
          toolArguments: JSON.stringify({ command: 'bun test' }),
        },
      ],
    }),
  );

  const { click, enter, gone, press, sees } = chat;

  await sees('bun test');
  await press('k', { ctrl: true });
  await sees('v Full screen');
  await enter();
  await press('G');
  await sees('… 50 more lines');
  await click('… 50 more lines');
  await sees('output line 1.');
  await press('G');
  await sees('output line 90.');
  await press('g');
  await sees('output line 1.');
  await press('q');
  await gone('output line 1.');
});
