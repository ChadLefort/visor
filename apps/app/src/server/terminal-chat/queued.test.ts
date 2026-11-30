import { expect, test } from 'bun:test';

import type { Message } from '@visor/shared/types';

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
  expect(shown(turn.slice(20))).toEqual(['Also deploy']);
  expect(shown([...turn.slice(21), user('u2', 'Also deploy')])).toEqual([]);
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

test("doesn't queue for a pane no chat view has read yet", () => {
  const queued = createQueuedPrompts();

  queued.follow(pane, () => {});
  queued.queue(pane, { text: 'Also deploy', images: 0 });

  expect(queued.observe(pane, 's1', [])).toEqual([]);
});
