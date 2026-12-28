import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeAdapter } from './claude';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('claudeAdapter.parse', () => {
  test('parses user, assistant, thinking, tool calls, tool results, and open live tools while skipping sidechains', () => {
    const raw = jsonl(
      {
        uuid: 'u1',
        type: 'user',
        cwd: '/work/visor',
        message: { role: 'user', content: 'Inspect package.json' },
      },
      {
        uuid: 's1',
        type: 'assistant',
        isSidechain: true,
        message: { role: 'assistant', content: [{ type: 'text', text: 'Sidechain note' }] },
      },
      {
        uuid: 'a1',
        type: 'assistant',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [
            { type: 'thinking', thinking: 'Reading package.json first' },
            { type: 'text', text: 'Let me check that file.' },
            { type: 'tool_use', id: 'tu-1', name: 'Read', input: { file_path: 'package.json' } },
          ],
        },
      },
      {
        uuid: 'u2',
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: '{"name":"visor"}' }],
        },
      },
      {
        uuid: 'a2',
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu-2', name: 'Bash', input: { command: 'bun test' } }],
        },
      },
    );

    const parsed = claudeAdapter.parse(raw, 60);

    expect(parsed.model).toBe('claude-sonnet-4-5');
    expect(parsed.hasEarlier).toBe(false);
    expect(parsed.messages).toEqual([
      { id: 'u1', role: 'user', text: 'Inspect package.json' },
      { id: 'a1:thinking:0', role: 'assistant', text: '', thinking: 'Reading package.json first' },
      { id: 'a1:text:1', role: 'assistant', text: 'Let me check that file.' },
      {
        id: 'a1:call:2',
        role: 'tool',
        text: '',
        toolName: 'read',
        toolCallId: 'tu-1',
        toolPhase: 'call',
        toolArguments: '{"file_path":"package.json"}',
      },
      {
        id: 'u2:res:0',
        role: 'tool',
        text: '[{"type":"text","text":"{\\"name\\":\\"visor\\"}"}]',
        toolName: 'read',
        toolCallId: 'tu-1',
        toolPhase: 'result',
      },
      {
        id: 'a2:call:0',
        role: 'tool',
        text: '',
        toolName: 'bash',
        toolCallId: 'tu-2',
        toolPhase: 'call',
        toolArguments: '{"command":"bun test"}',
      },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'tu-2', name: 'bash', arguments: '{"command":"bun test"}', output: '' },
    ]);
  });

  test('shows each reply and reply summary of a turn in order between its tool calls, and no empty thinking', () => {
    const block = (uuid: string, content: object) => ({
      uuid,
      type: 'assistant',
      message: { id: 'msg-1', role: 'assistant', content: [content] },
    });

    const summary = (uuid: string, thinking: string) => ({
      ...block(uuid, { type: 'thinking', thinking, signature: 'sig' }),
      thinkingDisplay: 'updates',
    });

    const result = (uuid: string, id: string) => ({
      uuid,
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
    });

    const raw = jsonl(
      { uuid: 'u1', type: 'user', message: { role: 'user', content: 'What is left?' } },
      summary('a1', ''),
      block('a2', { type: 'text', text: 'Two steps:\n\n1. Build\n   - check the logs' }),
      block('a3', {
        type: 'tool_use',
        id: 'tu-1',
        name: 'Bash',
        input: { command: 'bun run build' },
      }),
      result('u2', 'tu-1'),
      summary('a3s', 'The build is green, so the tests run next.'),
      block('a4', { type: 'tool_use', id: 'tu-2', name: 'Bash', input: { command: 'bun test' } }),
      result('u3', 'tu-2'),
      block('a5', { type: 'text', text: 'Both are done.' }),
    );

    expect(
      claudeAdapter
        .parse(raw, 60)
        .messages.map(({ role, text, toolPhase }) => (role === 'tool' ? toolPhase : text)),
    ).toEqual([
      'What is left?',
      'Two steps:\n\n1. Build\n   - check the logs',
      'call',
      'result',
      'The build is green, so the tests run next.',
      'call',
      'result',
      'Both are done.',
    ]);
  });

  test('caps messages to limit and sets hasEarlier', () => {
    const raw = jsonl(
      { uuid: 'u1', type: 'user', message: { content: 'one' } },
      { uuid: 'u2', type: 'user', message: { content: 'two' } },
      { uuid: 'u3', type: 'user', message: { content: 'three' } },
    );

    const parsed = claudeAdapter.parse(raw, 2);

    expect(parsed.hasEarlier).toBe(true);
    expect(parsed.messages.map((m) => m.text)).toEqual(['two', 'three']);
  });

  test('strips harness XML wrappers and exposes open AskUserQuestion calls', () => {
    const raw = jsonl(
      {
        uuid: 'u1',
        type: 'user',
        message: {
          role: 'user',
          content: '<system-reminder>internal</system-reminder>\nDeploy now',
        },
      },
      {
        uuid: 'a1',
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'tool_use',
              id: 'ask-1',
              name: 'AskUserQuestion',
              input: {
                questions: [
                  {
                    header: 'Target',
                    question: 'Deploy where?',
                    multiSelect: true,
                    options: [
                      { label: 'cake', description: 'Linux server' },
                      { label: 'iPhone', description: 'iOS app' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    );

    const parsed = claudeAdapter.parse(raw, 60);

    expect(parsed.messages[0]?.text).toBe('Deploy now');
    expect(parsed.tools).toEqual([]);
    expect(parsed.question).toEqual({
      id: 'ask-1',
      submitMode: 'tui-menu',
      questions: [
        {
          header: 'Target',
          question: 'Deploy where?',
          multiSelect: true,
          options: [
            { label: 'cake', description: 'Linux server' },
            { label: 'iPhone', description: 'iOS app' },
          ],
        },
      ],
    });
  });

  test('surfaces API errors as system error messages and parses live /model switches', () => {
    const raw = jsonl(
      {
        uuid: 'u1',
        type: 'user',
        timestamp: '2026-11-27T10:00:00Z',
        message: { role: 'user', content: 'Deploy now' },
      },
      {
        uuid: 'a1',
        type: 'assistant',
        timestamp: '2026-11-27T10:00:05Z',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-6',
          content: [{ type: 'thinking', thinking: 'Planning...' }],
        },
      },
      {
        uuid: 'a2',
        type: 'assistant',
        timestamp: '2026-11-27T10:00:10Z',
        isApiErrorMessage: true,
        error: 'rate_limit',
        message: {
          role: 'assistant',
          model: '<synthetic>',
          content: [{ type: 'text', text: 'API Error: Rate limit reached.' }],
        },
      },
      {
        uuid: 's1',
        type: 'system',
        subtype: 'api_error',
        level: 'error',
        error: { message: 'Overloaded — retrying in 5s.' },
      },
      {
        uuid: 'u2',
        type: 'user',
        timestamp: '2026-11-27T10:01:00Z',
        message: {
          role: 'user',
          content:
            '<local-command-stdout>Set model to opus (claude-opus-4-6)</local-command-stdout>',
        },
      },
    );

    const parsed = claudeAdapter.parse(raw, 60);

    expect(parsed.model).toBe('claude-opus-4-6');
    expect(parsed.messages).toEqual([
      { id: 'u1', role: 'user', text: 'Deploy now' },
      { id: 'a1:thinking:0', role: 'assistant', text: '', thinking: 'Planning...' },
      { id: 'a2:error', role: 'system', text: 'API Error: Rate limit reached.', error: true },
      { id: 's1:error', role: 'system', text: 'Overloaded — retrying in 5s.', error: true },
    ]);
  });

  test('enriches model from newer Claude settings.json without overriding newer transcript turns', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-settings-'));

    try {
      const settingsPath = join(home, '.claude', 'settings.json');

      await mkdir(join(home, '.claude'), { recursive: true });
      await writeFile(settingsPath, JSON.stringify({ model: 'opus' }));

      const newer = new Date('2026-11-27T10:05:00Z');
      const older = new Date('2026-11-27T09:00:00Z');

      const base = claudeAdapter.parse(
        jsonl({
          uuid: 'a1',
          type: 'assistant',
          timestamp: '2026-11-27T10:00:00Z',
          message: {
            role: 'assistant',
            model: 'claude-sonnet-4-6',
            content: [{ type: 'text', text: 'Done.' }],
          },
        }),
        60,
      );

      await utimes(settingsPath, newer, newer);

      const overridden = await claudeAdapter.enrich?.(base, {
        sessionId: 's1',
        raw: '',
        env: { HOME: home },
        limit: 60,
      });

      expect(overridden?.model).toBe('opus');

      await utimes(settingsPath, older, older);

      const kept = await claudeAdapter.enrich?.(base, {
        sessionId: 's1',
        raw: '',
        env: { HOME: home },
        limit: 60,
      });

      expect(kept?.model).toBe('claude-sonnet-4-6');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('starts at the effort Claude saves for the model until the transcript sets a newer one', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-effort-'));

    try {
      await mkdir(join(home, '.claude'), { recursive: true });
      await writeFile(
        join(home, '.claude', 'settings.json'),
        JSON.stringify({ effortLevel: 'xhigh' }),
      );

      const context = { sessionId: 's1', raw: '', env: { HOME: home }, limit: 60 };
      const empty = { messages: [], tools: [], hasEarlier: false };

      expect((await claudeAdapter.enrich?.(empty, context))?.thinkingLevel).toBe('xhigh');
      expect(
        (await claudeAdapter.enrich?.({ ...empty, thinkingLevel: 'low' }, context))?.thinkingLevel,
      ).toBe('low');

      await writeFile(
        join(home, '.claude', 'settings.json'),
        JSON.stringify({
          effortLevel: 'xhigh',
          modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } },
        }),
      );

      const opus = { ...empty, model: 'claude-opus-5-5' };

      expect((await claudeAdapter.enrich?.(opus, context))?.thinkingLevel).toBe('high');
      expect(
        (await claudeAdapter.enrich?.({ ...opus, model: 'claude-sonnet-5-5' }, context))
          ?.thinkingLevel,
      ).toBeUndefined();
      expect(
        (
          await claudeAdapter.enrich?.(
            { ...opus, thinkingLevel: 'low', lastThinkingAtMs: Date.now() + 60_000 },
            context,
          )
        )?.thinkingLevel,
      ).toBe('low');

      const olderAnswer = claudeAdapter.parse(
        jsonl({
          type: 'user',
          uuid: 'e1',
          timestamp: '2020-01-01T00:00:00.000Z',
          message: {
            role: 'user',
            content:
              '<local-command-stdout>Set effort level to low (this session only)</local-command-stdout>',
          },
        }),
        60,
      );

      expect(
        (await claudeAdapter.enrich?.({ ...olderAnswer, model: 'claude-opus-5-5' }, context))
          ?.thinkingLevel,
      ).toBe('high');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('claudeAdapter.discover', () => {
  test('looks where CLAUDE_CONFIG_DIR says', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-'));
    const config = join(home, 'elsewhere');

    try {
      await mkdir(join(config, 'projects', '-work-my-app'), { recursive: true });
      await writeFile(
        join(config, 'projects', '-work-my-app', 'session-a.jsonl'),
        jsonl({ type: 'user', cwd: '/work/my.app', message: { content: 'Fix login bug' } }),
      );

      const env = { HOME: home, CLAUDE_CONFIG_DIR: config };

      expect((await claudeAdapter.discover('/work/my.app', env)).map((c) => c.id)).toEqual([
        'session-a',
      ]);
      expect(await claudeAdapter.discover('/work/my.app', { HOME: home })).toEqual([]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('matches encoded project directory, falls back to entry cwd, and skips symlinks', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-'));

    try {
      const encodedDir = join(home, '.claude', 'projects', '-work-my-app');
      const altDir = join(home, '.claude', 'projects', 'custom-folder');

      await mkdir(encodedDir, { recursive: true });
      await mkdir(altDir, { recursive: true });

      const directFile = join(encodedDir, 'session-a.jsonl');
      const altFile = join(altDir, 'session-b.jsonl');
      const outside = join(home, 'secret.jsonl');

      await writeFile(
        directFile,
        jsonl({ type: 'user', cwd: '/work/my.app', message: { content: 'Fix login bug' } }),
      );
      await writeFile(
        altFile,
        jsonl({ type: 'user', cwd: '/other/repo', message: { content: 'Other repo' } }),
      );
      await writeFile(outside, jsonl({ type: 'user', message: { content: 'secret' } }));
      await symlink(outside, join(encodedDir, 'linked.jsonl'));

      const direct = await claudeAdapter.discover('/work/my.app', { HOME: home });

      expect(direct.map((c) => c.id)).toEqual(['session-a']);
      expect(direct[0]?.title).toBe('Fix login bug');

      const fallback = await claudeAdapter.discover('/other/repo', { HOME: home });

      expect(fallback.map((c) => c.id)).toEqual(['session-b']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('finds a directory whose name Claude Code writes with dashes', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-'));
    const directory = join(home, '.claude', 'projects', '-work-my-app-v1-x');

    try {
      await mkdir(directory, { recursive: true });
      await writeFile(
        join(directory, 'session-a.jsonl'),
        jsonl({ type: 'user', message: { content: 'Fix login bug' } }),
      );

      const found = await claudeAdapter.discover('/work/my_app@v1~x', { HOME: home });

      expect(found.map(({ id }) => id)).toEqual(['session-a']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

test("shows the owner's message with its image, not the file note Claude Code adds after it", () => {
  const raw = jsonl(
    {
      uuid: 'u1',
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: '[Image #1] Why does this look odd?' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
          },
        ],
      },
    },
    {
      uuid: 'u2',
      type: 'user',
      isMeta: true,
      message: {
        role: 'user',
        content: [{ type: 'text', text: '[Image: source: /tmp/uploads/photo-1.jpg]' }],
      },
    },
  );

  const messages = claudeAdapter.parse(raw, 60).messages;

  expect(messages.map((message) => message.text)).toEqual(['[Image #1] Why does this look odd?']);
  expect(messages[0]?.images).toHaveLength(1);
});

test('shows a compaction as a note, not its summary as the owner speaking', () => {
  const raw = jsonl(
    { uuid: 'u1', type: 'user', message: { role: 'user', content: 'Fix the login bug' } },
    {
      uuid: 'c1',
      type: 'system',
      subtype: 'compact_boundary',
      content: 'Conversation compacted',
      compactMetadata: { trigger: 'auto' },
    },
    {
      uuid: 's1',
      type: 'user',
      isCompactSummary: true,
      isVisibleInTranscriptOnly: true,
      message: {
        role: 'user',
        content:
          'This session is being continued from a previous conversation that ran out of context.',
      },
    },
    { uuid: 'u2', type: 'user', message: { role: 'user', content: 'Now the logout bug' } },
  );

  expect(claudeAdapter.parse(raw, 60).messages.map(({ role, text }) => ({ role, text }))).toEqual([
    { role: 'user', text: 'Fix the login bug' },
    { role: 'system', text: 'Conversation compacted' },
    { role: 'user', text: 'Now the logout bug' },
  ]);
});

test("shows a background task's end as a note with its summary, not as the owner speaking", () => {
  const raw = jsonl({
    uuid: 't1',
    type: 'user',
    origin: { kind: 'task-notification', producer: 'session-task' },
    promptSource: 'system',
    message: {
      role: 'user',
      content:
        '<task-notification>\n<task-id>a4aa</task-id>\n<status>completed</status>\n<summary>Agent "Hardening: push" finished</summary>\n<result>Stream 4 is done.</result>\n</task-notification>',
    },
  });

  expect(claudeAdapter.parse(raw, 60).messages.map(({ role, text }) => ({ role, text }))).toEqual([
    { role: 'system', text: 'Agent "Hardening: push" finished' },
  ]);
});

test('shows what the owner sends mid-turn, and task reports that land then as notes', () => {
  const raw = jsonl(
    {
      uuid: 'a1',
      type: 'attachment',
      attachment: {
        type: 'queued_command',
        prompt: 'Also deploy afterwards',
        commandMode: 'prompt',
        origin: { kind: 'human' },
      },
    },
    {
      uuid: 'a2',
      type: 'attachment',
      attachment: {
        type: 'queued_command',
        prompt: [
          { type: 'text', text: "[Image #2] I don't think we should show this" },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
          },
        ],
        origin: { kind: 'human' },
      },
    },
    {
      uuid: 'a3',
      type: 'attachment',
      attachment: {
        type: 'queued_command',
        prompt:
          '<task-notification>\n<summary>Agent "Zod rewrite" finished</summary>\n</task-notification>',
        origin: { kind: 'task-notification' },
      },
    },
    { uuid: 'a4', type: 'attachment', attachment: { type: 'edited_text_file', filename: 'a.ts' } },
  );

  expect(
    claudeAdapter.parse(raw, 60).messages.map(({ role, text, images }) => ({
      role,
      text,
      images: images?.length ?? 0,
    })),
  ).toEqual([
    { role: 'user', text: 'Also deploy afterwards', images: 0 },
    { role: 'user', text: "[Image #2] I don't think we should show this", images: 1 },
    { role: 'system', text: 'Agent "Zod rewrite" finished', images: 0 },
  ]);
});

test("shows another agent's message as its report, not as the owner speaking", () => {
  const raw = jsonl({
    uuid: 'a1',
    type: 'attachment',
    attachment: {
      type: 'queued_command',
      prompt: '<agent-message from="a041">\nThe popup is ready.\n</agent-message>',
      origin: {
        kind: 'peer',
        name: 'Coder',
        body: '<artifact-content-authored-by-others/>\nThis agent read content by others.\nThe popup is ready.',
      },
    },
  });

  expect(claudeAdapter.parse(raw, 60).messages).toEqual([
    { id: 'a1', role: 'user', source: 'agent', agent: 'Coder', text: 'The popup is ready.' },
  ]);
});

test("counts a compacted conversation's own tokens until the next reply says", () => {
  const raw = jsonl(
    {
      uuid: 'r1',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: 'Done.' }],
        usage: { input_tokens: 366_199 },
      },
    },
    {
      uuid: 's1',
      type: 'system',
      subtype: 'compact_boundary',
      compactMetadata: { preTokens: 367_339, postTokens: 49_990 },
    },
  );

  expect(claudeAdapter.parse(raw, 60).contextTokens).toBe(49_990);
});

test('keeps pasted text but drops the tags Claude Code wraps it in', () => {
  const raw = jsonl({
    uuid: 'u1',
    type: 'user',
    message: {
      role: 'user',
      content:
        'Here is the handoff.\n\n<pasted_content id="316b">\n# Voice cleanup\nFix hold-to-talk.\n</pasted_content id="316b">\n',
    },
  });

  expect(claudeAdapter.parse(raw, 60).messages.map((message) => message.text)).toEqual([
    'Here is the handoff.\n\n# Voice cleanup\nFix hold-to-talk.',
  ]);
});

test('names the session a Claude Code process is in from its record of that pid', async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-claude-process-'));

  try {
    await mkdir(join(home, '.claude', 'sessions'), { recursive: true });
    await writeFile(
      join(home, '.claude', 'sessions', '4242.json'),
      JSON.stringify({ pid: 4242, sessionId: 'fcb5e606-2fe1-4736-85c9-ba8293f00fa1' }),
    );
    await writeFile(
      join(home, '.claude', 'sessions', '4343.json'),
      JSON.stringify({ pid: 9999, sessionId: 'stale' }),
    );

    expect(await claudeAdapter.processSession?.(4242, { HOME: home })).toBe(
      'fcb5e606-2fe1-4736-85c9-ba8293f00fa1',
    );
    expect(await claudeAdapter.processSession?.(4343, { HOME: home })).toBeUndefined();
    expect(await claudeAdapter.processSession?.(4444, { HOME: home })).toBeUndefined();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

describe('a session moved to the background', () => {
  const START = Date.parse('2026-12-28T00:00:00Z');

  const said = (type: 'user' | 'assistant', text: string) => ({
    type,
    message: { role: type, content: text },
  });

  const movedTo = (continuedInSessionId: string) => ({
    type: 'continued-in',
    continuedInSessionId,
  });

  const sessionOf = async (
    transcripts: Record<string, object[]>,
    { cwd, folder } = { cwd: '/work/visor', folder: '-work-visor' },
  ) => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-moved-'));
    const project = join(home, '.claude', 'projects', folder);
    const processes = join(home, '.claude', 'sessions');

    try {
      await Promise.all([
        mkdir(project, { recursive: true }),
        mkdir(processes, { recursive: true }),
      ]);
      await Promise.all([
        ...Object.entries(transcripts).map(([id, entries]) =>
          writeFile(join(project, `${id}.jsonl`), jsonl(...entries)),
        ),
        writeFile(
          join(processes, '4242.json'),
          JSON.stringify({ pid: 4242, sessionId: 'first', cwd, startedAt: 1 }),
        ),
        writeFile(
          join(processes, '5151.json'),
          JSON.stringify({ pid: 5151, sessionId: 'third', cwd, startedAt: START }),
        ),
      ]);

      const queued = {
        type: 'queue-operation',
        operation: 'enqueue',
        timestamp: new Date(START - 1000).toISOString(),
        content: 'Sent before the move',
      };

      const parsed = claudeAdapter.parse(jsonl(queued), 60);

      const enriched = await claudeAdapter.enrich?.(parsed, {
        sessionId: null,
        raw: '',
        env: { HOME: home },
        limit: 60,
        pid: 4242,
      });

      return {
        session: await claudeAdapter.processSession?.(4242, { HOME: home }),
        waiting: enriched?.queue?.waiting.length,
      };
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  };

  test('is followed to where it goes on, and to the process it runs in', async () => {
    expect(
      await sessionOf({
        first: [said('user', 'Start'), movedTo('second')],
        second: [said('assistant', 'On it'), movedTo('third'), { type: 'ai-title', aiTitle: 'x' }],
        third: [said('assistant', 'Done')],
      }),
    ).toEqual({ session: 'third', waiting: 0 });
  });

  test('is followed from a directory whose name Claude Code writes with dashes', async () => {
    expect(
      await sessionOf(
        {
          first: [said('user', 'Start'), movedTo('third')],
          third: [said('assistant', 'Done')],
        },
        { cwd: '/work/my_app@v1~x', folder: '-work-my-app-v1-x' },
      ),
    ).toEqual({ session: 'third', waiting: 0 });
  });

  test('is left alone once the owner goes on in the first one', async () => {
    expect(
      await sessionOf({
        first: [movedTo('third'), said('user', 'Back here')],
        third: [said('assistant', 'Done')],
      }),
    ).toEqual({ session: 'first', waiting: 1 });
  });
});

test("reads Claude Code's effort from its `/effort` answer, as its transcript writes it", () => {
  const raw = jsonl(
    {
      type: 'user',
      uuid: 'c1',
      message: {
        role: 'user',
        content:
          '<command-name>/effort</command-name>\n            <command-message>effort</command-message>\n            <command-args></command-args>',
      },
    },
    {
      type: 'user',
      uuid: 'c2',
      message: {
        role: 'user',
        content:
          '<local-command-stdout>Set effort level to xhigh (saved as your default for new sessions): Deeper reasoning than high, just below maximum (on supported models)</local-command-stdout>',
      },
    },
  );

  expect(claudeAdapter.parse(raw, 60).thinkingLevel).toBe('xhigh');
  expect(claudeAdapter.parse(jsonl(), 60).thinkingLevel).toBeUndefined();
});

test('reads the level Claude Code kept or capped an `/effort` at', () => {
  const answer = (stdout: string) =>
    claudeAdapter.parse(
      jsonl({
        type: 'user',
        uuid: 'c1',
        message: {
          role: 'user',
          content: `<local-command-stdout>${stdout}</local-command-stdout>`,
        },
      }),
      60,
    ).thinkingLevel;

  expect(answer('Kept effort level as high')).toBe('high');
  expect(
    answer(
      "Effort 'max' exceeds the cap for Opus set by your settings or organization; set to 'xhigh' instead (this session only): Deeper reasoning than high",
    ),
  ).toBe('xhigh');
  expect(answer("Couldn't set effort level: settings are read-only")).toBeUndefined();
});

describe('Claude Code subagents', () => {
  const sidechain = (agentId: string, uuid: string, type: string, content: unknown) => ({
    uuid,
    type,
    isSidechain: true,
    agentId,
    message: { role: type, content },
  });

  test("lists a session's subagents from the directory beside it, finished, working or stopped", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-agents-'));

    try {
      const project = join(home, '.claude', 'projects', '-work-visor');
      const directory = join(project, 'sess-1', 'subagents');

      const agent = (id: string, meta: object, last: object) =>
        Promise.all([
          writeFile(
            join(directory, `agent-${id}.jsonl`),
            jsonl(sidechain(id, `${id}-u`, 'user', 'Look into it'), last),
          ),
          writeFile(join(directory, `agent-${id}.meta.json`), JSON.stringify(meta)),
        ]);

      const working = (id: string) =>
        sidechain(id, `${id}-a`, 'assistant', [{ type: 'text', text: 'On it.' }]);

      await mkdir(directory, { recursive: true });
      await writeFile(
        join(project, 'sess-1.jsonl'),
        jsonl({
          uuid: 'u1',
          type: 'user',
          cwd: '/work/visor',
          message: { content: 'Look around' },
        }),
      );
      await agent(
        'a1',
        { agentType: 'Explore', description: 'Find the routes', finished: true },
        working('a1'),
      );
      await agent(
        'a2',
        { agentType: 'general-purpose', description: 'Fix the bug' },
        working('a2'),
      );
      await agent(
        'a3',
        { agentType: 'Reviewer', description: 'Review the fix' },
        sidechain('a3', 'a3-stop', 'user', [
          { type: 'text', text: '[Request interrupted by user]' },
        ]),
      );

      const [session] = await claudeAdapter.discover('/work/visor', { HOME: home });

      const listing = session
        ? await claudeAdapter.subagents?.(session, { HOME: home })
        : undefined;

      expect(
        listing?.agents
          .map(({ id, name, description, state }) => ({ id, name, description, state }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([
        { id: 'a1', name: 'Explore', description: 'Find the routes', state: 'done' },
        { id: 'a2', name: 'general-purpose', description: 'Fix the bug', state: 'running' },
        { id: 'a3', name: 'Reviewer', description: 'Review the fix', state: 'done' },
      ]);
      expect(listing?.watchPaths).toContain(join(await realpath(project), 'sess-1', 'subagents'));

      await mkdir(join(home, '.claude', 'sessions'));
      await writeFile(
        join(home, '.claude', 'sessions', '4242.json'),
        JSON.stringify({ pid: 4242, sessionId: 'sess-1', startedAt: Date.now() + 60_000 }),
      );

      const resumed = session && (await claudeAdapter.subagents?.(session, { HOME: home }, 4242));

      expect(resumed?.agents.find(({ id }) => id === 'a2')?.state).toBe('stopped');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('reads only the entries of the subagent asked for, which a session leaves out', () => {
    const raw = jsonl(
      sidechain('a1', 'u1', 'user', 'Find the routes'),
      sidechain('a2', 'x1', 'assistant', [{ type: 'text', text: 'Another agent' }]),
      sidechain('a1', 'r1', 'assistant', [{ type: 'text', text: 'They live in server.' }]),
    );

    expect(claudeAdapter.parse(raw, 60, 'a1').messages.map(({ text }) => text)).toEqual([
      'Find the routes',
      'They live in server.',
    ]);
    expect(claudeAdapter.parse(raw, 60).messages).toEqual([]);
  });

  test('shows what the owner sends a working subagent as their own message', () => {
    const wrapped = (origin: string) => ({
      ...sidechain(
        'a1',
        `m-${origin}`,
        'user',
        'The user sent a new message while you were working:\nIs Lighthouse enough?\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.',
      ),
      isMeta: true,
      origin: { kind: origin },
    });

    const raw = jsonl(
      sidechain('a1', 'u1', 'user', 'Find the routes'),
      wrapped('human'),
      wrapped('coordinator'),
    );

    expect(claudeAdapter.parse(raw, 60, 'a1').messages.map(({ text }) => text)).toEqual([
      'Find the routes',
      'Is Lighthouse enough?',
    ]);
  });
});

test('detects claude.ai artifact links the reply shares from non-error tool results and keeps each latest title', () => {
  const raw = jsonl(
    {
      uuid: 'a1',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'tu-1',
            name: 'mcp__codemode__execute',
            input: { code: 'createArtifact(...)' },
          },
        ],
      },
    },
    {
      uuid: 'u1',
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tu-1',
            content:
              '{"url":"https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf","title":"Draft canvas"}',
          },
        ],
      },
    },
    {
      uuid: 'a2',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-2', name: 'Bash', input: { command: 'node publish.mjs' } },
        ],
      },
    },
    {
      uuid: 'u2',
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tu-2',
            content:
              'Updated https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf\nFailed draft ignored later',
          },
        ],
      },
    },
    {
      uuid: 'a3',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tu-3', name: 'Bash', input: { command: 'node rename.mjs' } },
          { type: 'tool_use', id: 'tu-4', name: 'Bash', input: { command: 'node fail.mjs' } },
          { type: 'tool_use', id: 'tu-5', name: 'Read', input: { file_path: 'docs/notes.md' } },
          { type: 'tool_use', id: 'tu-6', name: 'Grep', input: { pattern: 'claude.ai' } },
          { type: 'tool_use', id: 'tu-7', name: 'WebFetch', input: { url: 'https://example.com' } },
        ],
      },
    },
    {
      uuid: 'u3',
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'tu-3',
            content: [
              {
                type: 'text',
                text: 'Renamed: {"url":"https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf","title":"Final canvas"}',
              },
              { type: 'text', text: 'Bare: https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD' },
            ],
          },
          {
            type: 'tool_result',
            tool_use_id: 'tu-4',
            is_error: true,
            content: 'Error touching https://claude.ai/artifact/broken1',
          },
          {
            type: 'tool_result',
            tool_use_id: 'tu-5',
            content: 'Docs mention [Design](https://claude.ai/artifact/from-read)',
          },
          {
            type: 'tool_result',
            tool_use_id: 'tu-6',
            content: 'src/test.ts:1:https://claude.ai/artifact/from-grep',
          },
          {
            type: 'tool_result',
            tool_use_id: 'tu-7',
            content: 'Fetched https://claude.ai/artifact/from-fetch',
          },
        ],
      },
    },
    {
      uuid: 'a4',
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'The canvas is at https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf and the system at https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD.',
          },
        ],
      },
    },
  );

  const parsed = claudeAdapter.parse(raw, 60);

  const finalCanvas = {
    id: 'Pegyn9nkfvQ1RM5TEmgawf',
    title: 'Final canvas',
    url: 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf',
  };

  const untitled = {
    id: 'MEM5dpiWzY46eBFfYLL9ZD',
    title: 'Claude artifact',
    url: 'https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD',
  };

  expect(parsed.artifacts).toEqual([finalCanvas, untitled]);
  expect(parsed.messages.find((message) => message.id === 'u1:res:0')?.artifacts).toEqual([
    finalCanvas,
  ]);
  expect(parsed.messages.find((message) => message.id === 'u2:res:0')?.artifacts).toEqual([
    finalCanvas,
  ]);
  expect(parsed.messages.find((message) => message.id === 'u3:res:0')?.artifacts).toEqual([
    finalCanvas,
    untitled,
  ]);
  expect(parsed.messages.find((message) => message.id === 'u3:res:1')?.artifacts).toBeUndefined();
  expect(parsed.messages.find((message) => message.id === 'u3:res:2')?.artifacts).toBeUndefined();
  expect(parsed.messages.find((message) => message.id === 'u3:res:3')?.artifacts).toBeUndefined();
  expect(parsed.messages.find((message) => message.id === 'u3:res:4')?.artifacts).toBeUndefined();
});

