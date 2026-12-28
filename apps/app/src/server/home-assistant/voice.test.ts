import { expect, spyOn, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';

import { readSurfaceReplies } from '~/server/chats/surface-replies';
import type { ChatTurn } from '~/server/chats/turn';

import { createVoice } from './voice';
import type { VoiceOptions } from './voice';

const waiting: ChatTurn = { status: 'running', messages: [] };

const finished: ChatTurn = {
  status: 'waiting',
  messages: [{ id: 'reply', role: 'assistant', text: 'The lights are on.' }],
};

const asked = [expect.stringMatching(/^\(Asked /)];

const fixture = async (
  readTurn: () => Promise<ChatTurn>,
  waitMs = 2000,
  onExchange?: (exchange: { heard: string; reply?: string }) => void,
  sent: unknown[][] = [],
  overrides: Partial<VoiceOptions> = {},
) => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  const root = await harness.root(BACKGROUND_CONTEXT);
  const observe = harness.observeCommits.bind(harness);
  let subscriptions = 0;

  spyOn(harness, 'observeCommits').mockImplementation((observer) => {
    const observation = observe(observer);

    subscriptions++;

    return {
      detach: () => {
        subscriptions--;
        observation.detach();
      },
    };
  });

  const voice = createVoice({
    harness: () => harness,
    root: () => root,
    context: BACKGROUND_CONTEXT,
    startChat: async (chat, { text, asides }) => {
      sent.push(['start', chat, text, asides]);
    },
    message: async (chat, { text, asides }, _requestId, mode) => {
      sent.push(['message', chat, text, mode, asides]);
    },
    readTurn,
    waitMs,
    onExchange,
    ...overrides,
  });

  return {
    voice,
    subscriptions: () => subscriptions,
    replies: async () => Object.values(await readSurfaceReplies(harness, root, BACKGROUND_CONTEXT)),
    changed: () =>
      root.commit((tx) => tx.appendEntry(root.id, { kind: 'fixture.changed' }), BACKGROUND_CONTEXT),
    close: () => harness.close(BACKGROUND_CONTEXT),
  };
};

test('voice waits for a finished turn and reads its spoken reply', async () => {
  const reading = Promise.withResolvers<void>();
  let turn = waiting;

  const f = await fixture(async () => {
    reading.resolve();

    return turn;
  });

  try {
    const answer = f.voice.ask({ text: 'Turn on the lights' });

    await reading.promise;
    turn = finished;
    await f.changed();
    expect(await answer).toEqual({ speech: 'The lights are on.', listen: false });
    expect(f.subscriptions()).toBe(0);
    expect(await f.replies()).toEqual([
      { asked: expect.stringMatching(/^voice:/), sent: expect.any(String) },
    ]);
  } finally {
    await f.close();
  }
});

test('a reply that asks something keeps the microphone open for the answer', async () => {
  const asking: ChatTurn = {
    status: 'waiting',
    messages: [{ id: 'reply', role: 'assistant', text: 'Which lights, the kitchen or the porch?' }],
  };

  const f = await fixture(async () => asking);

  try {
    expect(await f.voice.ask({ text: 'Turn on the lights' })).toEqual({
      speech: 'Which lights, the kitchen or the porch?',
      listen: true,
    });
  } finally {
    await f.close();
  }
});

test('voice tells the frame what it heard, then what it said', async () => {
  const exchanges: { heard: string; reply?: string }[] = [];

  const f = await fixture(
    async () => finished,
    2000,
    (exchange) => exchanges.push(exchange),
  );

  try {
    expect(await f.voice.ask({ text: 'Turn on the lights' })).toEqual({
      speech: 'The lights are on.',
      listen: false,
    });
    expect(exchanges).toEqual([
      { heard: 'Turn on the lights' },
      { heard: 'Turn on the lights', reply: 'The lights are on.' },
    ]);
  } finally {
    await f.close();
  }
});

test('voice tells the model when each request was asked, since it has no clock', async () => {
  const sent: string[][] = [];

  const f = await fixture(async () => finished, 2000, undefined, [], {
    now: () => Date.parse('2026-11-13T07:42:00Z'),
    timeZone: 'America/Chicago',
    startChat: async (_key, { text, asides }) => void sent.push([text, ...asides]),
    message: async (_chat, { text, asides }) => void sent.push([text, ...asides]),
  });

  try {
    await f.voice.ask({ text: 'What time is it?' });
    expect(sent).toEqual([['What time is it?', '(Asked Friday, November 13, 2026, 1:42 AM.)']]);
  } finally {
    await f.close();
  }
});

test('voice sends the next request to the chat the frame follows, mid-turn', async () => {
  const sent: unknown[][] = [];
  const f = await fixture(async () => finished, 2000, undefined, sent);

  try {
    f.voice.follow('chat-frame');
    await f.voice.ask({ text: 'Also check the porch' });
    await f.voice.ask({ text: 'And the garage' });
    expect(sent).toEqual([
      [
        'message',
        'chat-frame',
        'Also check the porch',
        'steer',
        [...asked, expect.stringContaining('ask first')],
      ],
      ['start', expect.stringMatching(/^chat-/), 'And the garage', asked],
    ]);
  } finally {
    await f.close();
  }
});

test('voice goes back to the day chat once the frame takes its follow back', async () => {
  const sent: unknown[][] = [];
  const f = await fixture(async () => finished, 2000, undefined, sent);

  try {
    f.voice.follow('chat-frame')();
    await f.voice.ask({ text: 'Turn on the lights' });
    expect(sent).toEqual([['start', expect.stringMatching(/^chat-/), 'Turn on the lights', asked]]);
  } finally {
    await f.close();
  }
});

test('voice leaves an unfinished reply in its chat after the response deadline', async () => {
  const f = await fixture(async () => waiting, 5);

  try {
    expect(await f.voice.ask({ text: 'Turn on the lights' })).toEqual({
      speech: "I'm still on it. The answer will be in today's Home Assistant chat.",
      listen: false,
    });
    expect(f.subscriptions()).toBe(0);
    expect(await f.replies()).toEqual([{ asked: expect.stringMatching(/^voice:/), failed: true }]);
  } finally {
    await f.close();
  }
});

test('voice notices a commit that lands while its turn read is in flight', async () => {
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let reads = 0;

  const f = await fixture(async () => {
    if (++reads > 1) return finished;

    reading.resolve();
    await release.promise;

    return waiting;
  });

  try {
    const answer = f.voice.ask({ text: 'Turn on the lights' });

    await reading.promise;
    expect(f.subscriptions()).toBe(1);
    await f.changed();
    release.resolve();

    expect(await answer).toEqual({ speech: 'The lights are on.', listen: false });
    expect(reads).toBe(2);
    expect(f.subscriptions()).toBe(0);
  } finally {
    release.resolve();
    await f.close();
  }
});

test('voice releases its commit listener when reading the turn fails', async () => {
  const f = await fixture(async () => {
    throw new Error('Fixture read failed');
  });

  try {
    await expect(f.voice.ask({ text: 'Turn on the lights' })).rejects.toThrow(
      'Fixture read failed',
    );
    expect(f.subscriptions()).toBe(0);
  } finally {
    await f.close();
  }
});

test('a spoken request quiets its chat until a typed one comes', async () => {
  const sent: unknown[][] = [];
  const f = await fixture(async () => finished, 50, undefined, sent);

  try {
    await f.voice.ask({ text: 'Turn on the lights', spoken: true });

    const chat = String(sent[0]?.[1]);

    expect(await f.voice.spokenChats()).toEqual(new Set([chat]));

    await f.voice.ask({ text: 'Turn them off' });

    expect(sent[1]?.[1]).toBe(chat);
    expect(await f.voice.spokenChats()).toEqual(new Set());
  } finally {
    await f.close();
  }
});

test("a spoken request into a chat the frame follows leaves that chat's notifications alone", async () => {
  const f = await fixture(async () => finished, 50);

  try {
    f.voice.follow('chat-frame');
    await f.voice.ask({ text: 'Also check the porch', spoken: true });

    expect(await f.voice.spokenChats()).toEqual(new Set());
  } finally {
    await f.close();
  }
});
