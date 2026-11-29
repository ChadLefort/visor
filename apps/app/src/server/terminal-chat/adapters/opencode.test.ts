import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TerminalChatSnapshot } from '@visor/shared/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createSessionMatcher } from '../match';
import { createTerminalChatService } from '../service';
import { opencodeAdapter, parseOpenCodeModelState } from './opencode';

const createOpenCodeDb = async (home: string) => {
  const dir = join(home, '.local', 'share', 'opencode');

  await mkdir(dir, { recursive: true });

  const dbPath = join(dir, 'opencode.db');
  const db = new Database(dbPath);

  db.run('PRAGMA journal_mode = WAL');
  db.run(`CREATE TABLE session (
    id text PRIMARY KEY,
    parent_id text,
    directory text NOT NULL,
    title text,
    time_created integer NOT NULL,
    time_updated integer NOT NULL,
    time_archived integer
  )`);
  db.run(`CREATE TABLE message (
    id text PRIMARY KEY,
    session_id text NOT NULL,
    time_created integer NOT NULL,
    data text NOT NULL
  )`);
  db.run(`CREATE TABLE part (
    id text PRIMARY KEY,
    message_id text NOT NULL,
    session_id text NOT NULL,
    time_created integer NOT NULL,
    data text NOT NULL
  )`);

  return { db, dbPath };
};

