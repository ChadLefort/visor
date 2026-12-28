import { expect, test } from 'bun:test';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { RexStatus } from '@visor/shared/rex/rex';
import type {
  TerminalChatKeyStep,
  TerminalChatSnapshot,
} from '@visor/shared/terminal/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { encodeClaudeDirectory } from './adapters/claude-files';
import { encodePathSegment } from './normalize';
import { createTerminalChatService } from './service';

const ENTER: TerminalChatKeyStep = { kind: 'key', key: 'enter' };

const RULE = '─'.repeat(40);

const menu = (question: string, options: readonly string[]) =>
  [
    RULE,
    '  Ask · Choice',
    '',
    `  ${question}`,
    ...options.map((label, index) => `  ${index ? ' ' : '❯'} ${index + 1}. ${label}`),
    `    ${options.length + 1}. Type something else`,
    '',
    '  ↑/↓ to navigate · enter to select · esc to cancel',
  ].join('\n');

const approval = (command: string) =>
  [
    RULE,
    ' Bash command',
    ` ${command}`,
    '',
    ' ❯ 1. Yes',
    '   2. No',
    '',
    ' enter to confirm · esc to cancel',
  ].join('\n');

test('a screen read still running when the pane stops working leaves no screen reply behind', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  const summary = 'Two commits are in, and the bench work is still uncommitted.';
  const reads: ((screen: string) => void)[] = [];
  let status: RexStatus = 'working';
  let onStatus: ((next: RexStatus) => void) | undefined;

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(
    join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl'),
    harnesses[0]?.started ?? '',
  );

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      cwd,
      status: () => status,
      subscribeStatus: (next) => {
        onStatus = next;

        return () => {};
      },
      readScreen: () =>
        new Promise<string>((resolve) => {
          reads.push(resolve);
        }),
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => reads.length > 0 && snapshots.length > 0);

    status = 'idle';
    onStatus?.(status);

    for (const finish of reads) finish(`⏺ ${summary} · summary\n\n* Stewing…`);

    const seen = snapshots.length;

    onStatus?.(status);
    await eventually(() => snapshots.length > seen);

    expect(snapshots.at(-1)?.messages.filter(({ id }) => id.startsWith('screen-'))).toEqual([]);
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("shows a Claude Code question only its screen holds, and follows it as it's answered", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  let screen = menu('Lower the threshold?', ['Lower', 'Keep']);

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];
  const asked = () => snapshots.at(-1)?.question?.questions[0]?.question;

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      status: () => 'blocked',
      readScreen: () => screen,
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => asked() === 'Lower the threshold?');

    // Mid-answer, a short pane scrolls the menu's top away and nothing on it reads as a question.
    screen = '    2. Keep\n  ❯ 3. Type something else\n\n  ↑/↓ to navigate · esc to cancel';

    await eventually(() => asked() === undefined);

    screen = menu('Which agents?', ['Claude Code', 'Pi']);

    await eventually(() => asked() === 'Which agents?');
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("shows each command Claude Code's screen asks to approve as its own prompt", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  let screen = approval('touch a1');

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];
  const shown = () => snapshots.at(-1);

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      status: () => 'blocked',
      readScreen: () => screen,
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => shown()?.approval?.detail === 'touch a1');
    expect(shown()?.approval?.title).toBe('Bash command needs approval');

    const first = shown()?.promptId;

    screen = approval('touch b1');
    await eventually(() => shown()?.approval?.detail === 'touch b1');
    expect(shown()?.promptId).not.toBe(first);
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('says the transcript could not be read instead of going quiet', async () => {
  const service = createTerminalChatService({
    env: {
      get HOME(): string {
        throw new Error('The home directory went away.');
      },
    },
    openFiles: async () => [],
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    { paneKey: 'rex:session:block', program: 'claude', status: () => 'working' },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => snapshots.length > 0);

    expect(snapshots[0]).toMatchObject({
      harness: 'claude',
      status: 'working',
      error: "Couldn't read this agent's transcript.",
    });
  } finally {
    stop();
  }
});

const line = (entry: object) => `${JSON.stringify(entry)}\n`;

const cwd = '/work/visor';

