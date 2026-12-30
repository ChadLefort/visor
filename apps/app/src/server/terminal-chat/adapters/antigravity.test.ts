import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createTerminalChatService } from '../service';
import { antigravityAdapter } from './antigravity';
import { readAntigravityConversationErrors } from './antigravity-errors';

const encodeVarint = (value: number | bigint): number[] => {
  const out: number[] = [];
  let remaining = BigInt(value);

  while (remaining >= 0x80n) {
    out.push(Number((remaining & 0x7fn) | 0x80n));
    remaining >>= 7n;
  }

  out.push(Number(remaining));

  return out;
};

const varintField = (fieldNumber: number, value: number | bigint) =>
  new Uint8Array([...encodeVarint(fieldNumber * 8), ...encodeVarint(value)]);

const lengthField = (fieldNumber: number, body: Uint8Array) =>
  new Uint8Array([...encodeVarint(fieldNumber * 8 + 2), ...encodeVarint(body.length), ...body]);

const utf8Field = (fieldNumber: number, value: string) =>
  lengthField(fieldNumber, new TextEncoder().encode(value));

const concatBytes = (...parts: Uint8Array[]) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;

  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
};

const errorStepPayload = (fields: {
  userMessage?: string;
  shortError?: string;
  errorId?: string;
}) => {
  const parts: Uint8Array[] = [];

  if (fields.userMessage) parts.push(utf8Field(1, fields.userMessage));

  if (fields.shortError) parts.push(utf8Field(2, fields.shortError));

  if (fields.errorId) parts.push(utf8Field(6, fields.errorId));

  return lengthField(24, lengthField(3, concatBytes(...parts)));
};

