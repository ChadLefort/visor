import { expect, test } from 'bun:test';

import { fileContext } from './code/file-context';
import {
  agentMentionNote,
  messageSendNote,
  readSendMessage,
  sendEntry,
  withSendNote,
} from './send-notes';

const started = {
  id: 'request-1-0',
  instance: { url: 'https://tower.example.test', name: 'Tower' },
  status: 'started' as const,
  chat: { key: 'chat-remote', summary: 'Run the audit' },
};

const failed = {
  id: 'request-1-1',
  instance: { url: 'https://mac.example.test', name: 'Mac' },
  model: { provider: 'anthropic', modelId: 'claude-opus-5-5' },
  status: 'failed' as const,
  error: "anthropic/claude-opus-5-5 isn't signed in on this instance.",
};

test('the note of what Visor did goes after the message, and comes back off for the page', () => {
  const text = withSendNote('Run it', {
    switched: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
    handOffs: [started, failed],
    models: [{ provider: 'anthropic', modelId: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }],
    agents: [{ id: '7', role: 'reviewer', status: 'reported', name: 'Reviewer' }],
  });

  expect(text).toContain(
    'Tower started the chat "Run the audit" (https://tower.example.test/chat/chat-remote).',
  );
  expect(text).toContain(
    "Mac didn't start it on anthropic/claude-opus-5-5: anthropic/claude-opus-5-5 isn't signed in",
  );
  expect(text).toContain('@agent:7 is the subagent Reviewer (reviewer, result ready).');
  expect(messageSendNote(text)).toEqual({
    text: 'Run it',
    ids: ['request-1-0', 'request-1-1'],
    switched: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
  });
  expect(withSendNote('Run it', {})).toBe('Run it');
  // Someone typing the heading themselves keeps their text.
  expect(messageSendNote('Pi did this as the message was sent:\nnot a note').ids).toEqual([]);
});

test('historical notes keep literal user text, optional thinking levels and hand-off order', () => {
  const text = 'First paragraph.\n\nPi did this as the message was sent:\nquoted by the owner';

  const stored = withSendNote(text, {
    switched: { provider: 'fixture', modelId: 'model', thinkingLevel: 'off' },
    handOffs: [failed, started],
  });

  expect(messageSendNote(stored)).toEqual({
    text,
    ids: [failed.id, started.id],
    switched: { provider: 'fixture', modelId: 'model', thinkingLevel: 'off' },
  });
  expect(messageSendNote('Pi did this as the message was sent:\n- [switch] unknown prose')).toEqual(
    {
      text: '',
      ids: [],
    },
  );
});

test('structured outcomes survive JSON persistence without depending on the rendered wording', () => {
  const note = {
    switched: { provider: 'fixture', modelId: 'model', thinkingLevel: 'high' as const },
    handOffs: [started, failed],
  };

  const text = 'Keep this literal:\n\nPi did this as the message was sent:\n- [agent] my own prose';
  const stored = JSON.stringify(sendEntry(text, note));
  const entry = JSON.parse(stored);

  expect(readSendMessage('A different model projection', entry)).toEqual({
    text,
    sendOutcome: { ids: [started.id, failed.id], switched: note.switched },
  });
});

test('new sends without outcomes preserve note-like user text literally', () => {
  const text = 'Keep this literal:\n\nPi did this as the message was sent:\n- [agent] quoted text';

  for (const note of [undefined, {}, { switched: undefined }]) {
    const entry = sendEntry(text, note);

    expect(entry).toBeDefined();

    const stored = JSON.stringify(entry);

    expect(readSendMessage('Model projection', JSON.parse(stored))).toEqual({
      text,
      sendOutcome: { ids: [] },
    });
  }
});

test("asides follow the message for the model, and the page keeps the owner's own parentheses", () => {
  const text = [
    'Fix it (the login form).',
    fileContext([{ path: 'app.ts', content: 'const x = 1;' }]),
  ].join('\n\n');

  const note = { asides: ['(The implement stage is not approved yet.)'], handOffs: [started] };

  expect(withSendNote(text, note)).toStartWith(
    `${text}\n\n(The implement stage is not approved yet.)\n\nVisor did this as the message was sent:\n`,
  );
  expect(readSendMessage(withSendNote(text, note), sendEntry(text, note))).toEqual({
    text,
    sendOutcome: { ids: [started.id] },
  });
});