describe('opencodeAdapter', () => {
  test('discovers top-level unarchived sessions matching cwd and parses messages, tools, thinking, and errors', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-'));

    try {
      const { db } = await createOpenCodeDb(home);

      try {
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ['ses_main', null, '/work/visor', 'Fix chat errors', 1000, 5000, null],
        );
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ['ses_child', 'ses_main', '/work/visor', 'Subagent task', 1100, 6000, null],
        );
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ['ses_archived', null, '/work/visor', 'Archived', 1200, 7000, 7000],
        );
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ['ses_other', null, '/work/other', 'Other repo', 1300, 8000, null],
        );

        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'msg_1',
          'ses_main',
          2000,
          JSON.stringify({
            role: 'user',
            model: { providerID: 'openai', modelID: 'gpt-5.4' },
          }),
        ]);
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_1',
            'msg_1',
            'ses_main',
            2001,
            JSON.stringify({ type: 'text', text: 'Inspect package.json' }),
          ],
        );

        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'msg_2',
          'ses_main',
          3000,
          JSON.stringify({
            role: 'assistant',
            providerID: 'openai',
            modelID: 'gpt-5.4',
            tokens: { input: 1200, cache: { read: 800, write: 0 } },
          }),
        ]);
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_2',
            'msg_2',
            'ses_main',
            3001,
            JSON.stringify({ type: 'reasoning', text: 'Checking package.json' }),
          ],
        );
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_3',
            'msg_2',
            'ses_main',
            3002,
            JSON.stringify({
              type: 'tool',
              callID: 'call_1',
              tool: 'read',
              state: {
                status: 'completed',
                input: { filePath: 'package.json' },
                output: '{"name":"visor"}',
              },
            }),
          ],
        );
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_4',
            'msg_2',
            'ses_main',
            3003,
            JSON.stringify({
              type: 'tool',
              callID: 'call_2',
              tool: 'glob',
              state: { status: 'running', input: { pattern: '*.ts' } },
            }),
          ],
        );
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_5',
            'msg_2',
            'ses_main',
            3004,
            JSON.stringify({ type: 'text', text: 'Checked it.' }),
          ],
        );

        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'msg_3',
          'ses_main',
          4000,
          JSON.stringify({
            role: 'assistant',
            providerID: 'openai',
            modelID: 'gpt-5.4',
            error: {
              name: 'APIError',
              data: { message: 'Quota exceeded for this model.' },
            },
          }),
        ]);
        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'msg_4',
          'ses_main',
          4500,
          JSON.stringify({
            role: 'assistant',
            providerID: 'openai',
            modelID: 'gpt-5.4',
            error: { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } },
          }),
        ]);

        const discovered = await opencodeAdapter.discover('/work/visor', home);

        expect(discovered.map((c) => c.id)).toEqual(['ses_main']);
        expect(discovered[0]?.title).toBe('Fix chat errors');

        const parsed = await opencodeAdapter.readSession('ses_main', home, 60);

        expect(parsed.model).toBe('openai/gpt-5.4');
        expect(parsed.contextTokens).toBe(2000);
        expect(parsed.thinking).toBeUndefined();
        expect(parsed.tools).toEqual([
          {
            id: 'call_2',
            name: 'find_files',
            arguments: '{"pattern":"*.ts","query":"*.ts"}',
            output: '',
          },
        ]);
        expect(parsed.messages).toEqual([
          { id: 'msg_1', role: 'user', text: 'Inspect package.json' },
          { id: 'prt_2', role: 'assistant', text: '', thinking: 'Checking package.json' },
          {
            id: 'prt_3:call',
            role: 'tool',
            text: '',
            toolName: 'read',
            toolCallId: 'call_1',
            toolPhase: 'call',
            toolArguments: '{"filePath":"package.json","path":"package.json"}',
          },
          {
            id: 'prt_3:res',
            role: 'tool',
            text: '[{"type":"text","text":"{\\"name\\":\\"visor\\"}"}]',
            toolName: 'read',
            toolCallId: 'call_1',
            toolPhase: 'result',
          },
          {
            id: 'prt_4:call',
            role: 'tool',
            text: '',
            toolName: 'find_files',
            toolCallId: 'call_2',
            toolPhase: 'call',
            toolArguments: '{"pattern":"*.ts","query":"*.ts"}',
          },
          { id: 'prt_5', role: 'assistant', text: 'Checked it.' },
          {
            id: 'msg_3:error',
            role: 'system',
            text: 'Quota exceeded for this model.',
            error: true,
          },
          { id: 'msg_4:aborted', role: 'system', text: 'The operation was aborted.' },
        ]);
      } finally {
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("asks a pending question tool in OpenCode's form, multi-select from its multiple flag", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-ask-'));

    try {
      const { db } = await createOpenCodeDb(home);

      try {
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ['ses_ask', null, '/work/visor', 'Pick agents', 1000, 2000, null],
        );
        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'msg_ask',
          'ses_ask',
          2000,
          JSON.stringify({ role: 'assistant', providerID: 'openai', modelID: 'gpt-5.4' }),
        ]);
        db.run(
          'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
          [
            'prt_ask',
            'msg_ask',
            'ses_ask',
            2001,
            JSON.stringify({
              type: 'tool',
              callID: 'call_ask',
              tool: 'question',
              state: {
                status: 'running',
                input: {
                  questions: [
                    {
                      header: 'Agents',
                      question: 'Which agents should run?',
                      multiple: true,
                      options: [{ label: 'Build' }, { label: 'Plan' }],
                    },
                  ],
                },
              },
            }),
          ],
        );

        const parsed = await opencodeAdapter.readSession('ses_ask', home, 60);

        expect(parsed.question).toEqual({
          id: 'call_ask',
          submitMode: 'tui-form',
          questions: [
            {
              header: 'Agents',
              question: 'Which agents should run?',
              multiSelect: true,
              options: [{ label: 'Build' }, { label: 'Plan' }],
            },
          ],
        });
      } finally {
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('streams live WAL errors and model.json changes and matches sessions without open-file hijacking', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-live-'));

    try {
      const { db, dbPath } = await createOpenCodeDb(home);
      const stateDir = join(home, '.local', 'state', 'opencode');
      const modelStatePath = join(stateDir, 'model.json');

      await mkdir(stateDir, { recursive: true });

      const messageTime = Date.now() - 60_000;

      await writeFile(
        modelStatePath,
        JSON.stringify({
          recent: [{ providerID: 'openai', modelID: 'gpt-5.4' }],
          favorite: [{ providerID: 'github-copilot', modelID: 'claude-opus-5.5' }],
        }),
      );

      const oldTime = new Date(messageTime - 10_000);

      await utimes(modelStatePath, oldTime, oldTime);

      expect(
        parseOpenCodeModelState(
          JSON.stringify({
            recent: [{ providerID: 'openai', modelID: 'gpt-5.4' }],
            favorite: [
              { providerID: 'openai', modelID: 'gpt-5.4' },
              { providerID: 'github-copilot', modelID: 'claude-opus-5.5' },
            ],
          }),
        ),
      ).toEqual([
        { id: 'openai/gpt-5.4', label: 'gpt-5.4' },
        { id: 'github-copilot/claude-opus-5.5', label: 'claude-opus-5.5' },
      ]);

      db.run(
        'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['ses_old', null, '/work/visor', 'Old session', messageTime - 20_000, messageTime, null],
      );
      db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
        'm1',
        'ses_old',
        messageTime,
        JSON.stringify({ role: 'assistant', providerID: 'openai', modelID: 'gpt-5.4' }),
      ]);
      db.run(
        'INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)',
        [
          'p1',
          'm1',
          'ses_old',
          messageTime,
          JSON.stringify({
            type: 'text',
            text: 'Completed OpenCode migration across every terminal adapter cleanly.',
          }),
        ],
      );

      // Even when lsof sees opencode.db open, a freshly started pane waits instead of hijacking ses_old,
      // and can still attach via screen content when interactively resumed.
      const matcher = createSessionMatcher({
        openFiles: async () => [dbPath],
        processLaunch: async () => ({ startedAtMs: Date.now(), resumed: false }),
      });

      const waiting = await matcher.resolve({
        paneKey: 'pane-oc-fresh',
        adapter: opencodeAdapter,
        cwd: '/work/visor',
        home,
        pid: 700,
        readScreen: () => 'Welcome to OpenCode',
      });

      expect(waiting.state).toBe('waiting');

      const matched = await matcher.resolve({
        paneKey: 'pane-oc-resumed',
        adapter: opencodeAdapter,
        cwd: '/work/visor',
        home,
        pid: 701,
        readScreen: () => 'Completed OpenCode migration across every terminal adapter cleanly.',
      });

      expect(matched.state).toBe('ready');
      expect(matched.selected?.id).toBe('ses_old');

      const service = createTerminalChatService({
        home: () => home,
        debounceMs: 20,
        pollMs: 50,
        models: {
          runOpenCodeModels: async () => 'openai/gpt-5.4\ngithub-copilot/claude-opus-5.5\n',
        },
      });

      const snapshots: TerminalChatSnapshot[] = [];

      const stop = service.followPane(
        {
          paneKey: 'rex:s:oc',
          program: 'opencode',
          cwd: '/work/visor',
          status: () => 'idle',
        },
        (snapshot) => snapshots.push(snapshot),
      );

      try {
        await eventually(() => snapshots.at(-1)?.model === 'openai/gpt-5.4');

        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          'm2',
          'ses_old',
          messageTime + 1000,
          JSON.stringify({
            role: 'assistant',
            providerID: 'openai',
            modelID: 'gpt-5.4',
            error: {
              name: 'ContextOverflowError',
              data: { message: 'Input exceeds context window' },
            },
          }),
        ]);

        await eventually(() =>
          Boolean(
            snapshots
              .at(-1)
              ?.messages.some(
                (msg) =>
                  msg.role === 'system' &&
                  msg.error === true &&
                  msg.text.includes('Input exceeds context window'),
              ),
          ),
        );

        // `/models` updates ~/.local/state/opencode/model.json immediately.
        await writeFile(
          modelStatePath,
          JSON.stringify({
            recent: [{ providerID: 'github-copilot', modelID: 'claude-opus-5.5' }],
          }),
        );

        await eventually(() => snapshots.at(-1)?.model === 'github-copilot/claude-opus-5.5');
      } finally {
        stop();
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('OpenCode subagents', () => {
  test("lists a session's child sessions as its subagents, working until a reply ends the turn", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-agents-'));

    try {
      const { db } = await createOpenCodeDb(home);

      const session = (id: string, parent: string | null, title: string, created: number) =>
        db.run(
          'INSERT INTO session (id, parent_id, directory, title, time_created, time_updated, time_archived) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, parent, '/work/visor', title, created, created + 100, null],
        );

      const message = (id: string, sessionId: string, created: number, data: object) =>
        db.run('INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)', [
          id,
          sessionId,
          created,
          JSON.stringify(data),
        ]);

      try {
        session('ses_main', null, 'Fix the build', 1000);
        session('ses_explore', 'ses_main', 'Find the failing test (@explore subagent)', 1100);
        session('ses_review', 'ses_main', 'Review the fix (@reviewer subagent)', 1200);
        session('ses_other', 'ses_elsewhere', 'Not this one (@explore subagent)', 1300);
        message('m1', 'ses_explore', 1110, { role: 'user', agent: 'explore' });
        message('m2', 'ses_explore', 1120, {
          role: 'assistant',
          agent: 'explore',
          finish: 'stop',
          time: { created: 1120, completed: 1150 },
        });
        message('m3', 'ses_review', 1210, { role: 'user', agent: 'reviewer' });
        message('m4', 'ses_review', 1220, {
          role: 'assistant',
          agent: 'reviewer',
          finish: 'tool-calls',
          time: { created: 1220, completed: 1230 },
        });
      } finally {
        db.close();
      }

      const [main] = await opencodeAdapter.discover('/work/visor', home);
      const listing = main ? await opencodeAdapter.subagents?.(main, home) : undefined;

      expect(main?.id).toBe('ses_main');
      expect(
        listing?.agents
          .map(({ id, name, description, state }) => ({ id, name, description, state }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([
        { id: 'ses_explore', name: 'explore', description: 'Find the failing test', state: 'done' },
        { id: 'ses_review', name: 'reviewer', description: 'Review the fix', state: 'running' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