const writeErrorSteps = async (
  agyDir: string,
  conversationId: string,
  steps: [idx: number, payload: Uint8Array][],
) => {
  await mkdir(join(agyDir, 'conversations'), { recursive: true });

  const db = new Database(join(agyDir, 'conversations', `${conversationId}.db`));

  db.run(
    'CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer NOT NULL DEFAULT 0, status integer NOT NULL DEFAULT 0, step_payload blob)',
  );

  for (const [idx, payload] of steps) {
    db.run('INSERT INTO steps (idx, step_type, status, step_payload) VALUES (?, 17, 3, ?)', [
      idx,
      payload,
    ]);
  }

  db.close();
};

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('antigravityAdapter.parse', () => {
  test('parses USER_INPUT and PLANNER_RESPONSE entries with thinking, model, and normalized tool calls', () => {
    const raw = jsonl(
      { type: 'USER_INPUT', content: 'Find the config file', cwd: '/work/visor' },
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-2.5-pro',
        thinking: 'Searching workspace for config',
        response: 'Searching now.',
        tool_calls: [
          { id: 'ag-1', name: 'find_by_name', args: { pattern: '*.json' } },
          { id: 'ag-2', name: 'mcp__visor__todos', args: {} },
        ],
      },
      { type: 'TOOL_RESULT', tool_call_id: 'ag-1', output: 'package.json' },
    );

    const parsed = antigravityAdapter.parse(raw, 60);

    expect(parsed.model).toBe('gemini-2.5-pro');
    expect(parsed.messages).toEqual([
      { id: 'agy-0', role: 'user', text: 'Find the config file' },
      {
        id: 'agy-1:thinking',
        role: 'assistant',
        text: '',
        thinking: 'Searching workspace for config',
      },
      { id: 'agy-1:text', role: 'assistant', text: 'Searching now.' },
      {
        id: 'agy-1:call:0',
        role: 'tool',
        text: '',
        toolName: 'find_files',
        toolCallId: 'ag-1',
        toolPhase: 'call',
        toolArguments: '{"pattern":"*.json"}',
      },
      {
        id: 'agy-1:call:1',
        role: 'tool',
        text: '',
        toolName: 'mcp__visor__todos',
        toolCallId: 'ag-2',
        toolPhase: 'call',
        toolArguments: '{}',
      },
      {
        id: 'agy-2',
        role: 'tool',
        text: '[{"type":"text","text":"package.json"}]',
        toolName: 'find_files',
        toolCallId: 'ag-1',
        toolPhase: 'result',
      },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'ag-2', name: 'mcp__visor__todos', arguments: '{}', output: '' },
    ]);
  });

  test('strips USER_REQUEST/ADDITIONAL_METADATA wrappers, resolves GENERIC tool results, unwraps args, and surfaces open ask_question', () => {
    const raw = jsonl(
      {
        type: 'USER_INPUT',
        content:
          '<USER_REQUEST>\nFix the model switcher\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-11-26.\n</ADDITIONAL_METADATA>',
      },
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        input_tokens: 12_000,
        cache_read_tokens: 188_000,
        tool_calls: [{ name: 'read_file', args: { Path: '"/work/visor/package.json"' } }],
      },
      { type: 'GENERIC', status: 'DONE', content: '{"name":"visor"}' },
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        tool_calls: [
          {
            name: 'ask_question',
            args: {
              questions: JSON.stringify([
                {
                  question: 'Which platform first?',
                  options: ['iOS', 'Web'],
                  is_multi_select: false,
                },
              ]),
            },
          },
        ],
      },
    );

    const parsed = antigravityAdapter.parse(raw, 60);

    expect(parsed.messages[0]).toEqual({
      id: 'agy-0',
      role: 'user',
      text: 'Fix the model switcher',
    });
    expect(parsed.messages[1]?.toolArguments).toBe('{"path":"/work/visor/package.json"}');
    expect(parsed.messages[2]?.toolPhase).toBe('result');
    expect(parsed.contextTokens).toBe(200_000);
    expect(parsed.tools).toEqual([]);
    expect(parsed.question).toEqual({
      id: 'agy-3:call:0',
      submitMode: 'tui-menu',
      questions: [
        {
          question: 'Which platform first?',
          options: [{ label: 'iOS' }, { label: 'Web' }],
        },
      ],
    });
  });

  test('normalizes call_mcp_tool, update_steps, GENERIC timestamps, and user media refs', () => {
    const raw = jsonl(
      {
        type: 'USER_INPUT',
        content: '<USER_REQUEST>\nSee screenshot\n</USER_REQUEST>',
        media: [{ mime_type: 'image/jpeg', uri: '/brain/conv/.user_uploaded/shot.jpg' }],
      },
      {
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: '"visor"',
              ToolName: '"web_fetch"',
              Arguments: '{"url":"https://example.com"}',
            },
          },
          {
            name: 'update_steps',
            args: {
              steps: JSON.stringify([
                { status: 'done', title: 'Step 1' },
                { status: 'in_progress', title: 'Build UI' },
              ]),
            },
          },
        ],
      },
      {
        type: 'GENERIC',
        content: 'Created At: 2026-11-26T08:00:00Z\nCompleted At: 2026-11-26T08:00:01Z\nFetched OK',
      },
      { type: 'GENERIC', content: 'Created At: 2026-11-26T08:00:01Z\nOK' },
    );

    const parsed = antigravityAdapter.parse(raw, 60);

    expect(parsed.pendingImages).toEqual([
      {
        messageId: 'agy-0',
        uri: '/brain/conv/.user_uploaded/shot.jpg',
        mimeType: 'image/jpeg',
      },
    ]);
    expect(parsed.messages[1]?.toolName).toBe('mcp__visor__web_fetch');
    expect(parsed.messages[1]?.toolArguments).toBe('{"url":"https://example.com"}');
    expect(parsed.messages[2]?.toolName).toBe('checklist');
    expect(parsed.messages[2]?.toolArguments).toContain('"prompt":"1/2 · Build UI"');
    expect(parsed.messages[3]?.text).toBe('[{"type":"text","text":"Fetched OK"}]');
    expect(parsed.tools).toEqual([]);
  });
});