const follow = (home: string, program: string, status: RexStatus = 'working') => {
  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
    pause: async () => {},
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    { paneKey: 'rex:session:block', program, cwd, status: () => status },
    (snapshot) => snapshots.push(snapshot),
  );

  const queued = () => snapshots.at(-1)?.queued.map(({ text }) => text);

  const send = (text: string) =>
    service.typeMessage({ paneKey: 'rex:session:block', write: () => {} }, [ENTER], {
      text,
      images: 0,
    });

  return { service, snapshots, stop, queued, send };
};

const claudeLog = (operation: string, content: string, fields: object = {}) =>
  line({
    type: 'queue-operation',
    operation,
    content,
    timestamp: '2026-12-22T08:52:21.161Z',
    ...fields,
  });

const claudeDirectory = (home: string) =>
  join(home, '.claude', 'projects', encodeClaudeDirectory(cwd));

const harnesses = [
  {
    program: 'claude',
    folder: claudeDirectory,
    started: line({
      uuid: 'u1',
      type: 'user',
      cwd,
      message: { role: 'user', content: 'Check the build' },
    }),
    queues: (text: string) => claudeLog('enqueue', text),
    takes: (text: string) =>
      claudeLog('remove', text, { reason: 'absorbed_mid_turn', commandUuid: 'm1' }) +
      line({
        uuid: 'a1',
        type: 'attachment',
        attachment: { type: 'queued_command', prompt: text, origin: { kind: 'human' } },
      }),
  },
  {
    program: 'pi',
    folder: (home: string) =>
      join(home, '.pi', 'agent', 'sessions', `--${encodePathSegment(cwd).replace(/^-/, '')}--`),
    started:
      line({ type: 'session', id: 'pi-sess-1', cwd }) +
      line({
        type: 'message',
        id: 'e1',
        parentId: null,
        message: { role: 'user', content: [{ type: 'text', text: 'Check the build' }] },
      }),
    queues: () => '',
    takes: (text: string) =>
      line({
        type: 'message',
        id: 'e2',
        parentId: 'e1',
        message: { role: 'user', content: [{ type: 'text', text }] },
      }),
  },
];

test.each(harnesses)(
  'shows a message sent from the $program chat as queued until the agent takes it',
  async ({ program, folder: directory, started, queues, takes }) => {
    const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
    const transcript = join(directory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl');

    mkdirSync(directory(home), { recursive: true });
    writeFileSync(transcript, started);

    const { service, snapshots, stop, queued, send } = follow(home, program);

    try {
      await eventually(() => snapshots.at(-1)?.state === 'ready');
      await send('Also deploy afterwards');
      await send('And tell me when');
      await eventually(() => queued()?.join('|') === 'Also deploy afterwards|And tell me when');

      appendFileSync(transcript, queues('Also deploy afterwards') + queues('And tell me when'));
      await eventually(() => snapshots.at(-1)?.queued.every(({ sending }) => !sending));
      expect(queued()).toEqual(['Also deploy afterwards', 'And tell me when']);

      appendFileSync(transcript, takes('And tell me when'));

      await eventually(() => queued()?.join('|') === 'Also deploy afterwards');

      await expect(
        service.typeMessage(
          {
            paneKey: 'rex:session:block',
            write: () => {
              throw new Error('The pane closed.');
            },
          },
          [ENTER],
          { text: 'Lost', images: 0 },
        ),
      ).rejects.toThrow('The pane closed.');

      await eventually(() => queued()?.join('|') === 'Also deploy afterwards');
    } finally {
      stop();
      rmSync(home, { recursive: true, force: true });
    }
  },
);

const codexSaid = (message: string) =>
  line({ type: 'event_msg', payload: { type: 'user_message', message } });

const antigravitySaid = (text: string) =>
  line({ type: 'USER_INPUT', cwd, user_input: { items: [{ text }] } });

const sendNowHarnesses = [
  ...harnesses.map((harness) => ({
    ...harness,
    file: 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl',
    keys: harness.program === 'claude' ? ['\u0018', '\u0013'] : [],
  })),
  {
    program: 'codex',
    folder: (home: string) => join(home, '.codex', 'sessions', '2026', '11', '26'),
    file: 'rollout-2026-11-26-a.jsonl',
    started:
      line({ type: 'session_meta', payload: { id: 'cx-1', cwd } }) + codexSaid('Check the build'),
    queues: () => '',
    takes: codexSaid,
    keys: ['\u001b'],
  },
  {
    program: 'agy',
    folder: (home: string) =>
      join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'agy-session-1',
        '.system_generated',
        'logs',
      ),
    file: 'transcript.jsonl',
    started: antigravitySaid('Check the build'),
    queues: () => '',
    takes: antigravitySaid,
    keys: ['\u001bm'],
  },
];

