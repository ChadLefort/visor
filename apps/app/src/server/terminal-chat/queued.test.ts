import { expect, jest, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import type { TranscriptQueue } from './adapters/types';
import { createQueuedPrompts } from './queued';

const user = (id: string, text: string): Message => ({ id, role: 'user', text });
const reply = (id: string): Message => ({ id, role: 'assistant', text: 'Working on it.' });

const pane = 'rex:session:block';

const watched = () => {
  const queued = createQueuedPrompts();
  const stop = queued.follow(pane, () => {});

  const shown = (messages: Message[]) =>
    queued.observe(pane, 's1', messages).map(({ text }) => text);

  return { queued, stop, shown };
};

test('clears a message the agent takes after a long turn has scrolled every earlier one away', () => {
  const { queued, shown } = watched();
  const turn = Array.from({ length: 40 }, (_, index) => reply(`r${index}`));

  shown([user('u1', 'Check the build'), reply('r-start')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(shown([reply('r-start'), ...turn.slice(0, 20)])).toEqual(['Also deploy']);
  expect(shown(turn.slice(19))).toEqual(['Also deploy']);
  expect(shown([...turn.slice(21), user('u2', 'Also deploy')])).toEqual([]);
});

test('drops what waited once the chat reopens on a transcript that has moved past it', () => {
  const { queued, stop, shown } = watched();

  shown([user('u1', 'Check the build'), reply('r1')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  stop();
  queued.follow(pane, () => {});

  expect(shown([reply('r50'), reply('r51')])).toEqual([]);
});

test('clears the message that landed when the agent takes them out of order', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  queued.queue(pane, { text: 'And tell me\nwhen', images: 0 });

  expect(shown([user('u1', 'Check the build'), user('u2', 'And tell me when')])).toEqual([
    'Also deploy',
  ]);
});

test('clears the oldest message when what lands reads differently, as an image alone does', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: '', images: 1 });
  queued.queue(pane, { text: 'Then this', images: 0 });

  expect(shown([user('u1', 'Check the build'), user('u2', '[Image #1]')])).toEqual(['Then this']);
});

test('clears every queued message that a harness merges into one landed user message', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'I mean pi', images: 0 });
  queued.queue(pane, { text: 'Also wire alt+m for send now', images: 1 });
  queued.queue(pane, { text: 'Wait for later', images: 0 });

  expect(
    shown([user('u1', 'Check the build'), user('u2', 'I mean pi\nAlso wire alt+m for send now')]),
  ).toEqual(['Wait for later']);
});

test('keeps a duplicate queued message when only one copy landed', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'go', images: 0 });
  queued.queue(pane, { text: 'go', images: 0 });

  expect(shown([user('u1', 'Check the build'), user('u2', 'go')])).toEqual(['go']);
});

test('keeps a short queued message whose text only appears inside a word of another message', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'look into the build', images: 0 });
  queued.queue(pane, { text: 'ok', images: 0 });

  expect(shown([user('u1', 'Check the build'), user('u2', 'look into the build')])).toEqual(['ok']);
});

test('clears merged image-only and text prompts without consuming an unrelated image-only prompt', () => {
  const { queued, shown } = watched();
  const image = { data: 'abc', mimeType: 'image/png' as const };

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: '', images: 1 });
  queued.queue(pane, { text: 'Explain this', images: 1 });

  expect(
    shown([
      user('u1', 'Check the build'),
      { id: 'u2', role: 'user', text: 'Explain this', images: [image] },
    ]),
  ).toEqual(['']);

  queued.queue(pane, { text: 'And this', images: 0 });

  expect(
    shown([
      user('u1', 'Check the build'),
      { id: 'u2', role: 'user', text: 'Explain this', images: [image] },
      { id: 'u3', role: 'user', text: 'And this', images: [image] },
    ]),
  ).toEqual([]);
});

test('counts nothing new from a view that reads further back', () => {
  const { queued, shown } = watched();

  shown([reply('r5'), user('u6', 'Check the build'), reply('r6')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(
    shown([user('u1', 'Earlier'), reply('r5'), user('u6', 'Check the build'), reply('r6')]),
  ).toEqual(['Also deploy']);
});

test('keeps what waits while the chat reopens, and drops it when the pane changes session', () => {
  const { queued, stop, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  stop();
  queued.follow(pane, () => {});

  expect(shown([user('u1', 'Check the build')])).toEqual(['Also deploy']);
  expect(queued.observe(pane, 's2', [user('v1', 'Another session')])).toEqual([]);
});

test('clears a message a subagent took only when its text is the same', () => {
  const { queued, shown } = watched();

  const agents = (messages: Message[]) =>
    queued.observeAgents(pane, 's1', messages).map(({ text }) => text);

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'Is Lighthouse enough?', images: 0 });
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(agents([user('t1', 'Find the routes'), user('t2', 'Also deploy now')])).toEqual([
    'Is Lighthouse enough?',
    'Also deploy',
  ]);
  expect(agents([user('t1', 'Find the routes'), user('t3', 'Is  Lighthouse\nenough?')])).toEqual([
    'Also deploy',
  ]);
  expect(queued.observeAgents(pane, 's2', [user('t4', 'Also deploy')])).toEqual([]);
  expect(shown([user('u1', 'Check the build')])).toEqual(['Also deploy']);
});

test('says since when a message waits, so only subagents written since need reading', () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);

  expect(queued.waitingSince(pane)).toBeUndefined();

  const before = Date.now();

  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(queued.waitingSince(pane)).toBeGreaterThanOrEqual(before);

  shown([user('u1', 'Check the build'), user('u2', 'Also deploy')]);

  expect(queued.waitingSince(pane)).toBeUndefined();
});

