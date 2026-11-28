import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { codexAdapter, parseCodexConfigModel, parseCodexTranscript } from './codex';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parseCodexTranscript', () => {
  test('asks a pending request_user_input, which submits after its last question', () => {
    const raw = jsonl({
      type: 'response_item',
      payload: {
        type: 'function_call',
        call_id: 'call-ask',
        name: 'request_user_input',
        arguments: JSON.stringify({
          questions: [
            {
              id: 'scope',
              header: 'Scope',
              question: 'Which part first?',
              options: [{ label: 'Server', description: 'The API' }, { label: 'Web' }],
            },
          ],
        }),
      },
    });

    expect(parseCodexTranscript(raw, 60).question).toEqual({
      id: 'call-ask',
      submitMode: 'tui-menu',
      confirm: false,
      questions: [
        {
          header: 'Scope',
          question: 'Which part first?',
          options: [{ label: 'Server', description: 'The API' }, { label: 'Web' }],
        },
      ],
    });
  });

  test('parses response_item and event_msg entries, deduplicating mirrored messages', () => {
    const raw = jsonl(
      { type: 'session_meta', payload: { id: 'codex-1', cwd: '/work/visor', model: 'o3' } },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Check status' }],
        },
      },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Check status' } },
      {
        type: 'response_item',
        payload: {
          type: 'reasoning',
          summary: [{ type: 'summary_text', text: 'Running git status' }],
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'function_call',
          call_id: 'call-1',
          name: 'exec_command',
          arguments: '{"cmd":"git status"}',
        },
      },
      {
        type: 'response_item',
        payload: { type: 'function_call_output', call_id: 'call-1', output: 'clean tree' },
      },
      {
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          call_id: 'call-2',
          name: 'apply_patch',
          input: '*** Begin Patch',
        },
      },
      { type: 'event_msg', payload: { type: 'agent_message', message: 'Tree is clean.' } },
    );

    const parsed = parseCodexTranscript(raw, 60);

    expect(parsed.model).toBe('o3');
    expect(parsed.thinking).toBe('Running git status');
    expect(parsed.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(parsed.messages).toEqual([
      { id: 'codex-1', role: 'user', text: 'Check status' },
      { id: 'codex-3:thinking', role: 'assistant', text: '', thinking: 'Running git status' },
      {
        id: 'codex-4',
        role: 'tool',
        text: '',
        toolName: 'bash',
        toolCallId: 'call-1',
        toolPhase: 'call',
        toolArguments: '{"cmd":"git status","command":"git status"}',
      },
      {
        id: 'codex-5',
        role: 'tool',
        text: '[{"type":"text","text":"clean tree"}]',
        toolName: 'bash',
        toolCallId: 'call-1',
        toolPhase: 'result',
      },
      {
        id: 'codex-6',
        role: 'tool',
        text: '',
        toolName: 'edit',
        toolCallId: 'call-2',
        toolPhase: 'call',
        toolArguments: '*** Begin Patch',
      },
      { id: 'codex-7', role: 'assistant', text: 'Tree is clean.' },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'call-2', name: 'edit', arguments: '*** Begin Patch', output: '' },
    ]);
  });

  test('surfaces error, stream_error, turn_aborted, warning, and model_reroute events', () => {
    const raw = jsonl(
      {
        type: 'session_meta',
        timestamp: '2026-11-27T10:00:00Z',
        payload: { id: 'codex-err', cwd: '/work/visor', model: 'gpt-5.3-codex' },
      },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Run migration' } },
      { type: 'event_msg', payload: { type: 'agent_reasoning', text: 'Inspecting DB' } },
      {
        type: 'event_msg',
        payload: {
          type: 'stream_error',
          message: 'Rate limit exceeded.',
          additional_details: 'Retry after 30s',
        },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'error',
          message: 'Rate limit exceeded.',
          additional_details: 'Retry after 30s',
        },
      },
      {
        type: 'event_msg',
        timestamp: '2026-11-27T10:00:15Z',
        payload: { type: 'model_reroute', from_model: 'gpt-5.3-codex', to_model: 'gpt-5.4' },
      },
      { type: 'event_msg', payload: { type: 'warning', message: 'Approaching usage cap.' } },
      { type: 'event_msg', payload: { type: 'turn_aborted', reason: 'interrupted' } },
      { type: 'event_msg', payload: { type: 'turn_aborted', reason: 'context_window_exceeded' } },
    );

    const parsed = parseCodexTranscript(raw, 60);

    expect(parsed.model).toBe('gpt-5.4');
    expect(parsed.thinking).toBeUndefined();
    expect(parsed.messages).toEqual([
      { id: 'codex-1', role: 'user', text: 'Run migration' },
      {
        id: 'codex-3',
        role: 'system',
        text: 'Rate limit exceeded.\nRetry after 30s',
        error: true,
      },
      { id: 'codex-6', role: 'system', text: 'Approaching usage cap.' },
      { id: 'codex-7', role: 'system', text: 'Turn interrupted.' },
      {
        id: 'codex-8',
        role: 'system',
        text: 'Turn aborted (context_window_exceeded).',
        error: true,
      },
    ]);
  });

  test('reads top-level model from Codex config.toml and enriches waiting or newer sessions', async () => {
    expect(
      parseCodexConfigModel(
        ['# Default model', 'model = "gpt-5.4"', '[profiles.fast]', 'model = "o4-mini"'].join('\n'),
      ),
    ).toBe('gpt-5.4');

    expect(parseCodexConfigModel('[profiles.fast]\nmodel = "o4-mini"\n')).toBeUndefined();

    const home = await mkdtemp(join(tmpdir(), 'visor-codex-cfg-'));

    try {
      const cfgPath = join(home, '.codex', 'config.toml');

      await mkdir(join(home, '.codex'), { recursive: true });
      await writeFile(cfgPath, 'model = "gpt-5.4"\n');

      const newer = new Date('2026-11-27T10:05:00Z');

      await utimes(cfgPath, newer, newer);

      const base = parseCodexTranscript(
        jsonl({
          type: 'turn_context',
          timestamp: '2026-11-27T10:00:00Z',
          payload: { model: 'gpt-5.3-codex' },
        }),
        60,
      );

      const enriched = await codexAdapter.enrich?.(base, {
        sessionId: 'cx-1',
        raw: '',
        home,
        limit: 60,
      });

      expect(enriched?.model).toBe('gpt-5.4');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('reads the effort each turn ran at, or else the one config.toml sets', async () => {
    const turn = parseCodexTranscript(
      jsonl({
        type: 'turn_context',
        timestamp: '2026-11-27T10:00:00Z',
        payload: { model: 'gpt-5.4', effort: 'high' },
      }),
      60,
    );

    expect(turn.thinkingLevel).toBe('high');

    const home = await mkdtemp(join(tmpdir(), 'visor-codex-effort-'));

    try {
      await mkdir(join(home, '.codex'), { recursive: true });
      await writeFile(
        join(home, '.codex', 'config.toml'),
        [
          'model_reasoning_effort = "medium"',
          '[profiles.fast]',
          'model_reasoning_effort = "low"',
        ].join('\n'),
      );

      const context = { sessionId: 'cx-1', raw: '', home, limit: 60 };

      expect(
        (await codexAdapter.enrich?.({ messages: [], tools: [], hasEarlier: false }, context))
          ?.thinkingLevel,
      ).toBe('medium');
      expect((await codexAdapter.enrich?.(turn, context))?.thinkingLevel).toBe('high');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('codexAdapter.discover', () => {
  test('walks dated rollout files and matches session_meta cwd', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-codex-'));

    try {
      const dayDir = join(home, '.codex', 'sessions', '2026', '11', '26');

      await mkdir(dayDir, { recursive: true });
      await writeFile(
        join(dayDir, 'rollout-2026-11-26-a.jsonl'),
        jsonl(
          { type: 'session_meta', payload: { id: 'cx-match', cwd: '/work/visor' } },
          { type: 'event_msg', payload: { type: 'user_message', message: 'Build wave 1' } },
        ),
      );
      await writeFile(
        join(dayDir, 'rollout-2026-11-26-b.jsonl'),
        jsonl({ type: 'session_meta', payload: { id: 'cx-other', cwd: '/work/other' } }),
      );

      const found = await codexAdapter.discover('/work/visor', home);

      expect(found.map((c) => c.id)).toEqual(['cx-match']);
      expect(found[0]?.title).toBe('Build wave 1');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

test('keeps one thinking message for a reasoning item Codex also streams part by part', () => {
  const raw = jsonl(
    { type: 'event_msg', payload: { type: 'agent_reasoning', text: 'Read the config' } },
    { type: 'event_msg', payload: { type: 'agent_reasoning', text: 'Then run the tests' } },
    {
      type: 'response_item',
      payload: {
        type: 'reasoning',
        summary: [
          { type: 'summary_text', text: 'Read the config' },
          { type: 'summary_text', text: 'Then run the tests' },
        ],
      },
    },
  );

  expect(parseCodexTranscript(raw, 60).messages.map((message) => message.thinking)).toEqual([
    'Read the config\nThen run the tests',
  ]);
});