test.each(sendNowHarnesses)(
  "sends what is queued now with $program's own keys, and only while something waits",
  async ({ program, folder, file, started, queues, takes, keys }) => {
    const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
    const transcript = join(folder(home), file);
    const written: string[] = [];

    mkdirSync(folder(home), { recursive: true });
    writeFileSync(transcript, started);

    const { service, snapshots, stop, queued, send } = follow(home, program);

    const sendNow = () =>
      service.sendNow({
        paneKey: 'rex:session:block',
        write: (data) => written.push(data),
        program: async () => program,
      });

    try {
      await eventually(() => snapshots.at(-1)?.state === 'ready');
      await sendNow();
      expect(written).toEqual([]);

      await send('Also deploy afterwards');
      appendFileSync(transcript, queues('Also deploy afterwards'));
      await eventually(
        () =>
          queued()?.join('|') === 'Also deploy afterwards' &&
          snapshots.at(-1)?.canSendNow === (keys.length > 0 ? true : undefined),
      );

      await sendNow();
      await sendNow();
      expect(written).toEqual(keys);
      await eventually(() => snapshots.at(-1)?.canSendNow === undefined);
      expect(queued()).toEqual(['Also deploy afterwards']);

      appendFileSync(transcript, takes('Also deploy afterwards'));
      await eventually(() => queued()?.length === 0);

      await sendNow();
      expect(written).toEqual(keys);
    } finally {
      stop();
      rmSync(home, { recursive: true, force: true });
    }
  },
);

