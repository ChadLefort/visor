import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { antigravityAdapter, parseAntigravityTranscript } from './antigravity';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parseAntigravityTranscript', () => {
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
          { id: 'ag-2', name: 'mcp__visor__todo_list', args: {} },
        ],
      },
      { type: 'TOOL_RESULT', tool_call_id: 'ag-1', output: 'package.json' },
    );

    const parsed = parseAntigravityTranscript(raw, 60);

    expect(parsed.model).toBe('gemini-2.5-pro');
    expect(parsed.thinking).toBe('Searching workspace for config');
    expect(parsed.messages).toEqual([
      { id: 'agy-0', role: 'user', text: 'Find the config file' },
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
        toolName: 'mcp__visor__todo_list',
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
      { id: 'ag-2', name: 'mcp__visor__todo_list', arguments: '{}', output: '' },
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
        input_tokens: 12000,
        cache_read_tokens: 188000,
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

    const parsed = parseAntigravityTranscript(raw, 60);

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

    const parsed = parseAntigravityTranscript(raw, 60);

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

      const matched = await antigravityAdapter.discover('/work/visor', home);

      expect(matched.map((c) => c.id)).toEqual(['conv-a']);

      const fallback = await antigravityAdapter.discover('/work/unseen', home);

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

      const found = await antigravityAdapter.discover('/work/visor', home);

      expect(found.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd }))).toEqual([
        { id: 'main-conv', title: 'Clean Summary Title', cwd: '/work/visor' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
