import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { mascotPng } from '@visor/brand/image.node';

import { parseNewChat } from '~/server/chats/actions';
import type { Application } from '~/server/runtime/application';
import { BoardDoc } from '~/server/workflow/documents';

import { demoIdle } from './idle';

type Message = TranscriptContext['messages'][number];

type ToolResult = Extract<Message, { role: 'toolResult' }>;

/** The long chat's first message and so its title, which the iPhone bench finds it by. */
export const LONG_CHAT_TITLE = 'Walk me through every test chamber';

export const LONG_CHAT_TURNS = 300;

/** What the long chat's last reply starts with, so a reader knows its latest turn has drawn. */
export const longChatReply = (turn: number) => `Chamber ${turn} is ready for testing.`;

const notesOf = (turn: number) => `chambers/${turn}.md`;

const notes = (turn: number) =>
  Array.from(
    { length: 16 },
    (_, line) =>
      `${line + 1}\tSurface ${line + 1}: ${(turn + line) % 3 === 0 ? 'portable' : 'panel'} at ${(turn * 7 + line * 11) % 90} degrees`,
  ).join('\n');

const turrets = (turn: number) =>
  Array.from(
    { length: 6 },
    (_, index) =>
      `${notesOf(turn)}:${index * 3 + 2}: turret ${index + 1} faces the ${['exit', 'door', 'ledge'][index % 3]}`,
  ).join('\n');

// oxlint-disable-next-line visor/comments
// Screenshot-sized, as a chat keeps them, and each one different, so the phone decodes every one.
const screenshot = (turn: number) =>
  Buffer.from(
    mascotPng({ width: 1200, height: 1800, mark: 64 * (4 + ((turn / 25) % 8)) }),
  ).toString('base64');

const reply = (turn: number) =>
  [
    longChatReply(turn),
    '',
    `- **Portals**: both surfaces in chamber ${turn} are calibrated.`,
    `- **Turrets**: ${turn % 3} still face the exit, so the route goes around them.`,
    `  - The nearest one sits ${(turn % 7) + 2} m from the door.`,
    ...(turn % 3 === 0 ? ['', '- [x] Portal surfaces checked', '- [ ] Cake delivered'] : []),
    ...(turn % 4 === 0
      ? ['', '```ts', `export const chamber${turn} = { turrets: ${turn % 3}, cake: false };`, '```']
      : []),
    ...(turn % 10 === 0
      ? [
          '',
          '| Surface | Kind | Angle |',
          '| --- | --- | --- |',
          '| 1 | panel | 30 |',
          '| 2 | portable | 45 |',
        ]
      : []),
    '',
    turn % 4 === 0
      ? 'The cake delivery for this chamber is still pending. I asked again and will check after lunch.'
      : 'Nothing else changed since the last run.',
  ].join('\n');

const result = (
  toolCallId: string,
  toolName: string,
  content: ToolResult['content'],
  timestamp: number,
): ToolResult => ({ role: 'toolResult', toolCallId, toolName, content, isError: false, timestamp });

const turnMessages = (turn: number, at: number): Message[] => {
  const id = (name: string) => `chamber-${turn}-${name}`;
  const path = notesOf(turn);

  const messages: Message[] = [
    { role: 'user', content: `What about chamber ${turn}?`, timestamp: at },
    fauxAssistantMessage(
      [
        fauxText(`Reading the notes for chamber ${turn}.`),
        fauxToolCall('read', { path }, { id: id('read') }),
        fauxToolCall('bash', { command: `rg -n turret ${path}` }, { id: id('turrets') }),
      ],
      { stopReason: 'toolUse', timestamp: at + 1000 },
    ),
    result(id('read'), 'read', [{ type: 'text', text: notes(turn) }], at + 2000),
    result(id('turrets'), 'bash', [{ type: 'text', text: turrets(turn) }], at + 2000),
  ];

  if (turn % 5 === 0) {
    const edits = [{ oldText: 'turret 1 faces the exit', newText: 'turret 1 faces the wall' }];

    messages.push(
      fauxAssistantMessage(
        [
          fauxText('Turning one turret away from the exit.'),
          fauxToolCall('edit', { path, edits }, { id: id('edit') }),
        ],
        { stopReason: 'toolUse', timestamp: at + 3000 },
      ),
      result(id('edit'), 'edit', [{ type: 'text', text: `Edited ${path}.` }], at + 3500),
    );
  }

  if (turn % 25 === 0) {
    messages.push(
      fauxAssistantMessage(
        [
          fauxText('Checking the chamber board on a phone.'),
          fauxToolCall(
            'screen',
            { action: 'snapshot', screen: 'chamber-board' },
            { id: id('screen') },
          ),
        ],
        { stopReason: 'toolUse', timestamp: at + 4000 },
      ),
      result(
        id('screen'),
        'screen',
        [{ type: 'image', data: screenshot(turn), mimeType: 'image/png' }],
        at + 4500,
      ),
    );
  }

  return [...messages, fauxAssistantMessage(reply(turn), { timestamp: at + 5000 })];
};

// oxlint-disable-next-line visor/comments
/**
 * A chat with `LONG_CHAT_TURNS` turns of history, stored as entries rather than run through the
 * model so seeding takes a moment.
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
      for (const message of turnMessages(turn, started + turn * 60_000)) {
        await tx.appendEntry(id, { kind: 'demo.turn', model: [message] });
      }
    }
  }, BACKGROUND_CONTEXT);
};
