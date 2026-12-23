import { expect, test } from 'bun:test';

import type { TerminalChatKeyStep } from '@visor/shared/terminal/terminal-chat';

import { typeSteps } from './typing';

const ENTER: TerminalChatKeyStep = { kind: 'key', key: 'enter' };
const SPACE: TerminalChatKeyStep = { kind: 'key', key: 'space' };
const paste = (text: string): TerminalChatKeyStep => ({ kind: 'paste', text });
const instantly = async () => {};

const inputBox = ({
  holds = '',
  drawnAfter = 0,
  pasteLag = 0,
  returnLag = 0,
  dropsReturns = 0,
  emptyShows = '',
} = {}) => {
  const typed: { data: string; box: string }[] = [];
  let box = holds;
  let emptied: { reads: number } | undefined;
  let reads = 0;
  let dropped = 0;
  let pending: { text: string; reads: number } | undefined;

  const draft = async () => {
    reads += 1;

    if (reads <= drawnAfter) return undefined;

    if (pending && (pending.reads -= 1) < 0) {
      box += pending.text;
      pending = undefined;
    }

    if (emptied && (emptied.reads -= 1) < 0) {
      box = '';
      emptied = undefined;
    }

    return box || emptyShows;
  };

  const write = (data: string) => {
    typed.push({ data, box });

    if (data.startsWith('\u001b[200~')) {
      pending = { text: data.slice(6, -6), reads: pasteLag };
    } else if (data !== '\r') {
      box += data;
    } else if (!pending && dropped < dropsReturns) {
      dropped += 1;
    } else if (!pending) {
      emptied ??= { reads: returnLag };
    }
  };

  return { typed, draft, write };
};

test('waits for each paste to show before typing the next step', async () => {
  const agent = inputBox({ drawnAfter: 20, pasteLag: 10 });

  await typeSteps({ ...agent, pause: instantly }, [
    paste('/tmp/photo.png'),
    SPACE,
    paste('what is this?'),
    ENTER,
  ]);

  expect(agent.typed).toEqual([
    { data: '\u001b[200~/tmp/photo.png\u001b[201~', box: '' },
    { data: ' ', box: '/tmp/photo.png' },
    { data: '\u001b[200~what is this?\u001b[201~', box: '/tmp/photo.png ' },
    { data: '\r', box: '/tmp/photo.png what is this?' },
  ]);
});

test('presses Return again when the agent drops it', async () => {
  const agent = inputBox({ dropsReturns: 1 });

  await typeSteps({ ...agent, pause: instantly }, [paste('hi'), ENTER]);

  expect(agent.typed.map(({ data }) => data)).toEqual(['\u001b[200~hi\u001b[201~', '\r', '\r']);
});

test('counts Return as taken when the emptied box shows a hint instead', async () => {
  const agent = inputBox({ emptyShows: 'Press up to edit queued messages' });

  await typeSteps({ ...agent, pause: instantly }, [paste('hi'), ENTER]);

  expect(agent.typed.map(({ data }) => data)).toEqual(['\u001b[200~hi\u001b[201~', '\r']);
});

test('waits for an agent that takes seconds to redraw, whose message would arrive all the same', async () => {
  const slowPaste = inputBox({ pasteLag: 100 });
  const slowReturn = inputBox({ returnLag: 120 });

  await typeSteps({ ...slowPaste, pause: instantly }, [paste('hi'), ENTER]);
  await typeSteps({ ...slowReturn, pause: instantly }, [paste('hi'), ENTER]);

  expect(await slowPaste.draft()).toBe('');
  expect(await slowReturn.draft()).toBe('');
});

test("counts Return as taken once the agent's log has the message, before its screen shows it", async () => {
  const agent = inputBox({ returnLag: 9999 });
  const taken = () => agent.typed.some(({ data }) => data === '\r');

  await typeSteps({ ...agent, taken, pause: instantly }, [paste('hi'), ENTER]);

  expect(agent.typed.map(({ data }) => data)).toEqual(['\u001b[200~hi\u001b[201~', '\r']);
});

test('only presses Return for a message an earlier try left in the input box', async () => {
  const agent = inputBox({ holds: 'check the build and deploy' });

  await typeSteps({ ...agent, pause: instantly }, [paste('check the build\nand deploy'), ENTER]);

  expect(agent.typed.map(({ data }) => data)).toEqual(['\r']);
});

test("fails when the agent never takes the message, so it isn't shown as queued", async () => {
  const agent = inputBox({ dropsReturns: 99 });

  await expect(typeSteps({ ...agent, pause: instantly }, [paste('hi'), ENTER])).rejects.toThrow(
    "The agent didn't take the message.",
  );

  expect(agent.typed.filter(({ data }) => data === '\r')).toHaveLength(3);
});

test('types nothing while the agent asks something, where a paste or Return would answer it', async () => {
  const written: string[] = [];

  await expect(
    typeSteps(
      {
        write: (data) => written.push(data),
        draft: async () => undefined,
        asking: async () => true,
        pause: instantly,
      },
      [paste('hi'), ENTER],
    ),
  ).rejects.toThrow('The agent is asking something in its terminal.');

  expect(written).toEqual([]);
});

test("presses no Return for a paste the input box doesn't show", async () => {
  const written: string[] = [];

  await expect(
    typeSteps(
      { write: (data) => written.push(data), draft: async () => 'A draft', pause: instantly },
      [paste('hi'), ENTER],
    ),
  ).rejects.toThrow("The agent's input box didn't take the message.");

  expect(written).toEqual(['\u001b[200~hi\u001b[201~']);
});

test("types on a timer where the input box can't be read, or for keys that aren't a message", async () => {
  const pauses: number[] = [];
  const writes: string[] = [];

  const pause = async (ms: number) => {
    pauses.push(ms);
  };

  await typeSteps({ write: (data) => writes.push(data), pause }, [paste('hi'), ENTER]);
  await typeSteps({ ...inputBox(), write: (data) => writes.push(data), pause }, [
    { kind: 'key', key: 'down' },
    ENTER,
    paste('other'),
  ]);

  expect(pauses).toEqual([150, 60, 60]);
  expect(writes).toEqual([
    '\u001b[200~hi\u001b[201~',
    '\r',
    '\u001b[B',
    '\r',
    '\u001b[200~other\u001b[201~',
  ]);
});