describe('antigravityAdapter.discover', () => {
  test('prefers matching workspace cwd and falls back to recent sessions when unmatched', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-'));

    try {
      const convA = join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'conv-a',
        '.system_generated',
        'logs',
      );

      const convB = join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'conv-b',
        '.system_generated',
        'logs',
      );

      await mkdir(convA, { recursive: true });
      await mkdir(convB, { recursive: true });
      await writeFile(
        join(convA, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', cwd: '/work/visor', content: 'Workspace A' }),
      );
      await writeFile(
        join(convB, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', cwd: '/work/other', content: 'Workspace B' }),
      );

      const matched = await antigravityAdapter.discover('/work/visor', { HOME: home });

      expect(matched.map((c) => c.id)).toEqual(['conv-a']);

      const fallback = await antigravityAdapter.discover('/work/unseen', { HOME: home });

      expect(fallback.map((c) => c.id).sort()).toEqual(['conv-a', 'conv-b']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('uses conversation_summaries.db titles/workspaces and filters out subagent transcripts', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-db-'));

    try {
      const agyDir = join(home, '.gemini', 'antigravity-cli');
      const mainLogs = join(agyDir, 'brain', 'main-conv', '.system_generated', 'logs');
      const subLogs = join(agyDir, 'brain', 'sub-conv', '.system_generated', 'logs');
      const orphanSubLogs = join(agyDir, 'brain', 'orphan-sub', '.system_generated', 'logs');

      await mkdir(mainLogs, { recursive: true });
      await mkdir(subLogs, { recursive: true });
      await mkdir(orphanSubLogs, { recursive: true });

      await writeFile(
        join(mainLogs, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', content: '<USER_REQUEST>\nRaw long prompt\n</USER_REQUEST>' }),
      );
      await writeFile(
        join(subLogs, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', content: 'Delegated subagent prompt' }),
      );
      await writeFile(
        join(orphanSubLogs, 'transcript.jsonl'),
        jsonl({ type: 'SYSTEM_MESSAGE', source: 'SYSTEM', content: 'Subagent task' }),
      );

      const db = new Database(join(agyDir, 'conversation_summaries.db'));

      db.run(
        'CREATE TABLE conversation_summaries (conversation_id text, title text, workspace_uris text, parent_conversation_id text, nesting_depth integer)',
      );
      db.run('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)', [
        'main-conv',
        'Clean Summary Title',
        '["file:///work/visor"]',
        '',
        0,
      ]);
      db.run('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)', [
        'sub-conv',
        'Subagent Summary',
        '["file:///work/visor"]',
        'main-conv',
        1,
      ]);
      db.close();

      const found = await antigravityAdapter.discover('/work/visor', { HOME: home });

      expect(found.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd }))).toEqual([
        { id: 'main-conv', title: 'Clean Summary Title', cwd: '/work/visor' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('Antigravity error steps and live settings model', () => {
  test('decodes quota and generic error steps from the conversation database', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-errors-'));

    try {
      const agyDir = join(home, '.gemini', 'antigravity-cli');

      const payloadWithWideVarints = concatBytes(
        varintField(1, 0xff_ff_ff_ff_ff_ff_ff_ffn),
        lengthField(
          24,
          concatBytes(
            varintField(2, 1_764_200_000_000_000_000n),
            lengthField(
              3,
              concatBytes(
                varintField(5, (1n << 40n) + 7n),
                utf8Field(1, 'Quota exhausted after long varint.'),
                utf8Field(6, 'err-wide-64'),
              ),
            ),
          ),
        ),
      );

      await writeErrorSteps(agyDir, 'conv-errors', [
        [
          1,
          errorStepPayload({
            userMessage: 'Third-party quota reached. Resets in 133h.',
            shortError: 'RESOURCE_EXHAUSTED (code 429): Third-party quota reached. Resets in 133h.',
            errorId: 'err-uuid-397',
          }),
        ],
        [
          2,
          errorStepPayload({
            userMessage: 'Agent execution terminated due to error.',
            shortError: 'NOT_FOUND (code 404): Requested entity was not found.',
            errorId: 'err-uuid-192',
          }),
        ],
        [3, payloadWithWideVarints],
      ]);

      expect(readAntigravityConversationErrors(agyDir, 'conv-errors')).toEqual([
        { idx: 1, text: 'Third-party quota reached. Resets in 133h.\nError ID: err-uuid-397' },
        {
          idx: 2,
          text: 'Agent execution terminated due to error.\nNOT_FOUND (code 404): Requested entity was not found.\nError ID: err-uuid-192',
        },
        { idx: 3, text: 'Quota exhausted after long varint.\nError ID: err-wide-64' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('interleaves DB error steps by step_index and overrides model from newer settings.json', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-enrich-'));

    try {
      const agyDir = join(home, '.gemini', 'antigravity-cli');
      const settingsPath = join(agyDir, 'settings.json');

      const raw = jsonl(
        { step_index: 10, type: 'USER_INPUT', content: 'First prompt' },
        {
          step_index: 11,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-11-27T10:00:00Z',
          model: 'claude-opus-5-5-high',
          thinking: 'Checking...',
          content: 'Working on it.',
        },
        { step_index: 12, type: 'USER_INPUT', content: 'Continue' },
        { step_index: 14, type: 'USER_INPUT', content: 'Try again' },
      );

      await writeErrorSteps(agyDir, 'conv-1', [
        [4, errorStepPayload({ userMessage: 'Ancient error before tail window' })],
        [13, errorStepPayload({ userMessage: 'Third-party quota reached.' })],
        [15, errorStepPayload({ userMessage: 'Still rate limited.' })],
      ]);
      await writeFile(settingsPath, JSON.stringify({ model: 'Gemini 4 Neon (XHigh)' }));

      const enrichedWithSettingsAt = async (iso: string) => {
        await utimes(settingsPath, new Date(iso), new Date(iso));

        return antigravityAdapter.enrich?.(antigravityAdapter.parse(raw, 60), {
          sessionId: 'conv-1',
          env: { HOME: home },
          limit: 60,
        });
      };

      const parsed = await enrichedWithSettingsAt('2026-11-27T10:05:00Z');

      expect(parsed?.model).toBe('Gemini 4 Neon (XHigh)');
      expect(parsed?.messages).toEqual([
        { id: 'agy-step-10', role: 'user', text: 'First prompt' },
        { id: 'agy-step-11:thinking', role: 'assistant', text: '', thinking: 'Checking...' },
        { id: 'agy-step-11:text', role: 'assistant', text: 'Working on it.' },
        { id: 'agy-step-12', role: 'user', text: 'Continue' },
        { id: 'agy-error-13', role: 'system', text: 'Third-party quota reached.', error: true },
        { id: 'agy-step-14', role: 'user', text: 'Try again' },
        { id: 'agy-error-15', role: 'system', text: 'Still rate limited.', error: true },
      ]);

      const tailSlice = jsonl(
        { step_index: 12, type: 'USER_INPUT', content: 'Continue' },
        { step_index: 14, type: 'USER_INPUT', content: 'Try again' },
      );

      expect(antigravityAdapter.parse(tailSlice, 60).messages.map(({ id }) => id)).toEqual([
        'agy-step-12',
        'agy-step-14',
      ]);

      const cut = await antigravityAdapter.enrich?.(antigravityAdapter.parse(raw, 3), {
        sessionId: 'conv-1',
        env: { HOME: home },
        limit: 3,
      });

      expect(cut?.messages.map(({ id }) => id)).toEqual([
        'agy-error-13',
        'agy-step-14',
        'agy-error-15',
      ]);
      expect(cut?.hasEarlier).toBe(true);

      const olderSettings = await enrichedWithSettingsAt('2026-11-27T09:00:00Z');

      expect(olderSettings?.model).toBe('claude-opus-5-5-high');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('streams live DB errors and settings.json model changes without transcript.jsonl changing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-live-'));

    try {
      const agyDir = join(home, '.gemini', 'antigravity-cli');
      const convId = 'conv-live-1';
      const logsDir = join(agyDir, 'brain', convId, '.system_generated', 'logs');
      const convsDir = join(agyDir, 'conversations');

      await mkdir(logsDir, { recursive: true });
      await mkdir(convsDir, { recursive: true });

      const plannerTime = new Date(Date.now() - 60_000);

      await writeFile(
        join(logsDir, 'transcript.jsonl'),
        jsonl(
          { step_index: 1, type: 'USER_INPUT', cwd: '/work/visor', content: 'Run tests' },
          {
            step_index: 2,
            type: 'PLANNER_RESPONSE',
            created_at: plannerTime.toISOString(),
            model: 'claude-opus-5-5-high',
            content: 'Starting.',
          },
          { step_index: 3, type: 'USER_INPUT', content: 'Continue' },
        ),
      );

      const dbPath = join(convsDir, `${convId}.db`);
      const db = new Database(dbPath);

      db.run('PRAGMA journal_mode = WAL');
      db.run(
        'CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer NOT NULL DEFAULT 0, status integer NOT NULL DEFAULT 0, step_payload blob)',
      );

      const settingsPath = join(agyDir, 'settings.json');

      await writeFile(settingsPath, JSON.stringify({ model: 'Claude Opus 5.5 (High)' }));

      const oldSettingsTime = new Date(plannerTime.getTime() - 10_000);

      await utimes(settingsPath, oldSettingsTime, oldSettingsTime);

      const service = createTerminalChatService({
        env: { HOME: home },
        debounceMs: 20,
        pollMs: 50,
        models: {
          runAgyModels: async () =>
            'claude-opus-5-5-high  Claude Opus 5.5 (High)\ngemini-4-neon-xhigh   Gemini 4 Neon (XHigh)\n',
        },
      });

      const snapshots: TerminalChatSnapshot[] = [];

      const stop = service.followPane(
        {
          paneKey: 'rex:s:b',
          program: 'agy',
          cwd: '/work/visor',
          status: () => 'idle',
        },
        (snapshot) => snapshots.push(snapshot),
      );

      try {
        await eventually(() => snapshots.at(-1)?.model === 'claude-opus-5-5-high');

        // Antigravity writes a quota error directly into WAL without touching transcript.jsonl.
        db.run('INSERT INTO steps (idx, step_type, status, step_payload) VALUES (?, 17, 3, ?)', [
          4,
          errorStepPayload({ userMessage: 'Third-party quota reached.', errorId: 'quota-4' }),
        ]);

        await eventually(() =>
          Boolean(
            snapshots
              .at(-1)
              ?.messages.some(
                (msg) =>
                  msg.role === 'system' &&
                  msg.error === true &&
                  msg.text.includes('Third-party quota reached.'),
              ),
          ),
        );

        // `/model` writes the display label to settings.json without touching transcript.jsonl.
        await writeFile(settingsPath, JSON.stringify({ model: 'Gemini 4 Neon (XHigh)' }));

        await eventually(() => snapshots.at(-1)?.model === 'gemini-4-neon-xhigh');
        expect(
          snapshots.at(-1)?.availableModels?.filter((m) => m.label === 'Gemini 4 Neon (XHigh)'),
        ).toHaveLength(1);
      } finally {
        stop();
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('Antigravity subagents', () => {
  test("lists the conversations a session started as its subagents, from Antigravity's summaries", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-agents-'));

    try {
      const agyDir = join(home, '.gemini', 'antigravity-cli');

      const conversation = async (id: string, prompt: string) => {
        const logs = join(agyDir, 'brain', id, '.system_generated', 'logs');

        await mkdir(logs, { recursive: true });
        await writeFile(
          join(logs, 'transcript.jsonl'),
          jsonl({ type: 'USER_INPUT', content: prompt, cwd: '/work/visor' }),
        );
      };

      await conversation('main', 'Audit the auth changes');
      await conversation('child-research', 'Read the OIDC routes and list what they check');
      await conversation('child-self', 'Fix the failing test');

      const db = new Database(join(agyDir, 'conversation_summaries.db'));

      try {
        db.run(
          'CREATE TABLE conversation_summaries (conversation_id text, title text, workspace_uris text, status text, agent_name text, parent_conversation_id text, nesting_depth integer, killed numeric)',
        );

        const row = db.prepare(
          'INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        );

        const workspace = JSON.stringify(['file:///work/visor']);

        row.run('main', 'Auth audit', workspace, 'CASCADE_RUN_STATUS_RUNNING', 'self', '', 0, 0);
        row.run(
          'child-research',
          '',
          workspace,
          'CASCADE_RUN_STATUS_IDLE',
          'research',
          'main',
          1,
          0,
        );
        row.run('child-self', '', workspace, 'CASCADE_RUN_STATUS_BUSY', 'self', 'main', 1, 0);
      } finally {
        db.close();
      }

      const sessions = await antigravityAdapter.discover('/work/visor', { HOME: home });
      const main = sessions.find(({ id }) => id === 'main');
      const listing = main ? await antigravityAdapter.subagents?.(main, { HOME: home }) : undefined;

      expect(sessions.map(({ id }) => id)).toEqual(['main']);
      expect(
        listing?.agents
          .map(({ id, name, description, state }) => ({ id, name, description, state }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([
        {
          id: 'child-research',
          name: 'research',
          description: 'Read the OIDC routes and list what they check',
          state: 'done',
        },
        { id: 'child-self', name: 'self', description: 'Fix the failing test', state: 'running' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