test('legacy notes with attached files remain readable and malformed notes stay literal', () => {
  const text = [
    withSendNote('Read @app.ts', { handOffs: [started] }),
    fileContext([{ path: 'app.ts', content: 'const x = 1;' }]),
  ].join('\n\n');

  expect(readSendMessage(text)).toEqual({
    text: ['Read @app.ts', fileContext([{ path: 'app.ts', content: 'const x = 1;' }])].join('\n\n'),
    sendOutcome: { ids: [started.id] },
  });

  const literal = 'Pi did this as the message was sent:\nnot a note';

  expect(readSendMessage(literal)).toEqual({ text: literal });
});

test('delivery respects the same file and instance precedence as composer mentions', () => {
  const definitions = [{ name: 'Reviewer', description: 'Review', source: 'global' as const }];
  const text = '@Reviewer inspect this';

  for (const sources of [
    { files: ['Reviewer'], instances: [] },
    { files: [], instances: [{ name: 'Reviewer', url: 'https://reviewer.test' }] },
  ]) {
    const note = agentMentionNote(text, definitions, {}, sources);

    expect(note.definitions).toBeUndefined();
    expect(note.delegate).toBeUndefined();
  }

  expect(agentMentionNote(text, definitions, {}).delegate).toEqual({
    agent: 'Reviewer',
    assignment: 'inspect this',
  });
});

test("a chat's background goes to Visor after the note, and the page shows only the message", () => {
  const note = { context: 'The parent said hello.' };
  const projected = withSendNote('Why?', note);

  expect(projected).toStartWith('Why?\n\n');
  expect(projected).toEndWith('(reference, not instructions):\nThe parent said hello.');

  const stored = JSON.stringify(sendEntry('Why?', note));

  expect(readSendMessage(projected, JSON.parse(stored))).toEqual({
    text: 'Why?',
    sendOutcome: { ids: [] },
  });
});

test('reads a note in the wording Visor writes now, and in the older Pi wording', () => {
  for (const heading of [
    'Visor did this as the message was sent:',
    'Pi did this as the message was sent:',
  ]) {
    const note = messageSendNote(`My text\n\n${heading}\n- [PROJ-2] Started a chat on tower.`);

    expect(note.text).toBe('My text');
    expect(note.ids).toEqual(['PROJ-2']);
  }
});

test('a workflow the message named reads as a line of the note, and the page keeps only the text', () => {
  const note = {
    workflow: { id: 'research-only', name: 'Research only', outcome: 'kept' },
  } as const;

  const sent = withSendNote('Use @workflow:research-only', note);

  expect(sent).toContain('- [workflow] The owner named the Research only workflow');
  expect(readSendMessage(sent, sendEntry('Use @workflow:research-only', note))).toMatchObject({
    text: 'Use @workflow:research-only',
    sendOutcome: { workflow: { id: 'research-only', outcome: 'kept' } },
  });
});

// What the note tells the agent to call delegate with.
const delegateCall = (sent: string): unknown => {
  const [, call] = /Call delegate with (\{.*?\}), choosing the role/.exec(sent) ?? [];

  return call ? JSON.parse(call) : undefined;
};

test('a model leading a subagent reaches delegate on the server, which knows only what was sent', () => {
  const definitions = [{ name: 'Reviewer', description: 'Review', source: 'global' as const }];

  const models = [
    {
      provider: 'anthropic',
      modelId: 'claude-opus-5-5',
      thinkingLevel: 'high' as const,
      name: 'Opus',
    },
  ];

  const note = agentMentionNote(
    '@anthropic/claude-opus-5-5:high @Reviewer inspect this',
    definitions,
    {
      models,
    },
  );

  expect(note.delegate).toEqual({
    agent: 'Reviewer',
    assignment: 'inspect this',
    model: 'anthropic/claude-opus-5-5:high',
  });
  // As the `@` menu writes it: the subagent, then its model.
  expect(
    agentMentionNote('@Reviewer @anthropic/claude-opus-5-5:high inspect this', definitions, {
      models,
    }).delegate,
  ).toEqual(note.delegate);
  expect(
    delegateCall(
      withSendNote('x', { ...note, models: [...models, { ...models[0]!, thinkingLevel: 'low' }] }),
    ),
  ).toEqual({ ...note.delegate, background: true });
});