test("offers no send now while the agent isn't working, where Esc would answer its prompt", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(
    join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl'),
    `${harnesses[0]?.started}${claudeLog('enqueue', 'Also deploy afterwards')}`,
  );

  const { snapshots, stop, queued } = follow(home, 'claude', 'blocked');

  try {
    await eventually(() => queued()?.join('|') === 'Also deploy afterwards');
    expect(snapshots.at(-1)?.status).toBe('blocked');
    expect(snapshots.at(-1)?.canSendNow).toBeUndefined();
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("clears a queued message when Claude Code's input box never takes it", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  let box = '';

  mkdirSync(claudeDirectory(home), { recursive: true });

  writeFileSync(
    join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl'),
    harnesses[0]?.started ?? '',
  );

  const { service, snapshots, stop, queued, send } = follow(home, 'claude');

  try {
    await eventually(() => snapshots.at(-1)?.state === 'ready');
    await send('Also deploy afterwards');
    await eventually(() => queued()?.join('|') === 'Also deploy afterwards');

    await expect(
      service.typeMessage(
        {
          paneKey: 'rex:session:block',
          write: (data) => {
            if (data !== '\r') box = 'Ship it';
          },
          program: async () => 'claude',
          readScreen: () => [RULE, `❯ ${box}`, RULE, ''].join('\n'),
        },
        [{ kind: 'paste', text: 'Ship it' }, ENTER],
        { text: 'Ship it', images: 0 },
      ),
    ).rejects.toThrow("The agent didn't take the message.");

    await eventually(() => queued()?.join('|') === 'Also deploy afterwards');
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("keeps the first message to a new session queued until that session's transcript has it", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));

  mkdirSync(claudeDirectory(home), { recursive: true });

  const { snapshots, stop, queued, send } = follow(home, 'claude');

  try {
    await eventually(() => snapshots.at(-1)?.state === 'waiting');
    await send('Start the build');
    await eventually(() => queued()?.join('|') === 'Start the build');

    writeFileSync(
      join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl'),
      line({
        uuid: 'u1',
        type: 'user',
        cwd,
        message: { role: 'user', content: 'Start the build' },
      }),
    );

    await eventually(() => snapshots.at(-1)?.state === 'ready' && queued()?.length === 0);
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test('shows nothing queued when the chat reopens after Claude Code took it and moved on', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  const transcript = join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl');
  const replies = Array.from({ length: 300 }, (_, index) => ({ uuid: `r${index}`, index }));

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(transcript, harnesses[0]?.started ?? '');

  const { service, snapshots, stop, queued, send } = follow(home, 'claude');
  const reopened: TerminalChatSnapshot[] = [];
  let stopReopened: (() => void) | undefined;

  try {
    await eventually(() => snapshots.at(-1)?.state === 'ready');
    await send('Also deploy afterwards');
    appendFileSync(transcript, claudeLog('enqueue', 'Also deploy afterwards'));
    await eventually(() => snapshots.at(-1)?.canSendNow);
    expect(queued()).toEqual(['Also deploy afterwards']);
    stop();

    appendFileSync(
      transcript,
      [
        harnesses[0]?.takes('Also deploy afterwards'),
        ...replies.map(({ uuid, index }) =>
          line({
            uuid,
            type: 'assistant',
            message: { role: 'assistant', content: [{ type: 'text', text: `Step ${index}` }] },
          }),
        ),
      ].join(''),
    );

    stopReopened = service.followPane(
      { paneKey: 'rex:session:block', program: 'claude', cwd, status: () => 'working' },
      (snapshot) => reopened.push(snapshot),
    );

    await eventually(() => reopened.at(-1)?.messages.at(-1)?.text === 'Step 299');
    expect(reopened.at(-1)?.queued).toEqual([]);
  } finally {
    stop();
    stopReopened?.();
    rmSync(home, { recursive: true, force: true });
  }
});

test('shows the replies and summaries a working Claude Code pane has on screen once, until its transcript writes them', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  const transcript = join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl');

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(transcript, harnesses[0]?.started ?? '');

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const shown = () =>
    snapshots
      .at(-1)
      ?.messages.filter(({ role }) => role === 'assistant')
      .map(({ text }) => text);

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      cwd,
      status: () => 'working',
      readScreen: () =>
        [
          '⏺ Checking which steps are left. · summary',
          '',
          '⏺ The build is green:',
          '',
          '  1. Lint passes',
          '     - no new warnings',
          '',
          '⏺ REPL(Wait for the deploy)',
          '  ⎿  Running…',
          '',
          '✻ Stewing…',
        ].join('\n'),
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(
      () =>
        shown()?.join('|') ===
        'Checking which steps are left.|The build is green:\n\n1. Lint passes\n   - no new warnings',
    );

    appendFileSync(
      transcript,
      line({
        uuid: 'a1',
        type: 'assistant',
        thinkingDisplay: 'updates',
        message: {
          id: 'msg-1',
          role: 'assistant',
          content: [{ type: 'thinking', thinking: 'Checking `which` steps are left.' }],
        },
      }) +
        line({
          uuid: 'a2',
          type: 'assistant',
          message: {
            id: 'msg-1',
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: 'The build is **green**:\n\n1. Lint passes\n   - no new warnings',
              },
            ],
          },
        }),
    );

    await eventually(
      () => snapshots.at(-1)?.messages.some(({ id }) => id.startsWith('a2')) === true,
    );

    expect(shown()).toEqual([
      'Checking `which` steps are left.',
      'The build is **green**:\n\n1. Lint passes\n   - no new warnings',
    ]);
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("shows a working Claude Code pane's on-screen reply in the first snapshot, not a poll later", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(
    join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl'),
    harnesses[0]?.started ?? '',
  );

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 60_000,
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      cwd,
      status: () => 'working',
      readScreen: () => ['⏺ The build is green.', '', '✻ Stewing…'].join('\n'),
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(() => snapshots.length > 0);

    expect(snapshots[0]?.messages.at(-1)?.text).toBe('The build is green.');
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

test("shows a background task's notice once, as the transcript's note, and the reply before it", async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  const transcript = join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl');
  const summary = 'Agent "Consolidate run tool and exec" finished';

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(
    transcript,
    (harnesses[0]?.started ?? '') +
      line({
        uuid: 't1',
        type: 'user',
        origin: { kind: 'task-notification' },
        message: {
          role: 'user',
          content: `<task-notification>\n<summary>${summary}</summary>\n</task-notification>`,
        },
      }),
  );

  const service = createTerminalChatService({
    env: { HOME: home },
    openFiles: async () => [],
    debounceMs: 5,
    pollMs: 20,
  });

  const snapshots: TerminalChatSnapshot[] = [];

  const stop = service.followPane(
    {
      paneKey: 'rex:session:block',
      program: 'claude',
      cwd,
      status: () => 'working',
      readScreen: () =>
        [
          '⏺ The run tool needs one more pass.',
          '',
          `⏺ ${summary} · 22m 11s`,
          " [bash] git -C '/repo' merge-base --is-ancestor main run-tool",
          String.raw` [bash] grep -nE "^\(fail\)|^ *[1-9][0-9]* fail|error:" '/tmp/test.log'`,
          '',
          '✻ Waiting for 1 background agent to finish',
        ].join('\n'),
    },
    (snapshot) => snapshots.push(snapshot),
  );

  try {
    await eventually(
      () => snapshots.at(-1)?.messages.some(({ id }) => id.startsWith('screen-reply')) === true,
    );

    expect(
      snapshots
        .at(-1)
        ?.messages.filter(({ role }) => role !== 'user')
        .map(({ role, text }) => ({ role, text })),
    ).toEqual([
      { role: 'system', text: summary },
      { role: 'assistant', text: 'The run tool needs one more pass.' },
    ]);
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});

const effortDialog = [
  ' Change effort level?',
  ' This conversation is cached for the current effort level.',
  ' ❯ 1. Yes, switch to max',
  '   2. No, go back',
].join('\n');

const typeCommand = async (program: string, text: string, screens: readonly string[]) => {
  const writes: string[] = [];
  let reads = 0;

  await createTerminalChatService({ pause: async () => {} }).typeMessage(
    {
      paneKey: 'rex:session:block',
      write: (data) => writes.push(data),
      program: async () => program,
      readScreen: () => screens[Math.min(reads++, screens.length - 1)],
    },
    [{ kind: 'paste', text }, ENTER],
  );

  return writes;
};

test("accepts Claude Code's effort confirmation once it shows", async () => {
  expect(await typeCommand('claude', '/effort max', ['', '', effortDialog])).toEqual([
    '\u001b[200~/effort max\u001b[201~',
    '\r',
    '\r',
  ]);
});

test('presses nothing more when no confirmation shows, or for other commands and agents', async () => {
  const typedOnce = (text: string) => ['\u001b[200~' + text + '\u001b[201~', '\r'];

  expect(await typeCommand('claude', '/effort max', [''])).toEqual(typedOnce('/effort max'));
  expect(await typeCommand('claude', '/compact', [effortDialog])).toEqual(typedOnce('/compact'));
  expect(await typeCommand('pi', '/effort max', [effortDialog])).toEqual(typedOnce('/effort max'));
});

test('keeps a letter whole when the agent has written only half of it', async () => {
  const home = mkdtempSync(join(tmpdir(), 'visor-chat-'));
  const transcript = join(claudeDirectory(home), 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1.jsonl');

  mkdirSync(claudeDirectory(home), { recursive: true });
  writeFileSync(transcript, harnesses[0]?.started ?? '');

  const { snapshots, stop } = follow(home, 'claude');
  const texts = () => snapshots.at(-1)?.messages.map(({ text }) => text);

  const reply = (uuid: string, text: string) =>
    line({
      uuid,
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text }] },
    });

  try {
    await eventually(() => texts()?.length === 1);

    const next = Buffer.from(reply('r1', 'First') + reply('r2', 'Café 日本 🎉'));
    const cut = next.indexOf(Buffer.from('🎉')) + 2;

    appendFileSync(transcript, next.subarray(0, cut));
    await eventually(() => texts()?.at(-1) === 'First');

    appendFileSync(transcript, next.subarray(cut));
    await eventually(() => texts()?.at(-1) === 'Café 日本 🎉');
  } finally {
    stop();
    rmSync(home, { recursive: true, force: true });
  }
});
