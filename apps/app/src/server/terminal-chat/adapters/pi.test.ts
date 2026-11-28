import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parsePiTranscript, piAdapter } from './pi';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parsePiTranscript', () => {
  test('follows active parentId leaf branch, skips dead branches, and parses model_change and tools', () => {
    const raw = jsonl(
      { type: 'session', id: 'pi-sess-1', cwd: '/work/visor' },
      {
        type: 'model_change',
        id: 'e1',
        parentId: null,
        provider: 'anthropic',
        modelId: 'claude-sonnet-4-5',
      },
      {
        type: 'message',
        id: 'e2',
        parentId: 'e1',
        message: { role: 'user', content: [{ type: 'text', text: 'Run checks' }] },
      },
      {
        type: 'message',
        id: 'dead-1',
        parentId: 'e2',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Abandoned branch' }] },
      },
      {
        type: 'message',
        id: 'e3',
        parentId: 'e2',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'Executing tests' },
            { type: 'toolCall', id: 'tc-1', name: 'bash', arguments: { command: 'bun test' } },
          ],
        },
      },
      {
        type: 'message',
        id: 'e4',
        parentId: 'e3',
        message: {
          role: 'toolResult',
          toolCallId: 'tc-1',
          toolName: 'bash',
          content: [{ type: 'text', text: 'All tests passed' }],
          isError: false,
        },
      },
      {
        type: 'message',
        id: 'e5',
        parentId: 'e4',
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Everything is green.' },
            { type: 'toolCall', id: 'tc-2', name: 'Edit', arguments: { path: 'a.ts' } },
          ],
        },
      },
    );

    const parsed = parsePiTranscript(raw, 60);

    expect(parsed.model).toBe('anthropic/claude-sonnet-4-5');
    expect(parsed.thinking).toBe('Executing tests');
    expect(parsed.messages.map((m) => m.text)).not.toContain('Abandoned branch');
    expect(parsed.messages).toEqual([
      { id: 'e2', role: 'user', text: 'Run checks' },
      { id: 'e3:thinking:0', role: 'assistant', text: '', thinking: 'Executing tests' },
      {
        id: 'e3:call:1',
        role: 'tool',
        text: '',
        toolName: 'bash',
        toolCallId: 'tc-1',
        toolPhase: 'call',
        toolArguments: '{"command":"bun test"}',
      },
      {
        id: 'e4',
        role: 'tool',
        text: '[{"type":"text","text":"All tests passed"}]',
        toolName: 'bash',
        toolCallId: 'tc-1',
        toolPhase: 'result',
      },
      { id: 'e5:text:0', role: 'assistant', text: 'Everything is green.' },
      {
        id: 'e5:call:1',
        role: 'tool',
        text: '',
        toolName: 'edit',
        toolCallId: 'tc-2',
        toolPhase: 'call',
        toolArguments: '{"path":"a.ts"}',
      },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'tc-2', name: 'edit', arguments: '{"path":"a.ts"}', output: '' },
    ]);
  });

  test('exposes open Pi ask_user_question extension calls as tui-menu questions', () => {
    const raw = jsonl(
      { type: 'session', id: 'pi-ask', cwd: '/work/visor' },
      {
        type: 'message',
        id: 'm1',
        parentId: null,
        message: { role: 'user', content: 'Help me pick a testing approach' },
      },
      {
        type: 'message',
        id: 'm2',
        parentId: 'm1',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'auq-1',
              name: 'ask_user_question',
              arguments: {
                questions: [
                  {
                    header: 'Tests',
                    question: 'Which checks should run?',
                    multiSelect: true,
                    options: [
                      { label: 'Unit', description: 'Fast bun tests' },
                      { label: 'E2E', description: 'Playwright browser suite' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    );

    const parsed = parsePiTranscript(raw, 60);

    expect(parsed.tools).toEqual([]);
    expect(parsed.question).toEqual({
      id: 'auq-1',
      submitMode: 'tui-menu',
      questions: [
        {
          header: 'Tests',
          question: 'Which checks should run?',
          multiSelect: true,
          options: [
            { label: 'Unit', description: 'Fast bun tests' },
            { label: 'E2E', description: 'Playwright browser suite' },
          ],
        },
      ],
    });
  });

  test('lets go of an ask_user_question once its result carries the answer', () => {
    const raw = jsonl(
      { type: 'session', id: 'pi-answered', cwd: '/work/visor' },
      {
        type: 'message',
        id: 'm1',
        parentId: null,
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'call_1|fc_1',
              name: 'ask_user_question',
              arguments: {
                questions: [
                  {
                    header: 'Publication',
                    question: 'How should we provide the credential?',
                    options: [{ label: "I'll configure it" }, { label: 'Validate first' }],
                  },
                ],
              },
            },
          ],
        },
      },
      {
        type: 'message',
        id: 'm2',
        parentId: 'm1',
        message: {
          role: 'toolResult',
          toolCallId: 'call_1|fc_1',
          toolName: 'ask_user_question',
          content: [
            {
              type: 'text',
              text: 'User has answered your questions: "How should we provide the credential?"="Validate first"',
            },
          ],
          isError: false,
        },
      },
    );

    expect(parsePiTranscript(raw, 60).question).toBeUndefined();
  });

  test('preserves provider/model across assistant turns and surfaces error and aborted stopReasons', () => {
    const raw = jsonl(
      { type: 'session', id: 'pi-err', cwd: '/work/visor' },
      {
        type: 'model_change',
        id: 'e1',
        parentId: null,
        provider: 'openai',
        modelId: 'gpt-6-astra',
      },
      {
        type: 'message',
        id: 'e2',
        parentId: 'e1',
        message: { role: 'user', content: [{ type: 'text', text: 'Run build' }] },
      },
      {
        type: 'message',
        id: 'e3',
        parentId: 'e2',
        message: {
          role: 'assistant',
          provider: 'openai',
          model: 'gpt-6-astra',
          content: [{ type: 'thinking', thinking: 'Checking...' }],
          stopReason: 'error',
          errorMessage: 'Rate limit reached. Try again later.',
        },
      },
      {
        type: 'message',
        id: 'e4',
        parentId: 'e3',
        message: { role: 'user', content: [{ type: 'text', text: 'Retry' }] },
      },
      {
        type: 'message',
        id: 'e5',
        parentId: 'e4',
        message: {
          role: 'assistant',
          provider: 'openai',
          model: 'gpt-6-astra',
          content: [],
          stopReason: 'aborted',
          errorMessage: 'Operation aborted',
        },
      },
    );

    const parsed = parsePiTranscript(raw, 60);

    expect(parsed.model).toBe('openai/gpt-6-astra');
    expect(parsed.thinking).toBeUndefined();
    expect(parsed.messages).toEqual([
      { id: 'e2', role: 'user', text: 'Run build' },
      { id: 'e3:thinking:0', role: 'assistant', text: '', thinking: 'Checking...' },
      {
        id: 'e3:error',
        role: 'system',
        text: 'Rate limit reached. Try again later.',
        error: true,
      },
      { id: 'e4', role: 'user', text: 'Retry' },
      { id: 'e5:aborted', role: 'system', text: 'Operation aborted' },
    ]);
  });

  test('seeds waiting sessions from Pi settings.json defaultProvider and defaultModel', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-pi-settings-'));

    try {
      await mkdir(join(home, '.pi', 'agent'), { recursive: true });
      await writeFile(
        join(home, '.pi', 'agent', 'settings.json'),
        JSON.stringify({ defaultProvider: 'anthropic', defaultModel: 'claude-opus-5-5' }),
      );

      const enriched = await piAdapter.enrich?.(
        { messages: [], tools: [], hasEarlier: false },
        { sessionId: null, raw: '', home, limit: 60 },
      );

      expect(enriched?.model).toBe('anthropic/claude-opus-5-5');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('starts at Pi settings.json defaultThinkingLevel until the session changes it', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-pi-thinking-'));

    try {
      await mkdir(join(home, '.pi', 'agent'), { recursive: true });
      await writeFile(
        join(home, '.pi', 'agent', 'settings.json'),
        JSON.stringify({ defaultThinkingLevel: 'low' }),
      );

      const context = { sessionId: null, raw: '', home, limit: 60 };
      const empty = { messages: [], tools: [], hasEarlier: false };

      expect((await piAdapter.enrich?.(empty, context))?.thinkingLevel).toBe('low');
      expect(
        (await piAdapter.enrich?.({ ...empty, thinkingLevel: 'high' }, context))?.thinkingLevel,
      ).toBe('high');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('piAdapter.discover', () => {
  test('finds sessions by encoded folder and header cwd', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-pi-'));

    try {
      const folder = join(home, '.pi', 'agent', 'sessions', '--work-visor--');

      await mkdir(folder, { recursive: true });
      await writeFile(
        join(folder, '2026-11-26_abc.jsonl'),
        jsonl(
          { type: 'session', id: 'pi-session-123', cwd: '/work/visor' },
          { type: 'message', id: 'm1', message: { role: 'user', content: 'Refactor router' } },
        ),
      );

      const found = await piAdapter.discover('/work/visor', home);

      expect(found).toHaveLength(1);
      expect(found[0]?.id).toBe('pi-session-123');
      expect(found[0]?.title).toBe('Refactor router');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('reads session_info titles past large Pi system prompts (>16 KB)', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-pi-big-'));

    try {
      const folder = join(home, '.pi', 'agent', 'sessions', '--work-project--');

      await mkdir(folder, { recursive: true });
      await writeFile(
        join(folder, '2026-11-10_named.jsonl'),
        jsonl(
          { type: 'session', id: 'pi-named-1', cwd: '/work/project' },
          {
            type: 'message',
            id: 'sys',
            message: { role: 'system', content: 'x'.repeat(60_000) },
          },
          {
            type: 'message',
            id: 'u1',
            message: { role: 'user', content: 'Sync my Claude dotfiles across hosts' },
          },
          {
            type: 'session_info',
            id: 'info',
            name: '[Main] Make Claude dotfiles portable',
          },
        ),
      );

      const found = await piAdapter.discover('/work/project', home);

      expect(found).toHaveLength(1);
      expect(found[0]?.id).toBe('pi-named-1');
      expect(found[0]?.title).toBe('[Main] Make Claude dotfiles portable');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

test('reads the thinking level Pi last set, from its changes and its replies', () => {
  const raw = jsonl(
    { type: 'thinking_level_change', id: 't1', parentId: null, thinkingLevel: 'high' },
    {
      type: 'message',
      id: 't2',
      parentId: 't1',
      message: { role: 'assistant', thinkingLevel: 'low', content: [{ type: 'text', text: 'Hi' }] },
    },
    { type: 'thinking_level_change', id: 't3', parentId: 't2', thinkingLevel: 'galaxy-brain' },
  );

  // A level Visor doesn't know reads as unknown rather than the one before it.
  expect(parsePiTranscript(raw, 60).thinkingLevel).toBeUndefined();
  expect(parsePiTranscript(raw.split('\n').slice(0, 2).join('\n'), 60).thinkingLevel).toBe('low');
  expect(parsePiTranscript(jsonl({ type: 'session', id: 's' }), 60).thinkingLevel).toBeUndefined();
});