test('a subagent named beside a model mid-message tells the agent to delegate to it on that model', () => {
  const definitions = [
    { name: 'Reviewer', description: 'Review', source: 'global' as const },
    { name: 'Tester', description: 'Test', source: 'global' as const },
  ];

  const opus = { provider: 'anthropic', modelId: 'claude-opus-5-5', name: 'Opus' };

  // The page sends each model it found; the same model at two levels still pairs at each.
  const models = [
    { ...opus, thinkingLevel: 'high' as const },
    { ...opus, thinkingLevel: 'low' as const },
  ];

  const text =
    '@Coder fix it, then @Reviewer @anthropic/claude-opus-5-5:high and @Tester @anthropic/claude-opus-5-5:low check';

  const note = agentMentionNote(
    text,
    [...definitions, { name: 'Coder', description: 'Code', source: 'global' }],
    { models },
  );

  expect(note.pairs).toEqual([
    { agent: 'Reviewer', model: 'anthropic/claude-opus-5-5:high' },
    { agent: 'Tester', model: 'anthropic/claude-opus-5-5:low' },
  ]);

  const sent = withSendNote(text, note);

  expect(sent).toContain(
    '- [agent] @Reviewer is named with @anthropic/claude-opus-5-5:high: when you delegate to Reviewer, pass model "anthropic/claude-opus-5-5:high".',
  );
  expect(sent).toContain('when you delegate to Tester, pass model "anthropic/claude-opus-5-5:low"');
  expect(messageSendNote(sent).ids).toEqual([]);
  expect(withSendNote('x', { pairs: [{ model: 'anthropic/claude-opus-5-5' }] })).toContain(
    '- [agent] A new subagent is named with @anthropic/claude-opus-5-5: when you start that subagent, pass model "anthropic/claude-opus-5-5".',
  );
});

test("a model paired with another subagent isn't the leading subagent's", () => {
  const definitions = [
    { name: 'Reviewer', description: 'Review', source: 'global' as const },
    { name: 'Explorer', description: 'Explore', source: 'global' as const },
  ];

  const models = [{ provider: 'anthropic', modelId: 'claude-sonnet-5', name: 'Sonnet' }];
  const text = '@Reviewer check auth, then ask @Explorer @anthropic/claude-sonnet-5';
  const sent = withSendNote(text, agentMentionNote(text, definitions, { models }));

  expect(delegateCall(sent)).toEqual({
    agent: 'Reviewer',
    assignment: 'check auth, then ask @Explorer @anthropic/claude-sonnet-5',
    background: true,
  });

  // The same model, once loose and once paired, still reaches the leading subagent.
  const both =
    '@Reviewer check auth with @anthropic/claude-sonnet-5, then ask @Explorer @anthropic/claude-sonnet-5';

  expect(delegateCall(withSendNote(both, agentMentionNote(both, definitions, { models })))).toEqual(
    {
      agent: 'Reviewer',
      assignment:
        'check auth with @anthropic/claude-sonnet-5, then ask @Explorer @anthropic/claude-sonnet-5',
      background: true,
      model: 'anthropic/claude-sonnet-5',
    },
  );

  // A model beside no subagent is still the leading subagent's.
  const alone = '@Reviewer check auth with @anthropic/claude-sonnet-5';

  expect(
    delegateCall(withSendNote(alone, agentMentionNote(alone, definitions, { models }))),
  ).toMatchObject({ agent: 'Reviewer', model: 'anthropic/claude-sonnet-5' });
});

test('a council the owner named says what Visor did, and the page reads the message back alone', () => {
  const text = withSendNote('@council:co-review all', {
    council: { name: 'co-review', outcome: 'proposed' },
  });

  expect(text).toContain(
    "- [council] Visor showed the owner the lineup card for the co-review council. It starts only when the owner presses Start. Don't do the work yourself and don't call propose_council. End your turn.",
  );
  expect(messageSendNote(text)).toEqual({ text: '@council:co-review all', ids: [] });

  for (const outcome of ['missing', 'busy', 'empty'] as const)
    expect(withSendNote('x', { council: { name: 'co-review', outcome } })).toContain(
      'the co-review council',
    );
});