test('sends now once for the same waiting messages, and again when another joins them', async () => {
  const { queued, shown } = watched();
  let pressed = 0;
  const press = () => queued.sendNow(pane, () => (pressed += 1), false);

  shown([user('u1', 'Check the build')]);
  await press();
  expect(pressed).toBe(0);

  queued.queue(pane, { text: 'Also deploy', images: 0 });
  await press();
  await press();
  expect(pressed).toBe(1);

  queued.queue(pane, { text: 'And tell me when', images: 0 });
  await press();
  expect(pressed).toBe(2);
});

test('lets send now be pressed again when the keys never reached the agent', async () => {
  const { queued, shown } = watched();
  let pressed = 0;

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  await expect(
    queued.sendNow(
      pane,
      () => {
        throw new Error('The pane closed.');
      },
      false,
    ),
  ).rejects.toThrow('The pane closed.');
  await queued.sendNow(pane, () => (pressed += 1), false);
  expect(pressed).toBe(1);
});

test('sends the rest of what waited, one press as each lands, when a press takes only one', async () => {
  const { queued, shown } = watched();
  const asked = [user('u1', 'Check the build')];
  let pressed = 0;

  shown(asked);
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  queued.queue(pane, { text: 'And tell me when', images: 0 });
  await queued.sendNow(pane, () => (pressed += 1), true);
  expect(pressed).toBe(1);

  asked.push(user('u2', 'Also deploy'));
  expect(shown(asked)).toEqual(['And tell me when']);
  expect(pressed).toBe(2);

  queued.queue(pane, { text: 'Then rest', images: 0 });
  asked.push(user('u3', 'And tell me when'));
  expect(shown(asked)).toEqual(['Then rest']);
  expect(pressed).toBe(2);
});

test('waits for another press when the one press takes everything', async () => {
  const { queued, shown } = watched();
  const asked = [user('u1', 'Check the build')];
  let pressed = 0;

  shown(asked);
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  queued.queue(pane, { text: 'And tell me when', images: 0 });
  await queued.sendNow(pane, () => (pressed += 1), false);

  asked.push(user('u2', 'Also deploy'));
  shown(asked);
  expect(pressed).toBe(1);
});

test("keeps a message queued when what lands is another agent's report", () => {
  const { queued, shown } = watched();

  shown([user('u1', 'Check the build')]);
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(
    shown([
      user('u1', 'Check the build'),
      { ...user('p1', 'The popup is ready'), source: 'agent' },
    ]),
  ).toEqual(['Also deploy']);
});

const logged = (
  received: string[],
  waiting: string[] = [],
  handedBack = false,
): TranscriptQueue => {
  const sent = received.map((text, index) => ({ id: `m${index}`, text, images: 0 }));

  return {
    received: sent,
    waiting: sent
      .filter(({ text }) => waiting.includes(text))
      .map((prompt) => ({ at: 0, prompt: { ...prompt, ...(handedBack ? { handedBack } : {}) } })),
  };
};

const watchedLog = () => {
  const { queued, stop } = watched();

  const shown = (log: TranscriptQueue, session = 's1') =>
    queued
      .observe(pane, session, [], log)
      .map(({ text, sending, handedBack }) =>
        [text, sending && 'sending', handedBack && 'handed back'].filter(Boolean).join(', '),
      );

  return { queued, stop, shown };
};

test("shows what the agent's log says waits, and a message as on its way until the log has it", () => {
  const { queued, shown } = watchedLog();

  expect(shown(logged(['Check the build', 'From the terminal'], ['From the terminal']))).toEqual([
    'From the terminal',
  ]);

  queued.queue(pane, { text: 'Also deploy', images: 0 });
  expect(shown(logged(['Check the build', 'From the terminal']))).toEqual(['Also deploy, sending']);
  expect(
    shown(logged(['Check the build', 'From the terminal', 'Also deploy'], ['Also deploy'])),
  ).toEqual(['Also deploy']);
  expect(shown(logged(['Check the build', 'From the terminal', 'Also deploy']))).toEqual([]);
});

test("knows a message is taken once the agent's log has it", () => {
  const { queued, shown } = watchedLog();

  shown(logged(['Check the build']));

  const sending = queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(sending.taken()).toBe(false);

  shown(logged(['Check the build', 'Also deploy'], ['Also deploy']));
  expect(sending.taken()).toBe(true);
});

test('offers send now only for what the log says waits, not a message on its way or handed back', () => {
  const { queued, shown } = watchedLog();

  shown(logged(['Check the build']));
  queued.queue(pane, { text: 'Also deploy', images: 0 });
  expect(queued.canSendNow(pane)).toBe(false);

  shown(logged(['Check the build', 'Also deploy'], ['Also deploy']));
  expect(queued.canSendNow(pane)).toBe(true);

  shown(logged(['Check the build', 'Also deploy'], ['Also deploy'], true));
  expect(queued.canSendNow(pane)).toBe(false);
});

test("doesn't show an agent's own command as on its way, since its log leaves commands out", () => {
  const { queued, shown } = watchedLog();

  shown(logged([]));
  queued.queue(pane, { text: '/context', images: 0 });

  expect(shown(logged([]))).toEqual([]);
});

test('forgets a message typed to an agent whose log never has it', () => {
  jest.useFakeTimers();

  try {
    const { queued, shown } = watchedLog();

    shown(logged([]));
    queued.queue(pane, { text: 'Also deploy', images: 0 }).typed();
    expect(shown(logged([]))).toEqual(['Also deploy, sending']);

    jest.runAllTimers();
    expect(shown(logged([]))).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test("doesn't queue for a pane no chat view has read yet", () => {
  const queued = createQueuedPrompts();

  queued.follow(pane, () => {});
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(queued.observe(pane, 's1', [])).toEqual([]);
});
