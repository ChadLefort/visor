import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';

import { parseNewChat } from '~/server/chats/actions';
import type { Application } from '~/server/runtime/application';
import { BoardDoc } from '~/server/workflow/documents';

import { demoIdle } from './idle';

/** The long chat's first message and so its title, which the iPhone bench finds it by. */
export const LONG_CHAT_TITLE = 'Walk me through every test chamber';

export const LONG_CHAT_TURNS = 300;

/** What the long chat's last reply starts with, so a reader knows its latest turn has drawn. */
export const longChatReply = (turn: number) => `Chamber ${turn} is ready for testing.`;

const reply = (turn: number) =>
  [
    longChatReply(turn),
    '',
    `- **Portals**: both surfaces in chamber ${turn} are calibrated.`,
    `- **Turrets**: ${turn % 3} still face the exit, so the route goes around them.`,
    '',
    turn % 4 === 0
      ? 'The cake delivery for this chamber is still pending. I asked again and will check after lunch.'
      : 'Nothing else changed since the last run.',
  ].join('\n');

/**
 * A chat with `LONG_CHAT_TURNS` turns of history, each the owner's question and a short markdown
 * reply, stored as entries rather than run through the model so seeding takes a moment.
 */
export const seedLongChat = async (app: Application) => {
  const { key } = await app.chats.createChat(
    parseNewChat({ content: LONG_CHAT_TITLE, mode: 'folder' }),
  );

  await demoIdle(app);

  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];

  if (!id) throw new Error(`No conversation for ${key}.`);

  const started = Date.now() - LONG_CHAT_TURNS * 60_000;

  await app.harness.commit(async (tx) => {
    for (let turn = 1; turn <= LONG_CHAT_TURNS; turn += 1) {
      const timestamp = started + turn * 60_000;

      await tx.appendEntry(id, {
        kind: 'demo.turn',
        model: [{ role: 'user', content: `What about chamber ${turn}?`, timestamp }],
      });
      await tx.appendEntry(id, {
        kind: 'demo.turn',
        model: [fauxAssistantMessage(reply(turn), { timestamp: timestamp + 5000 })],
      });
    }
  }, BACKGROUND_CONTEXT);
};