test('shows what the owner ran, and what Claude Code answered itself, as they read on its screen', () => {
  const user = (uuid: string, content: string) => ({
    uuid,
    type: 'user',
    timestamp: '2026-12-22T08:00:00.000Z',
    message: { role: 'user', content },
  });

  const system = (uuid: string, subtype: string, content: string) => ({
    uuid,
    type: 'system',
    subtype,
    content,
    level: 'info',
  });

  const { messages } = claudeAdapter.parse(
    jsonl(
      user('u1', '<bash-input>git status</bash-input>'),
      user('u2', '<bash-stdout>\u001b[32mclean\u001b[0m</bash-stdout><bash-stderr></bash-stderr>'),
      system(
        'u3',
        'local_command',
        '<command-name>/context</command-name><command-message>context</command-message><command-args></command-args>',
      ),
      system(
        'u4',
        'local_command',
        '<local-command-stdout>Tokens\n12k of 200k</local-command-stdout>',
      ),
      system('u5', 'informational', 'Unknown command: /nope'),
      user('u6', '[Request interrupted by user for tool use]'),
      {
        ...user(
          'u7',
          '<task-notification><summary>Agent &quot;Review&quot; ran a &amp;&amp; b</summary></task-notification>',
        ),
        origin: { kind: 'task-notification' },
      },
    ),
    60,
  );

  expect(messages.map(({ role, text, shell }) => [role, text, shell?.output])).toEqual([
    ['user', 'git status', 'clean'],
    ['user', '/context', 'Tokens\n12k of 200k'],
    ['system', 'Unknown command: /nope', undefined],
    ['system', 'Interrupted', undefined],
    ['system', 'Agent "Review" ran a && b', undefined],
  ]);
});

test('reads the effort each reply ran at, and one set since', () => {
  const replied = {
    uuid: 'a1',
    type: 'assistant',
    effort: 'medium',
    timestamp: '2026-12-22T08:00:00.000Z',
    message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
  };

  const set = {
    uuid: 's1',
    type: 'system',
    subtype: 'local_command',
    timestamp: '2026-12-22T08:01:00.000Z',
    content: '<local-command-stdout>Set effort level to high</local-command-stdout>',
  };

  expect(claudeAdapter.parse(jsonl(replied), 60).thinkingLevel).toBe('medium');
  expect(claudeAdapter.parse(jsonl(replied, set), 60).thinkingLevel).toBe('high');
});
