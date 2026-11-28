import { expect, it } from 'bun:test';

import { toolKind } from '@visor/shared/tool-catalog';
import type { Message } from '@visor/shared/types';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';

import { kickoffPrompt, stageInstructions, workflowContext } from '@/server/workflow/transitions';

import {
  conversationMessages,
  openQuestion,
  stageContext,
  suggestedReplies,
  toolPresentation,
  withEmptyTurnNotice,
  withLiveShells,
} from './presentation';
import fixtures from './presentation.fixtures.json';
import { batchSummary } from './tools/tool-batches';
import { readableOutput } from './tools/tool-output';

const DEFAULT_STAGES = DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name }));

it('shows a running shell command with the output streamed beside it', () => {
  const started = {
    command: 'make',
    shared: false,
    requestId: 'r',
    output: '',
    truncated: false,
    status: 'running' as const,
    exitCode: null,
    startedAt: 0,
    durationMs: 0,
  };

  const live = { ...started, output: 'building', durationMs: 40 };
  const messages: Message[] = [{ id: 's', role: 'user', text: 'make', shell: started }];

  expect(withLiveShells(messages, { s: live })[0]?.shell).toEqual(live);
  expect(withLiveShells(messages)).toEqual(messages);
});

it("carries an edit result's patch onto its call", () => {
  const toolEdit = { patch: '--- a\n+++ a\n', line: 2 };

  const output = conversationMessages([
    { id: 'c', role: 'tool', text: '', toolCallId: 'x', toolName: 'edit', toolPhase: 'call' },
    {
      id: 'r',
      role: 'tool',
      text: 'Ok.',
      toolCallId: 'x',
      toolName: 'edit',
      toolPhase: 'result',
      toolEdit,
    },
  ]);

  expect(output).toHaveLength(1);
  expect(output[0]?.toolEdit).toEqual(toolEdit);
});

it('keeps mixed prose and actual tool call identity in order without duplicate results', () => {
  const messages: Message[] = [
    { id: 'before', role: 'assistant', text: 'Before' },
    {
      id: 'call',
      role: 'tool',
      text: '',
      toolCallId: 'sdk-id',
      toolName: 'read',
      toolPhase: 'call',
      toolArguments: '{"path":"a.ts"}',
    },
    { id: 'after', role: 'assistant', text: 'After' },
    {
      id: 'result',
      role: 'tool',
      text: 'file output',
      toolCallId: 'sdk-id',
      toolName: 'read',
      toolPhase: 'result',
    },
    {
      id: 'unmatched',
      role: 'tool',
      text: 'Earlier call outside history window',
      toolCallId: 'other',
      toolPhase: 'result',
    },
    { id: 'pending', role: 'tool', text: '', toolCallId: 'pending', toolPhase: 'call' },
  ];

  const output = conversationMessages(messages);

  expect(output.map((message) => message.id)).toEqual([
    'before',
    'call',
    'after',
    'unmatched',
    'pending',
  ]);
  expect(output[1]).toMatchObject({
    text: 'file output',
    toolArguments: '{"path":"a.ts"}',
    toolPhase: 'result',
  });
  expect(messages[1]?.text).toBe('');
});

it('formats SDK arrays, nested outcomes, ticket ADF, errors and malformed live output without losing data', () => {
  expect(readableOutput(JSON.stringify([{ type: 'text', text: '# Skill\n\nInstructions' }]))).toBe(
    '# Skill\n\nInstructions',
  );
  expect(
    readableOutput(
      JSON.stringify({
        status: 'failed',
        error: { message: 'Could not run' },
        result: { content: [{ type: 'text', text: 'Details' }] },
      }),
    ),
  ).toBe('Status: failed\n\nCould not run\n\nDetails');
  expect(
    readableOutput(
      JSON.stringify({
        status: 'uncertain',
        output: [{ type: 'text', text: 'Effect not reconciled' }],
      }),
    ),
  ).toContain('Status: uncertain');
  expect(
    readableOutput(
      JSON.stringify({
        key: 'PROJ-1',
        summary: 'Ticket',
        description: {
          type: 'doc',
          version: 1,
          content: [{ type: 'text', text: 'Readable description' }],
        },
      }),
    ),
  ).toBe('PROJ-1: Ticket\n\nReadable description');
  expect(readableOutput('{"content":[{"type":"text","text":"partial')).toContain(
    'Structured output is incomplete or could not be decoded.',
  );
  expect(readableOutput(JSON.stringify([{ type: 'image', data: 'secret-bytes' }]))).toContain(
    'content not previewed',
  );

  const report = toolPresentation(
    'stage_report',
    '{"outcome":"blocked","summary":"Tests failed","stage":"validate"}',
    '',
  );

  expect(report.note).toBe('Reported outcome: blocked · Tests failed');
  expect(report.label).toBe('Stage report');
  // A stage tool names the ticket's stage as the ticket does, else as its id reads.
  expect(report.subject).toBe('Validate');

  const stages = [{ id: 'stage-k3x9', name: 'Look around' }];

  const named = (args: object) =>
    toolPresentation(
      'return_to_stage',
      JSON.stringify(args),
      '',
      false,
      undefined,
      undefined,
      true,
      stages,
    ).subject;

  expect(named({ stage: 'stage-k3x9' })).toBe('Look around');
  expect(named({ stage: 'implement' })).toBe('Implement');
  expect(toolPresentation('read_skill', '{"path":"bookshop-api/SKILL.md"}', '').subject).toBe(
    'bookshop-api/SKILL.md',
  );
  expect(toolPresentation('read', '', 'File missing', true).note).toBe('File missing');
});

it('stays quiet about a successful call and names the error at the end of a failed one', () => {
  expect(toolPresentation('bash', '{"command":"ls"}', 'total 6400').note).toBe('');

  const failed = 'total 6400\nls: arcane.db-wal: No such file\n\nCommand exited with code 1\n';

  expect(toolPresentation('bash', '{"command":"ls"}', failed, true).note).toBe(
    'ls: arcane.db-wal: No such file',
  );
  expect(toolPresentation('bash', '{"command":"ls"}', '', true).note).toBe('Failed');

  // A folded call reads its output only to name a failure.
  const folded = (output: string, error: boolean) =>
    toolPresentation('bash', '{"command":"ls"}', output, error, undefined, undefined, false);

  expect(folded(failed, true).note).toBe('ls: arcane.db-wal: No such file');
  expect(folded('total 6400', false).text).toBe('');
});

it('reads a command without its leading cd, keeping the folder for the opened view', () => {
  expect(toolPresentation('bash', '{"command":"cd /tmp/a; ls -la"}', '')).toMatchObject({
    subject: 'ls -la',
    command: { folder: '/tmp/a', text: 'ls -la' },
  });
  expect(
    toolPresentation('bash', JSON.stringify({ command: 'cd "my dir" && git status' }), '').command,
  ).toEqual({ folder: 'my dir', text: 'git status' });
  expect(toolPresentation('bash', '{"command":"cd /tmp/a"}', '').subject).toBe('cd /tmp/a');
});

it('lists what a call was asked in plain fields, except where it has its own view', () => {
  const query = toolPresentation(
    'mcp__grafana__query_loki_logs',
    JSON.stringify({ log_query: '{app="arcane"}', limit: 50, labels: ['a', 'b'], empty: '' }),
    '',
  );

  expect(query.fields).toEqual([
    { name: 'log query', value: '{app="arcane"}' },
    { name: 'limit', value: '50' },
    { name: 'labels', value: 'a, b' },
  ]);
  expect(toolPresentation('web_search', '{"query":"retention"}', '').fields).toEqual([]);
  expect(toolPresentation('generate_image', '{"prompt":"A mock"}', '').subject).toBe('A mock');
  expect(toolPresentation('bash', '{"command":"ls"}', '').fields).toEqual([]);
  expect(toolPresentation('read', '{"path":"a.ts","limit":5}', '').fields).toEqual([]);
});

it('picks out the program, the filename or the MCP tool as the part to scan for', () => {
  expect(
    toolPresentation('bash', '{"command":"cd /tmp; docker compose up"}', '').subjectParts,
  ).toEqual({ lead: '', strong: 'docker', rest: ' compose up' });
  expect(
    toolPresentation('bash', '{"command":"CI=1 NODE_ENV=test bun test"}', '').subjectParts,
  ).toEqual({ lead: 'CI=1 NODE_ENV=test ', strong: 'bun', rest: ' test' });
  expect(
    toolPresentation('read', '{"path":"docker/arcane/compose.yaml"}', '').subjectParts,
  ).toEqual({ lead: 'docker/arcane/', strong: 'compose.yaml', rest: '' });
  expect(toolPresentation('edit', '{"path":"README.md"}', '').subjectParts).toEqual({
    lead: '',
    strong: 'README.md',
    rest: '',
  });
  expect(toolPresentation('mcp__grafana__query', '{}', '').subjectParts.strong).toBe('query');
  expect(toolPresentation('web_search', '{"query":"retention"}', '').subjectParts).toEqual({
    lead: '',
    strong: '',
    rest: 'retention',
  });
});

it('leaves the harness block out of a call and keeps its notices apart', () => {
  const output = 'line one\nline two\n\n<harness>\n[info] Showing lines 5-6 of 90.\n</harness>';

  expect(toolPresentation('read', '{"path":"a.ts","offset":5}', output)).toMatchObject({
    text: 'line one\nline two',
    notices: ['Showing lines 5-6 of 90.'],
    startLine: 5,
    file: { path: 'a.ts', line: 5 },
  });
  expect(
    toolPresentation(
      'bash',
      '{"command":"x"}',
      `Error: locked\n\n<harness>\n[warning] Slow.\n</harness>`,
      true,
    ).note,
  ).toBe('Error: locked');
});

it("takes an edit's patch and first changed line from what the tool recorded", () => {
  const edit = { patch: '--- a.ts\n+++ a.ts\n@@ -3 +3 @@\n-a\n+b\n', line: 3 };

  const view = toolPresentation(
    'edit',
    '{"path":"a.ts","oldText":"a","newText":"b"}',
    'Ok.',
    false,
    edit,
  );

  expect(view.edits?.patch).toBe(edit.patch);
  expect(view.file).toEqual({ path: 'a.ts', line: 3 });
  expect(toolPresentation('bash', '{"command":"ls"}', '').file).toBeUndefined();
});

it('counts the lines an edit changed, not the unchanged ones it matched around them', () => {
  const edit = JSON.stringify({
    path: 'a.yaml',
    edits: [{ oldText: 'keep\nold\nkeep too', newText: 'keep\nnew\nnewer\nkeep too' }],
  });

  expect(toolPresentation('edit', edit, 'Applied.').stats).toEqual({ added: 2, removed: 1 });
  expect(toolPresentation('edit', edit, 'No match.', true).stats).toBeUndefined();
});

it('presents workflow stage instructions as ticket context, never owner-authored text', () => {
  const raw = JSON.stringify({
    type: 'doc',
    version: 1,
    content: [{ type: 'text', text: 'Ticket description' }],
  });

  const message: Message = {
    id: 'stage',
    role: 'user',
    source: 'workflow',
    workflow: workflowContext('research', { key: 'PROJ-1', summary: 'Fixture', description: raw }),
    text: kickoffPrompt(
      {
        key: 'PROJ-1',
        source: 'jira',
        kind: 'coding',
        summary: 'Fixture',
        description: raw,
      },
      DEFAULT_WORKFLOW,
    ),
  };

  expect(stageContext(message)).toMatchObject({
    stage: 'Research',
    ticket: 'PROJ-1: Fixture',
    description: 'Ticket description',
    raw: message.text,
  });
  expect(
    stageContext({
      ...message,
      workflow: workflowContext('validate'),
      text: stageInstructions('validate', DEFAULT_WORKFLOW),
    }),
  ).toMatchObject({
    stage: 'Validate',
    ticket: 'Stage instructions',
  });
  expect(stageContext({ ...message, source: undefined })).toBeUndefined();
  expect(stageContext({ ...message, role: 'assistant' })).toBeUndefined();
});

it('keeps the last question open until the owner replies', () => {
  const asked: Message = {
    id: 'ask',
    role: 'tool',
    text: 'Asked the owner.',
    toolCallId: 'call-1',
    toolName: 'ask_question',
    toolPhase: 'result',
    toolArguments: JSON.stringify({
      question: 'Which database?',
      options: [{ label: 'SQLite', description: 'Local file' }, { label: 'Postgres' }],
    }),
  };

  expect(openQuestion([{ id: 'u', role: 'user', text: 'Start' }, asked])).toEqual({
    id: 'ask',
    question: 'Which database?',
    options: [{ label: 'SQLite', description: 'Local file' }, { label: 'Postgres' }],
  });
  expect(openQuestion([asked, { id: 'reply', role: 'user', text: 'SQLite' }])).toBeUndefined();
  expect(openQuestion([{ ...asked, error: true }])).toBeUndefined();
});

it('offers only the latest turn’s suggested replies, until anyone sends a message', () => {
  const offer = (id: string, replies: string[]): Message => ({
    id,
    role: 'tool',
    text: 'Shown under your answer.',
    toolCallId: id,
    toolName: 'suggest_replies',
    toolPhase: 'result',
    toolArguments: JSON.stringify({ replies }),
  });

  const earlier = offer('first', ['Keep it small', 'Refactor it']);
  const latest = offer('second', ['Ship it', ' Add tests first ']);
  const reply: Message = { id: 'reply', role: 'user', text: 'Keep it small' };
  const answer: Message = { id: 'answer', role: 'assistant', text: 'Done.' };

  expect(suggestedReplies([earlier, reply, answer, latest, answer])).toEqual({
    id: 'second',
    replies: ['Ship it', 'Add tests first'],
  });
  expect(suggestedReplies([earlier, reply, answer])).toBeUndefined();
  expect(
    suggestedReplies([latest, { id: 'report', role: 'user', text: 'Done.', source: 'agent' }]),
  ).toBeUndefined();
  expect(suggestedReplies([earlier, { ...latest, error: true }])).toEqual({
    id: 'first',
    replies: ['Keep it small', 'Refactor it'],
  });
  // The question heads them; an offer from before it was asked for has none.
  expect(
    suggestedReplies([
      {
        ...latest,
        toolArguments: JSON.stringify({ question: ' Ship now? ', replies: ['Ship it', 'Wait'] }),
      },
    ]),
  ).toEqual({ id: 'second', question: 'Ship now?', replies: ['Ship it', 'Wait'] });
});

// The iPhone app reads the same transcripts, as the stream sends them, in its own port.
it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
  'reads the open question and suggested replies when %s',
  (_name, fixture) => {
    const activity = conversationMessages(fixture.messages as Message[]);

    expect(openQuestion(activity) ?? null).toEqual(fixture.question);
    expect(suggestedReplies(activity) ?? null).toEqual(fixture.replies);
  },
);

it("says so under the owner's message when a finished or stopped turn wrote nothing back", () => {
  const asked: Message = { id: 'ask', role: 'user', text: 'Which way?' };
  const shell: Message = { id: 'bash', role: 'tool', text: 'ok', toolName: 'bash' };
  const answer: Message = { id: 'answer', role: 'assistant', text: 'Keep it small.' };

  const offer: Message = {
    id: 'offer',
    role: 'tool',
    text: 'Shown under your answer.',
    toolName: 'suggest_replies',
  };

  const notices = (activity: Message[], settled = true) =>
    withEmptyTurnNotice(activity, settled)
      .filter((message) => message.role === 'system')
      .map((message) => message.text);

  const unanswered = ['The model ended without writing a reply. Ask again.'];

  // Tool calls, a stop or the buttons alone leave the owner without an answer.
  expect(notices([asked])).toEqual(unanswered);
  expect(notices([answer, asked, shell, offer])).toEqual(unanswered);
  // A failed question is no answer either.
  expect(notices([asked, { ...shell, toolName: 'ask_question', error: true }])).toEqual(unanswered);
  // Nor is the model's thinking, which shows apart from its reply.
  expect(
    notices([asked, { id: 'thought', role: 'assistant', text: '', thinking: 'Maybe.' }]),
  ).toEqual(unanswered);

  expect(notices([asked, shell, answer, offer])).toEqual([]);
  expect(notices([asked, { ...shell, toolName: 'ask_question' }])).toEqual([]);
  // A proposed split ends the turn, and its card above the composer is the answer.
  expect(notices([asked, { ...shell, toolName: 'propose_split' }])).toEqual([]);
  expect(notices([asked, { ...shell, toolName: 'propose_split', error: true }])).toEqual(
    unanswered,
  );
  // Not while the turn runs, and not for work the owner didn't ask for.
  expect(notices([asked, shell], false)).toEqual([]);
  expect(notices([{ ...asked, source: 'workflow' }, shell])).toEqual([]);
});

it('labels code mode scripts and MCP tools by what they are', () => {
  expect(
    toolPresentation('codemode', JSON.stringify({ code: 'console.log(1)' }), 'Script completed'),
  ).toMatchObject({
    label: 'Run a script',
    inputCode: { label: 'Script', text: 'console.log(1)', language: 'javascript' },
  });
  expect(toolPresentation('mcp__grafana__query_loki_logs', '{}', '')).toMatchObject({
    label: 'grafana',
    subject: 'query_loki_logs',
  });
});

it('still shows calls of tools that were merged or renamed in older transcripts', () => {
  expect(
    toolPresentation(
      'reply_comment',
      JSON.stringify({ id: 'c-1', text: 'Because.' }),
      'Replied on c-1.',
    ),
  ).toMatchObject({
    label: 'reply comment',
    text: 'Replied on c-1.',
    fields: [
      { name: 'id', value: 'c-1' },
      { name: 'text', value: 'Because.' },
    ],
  });
  expect(
    toolPresentation(
      'ha_call_service',
      JSON.stringify({ domain: 'light', service: 'turn_on' }),
      'Called light.turn_on.',
    ),
  ).toMatchObject({ label: 'ha call service', text: 'Called light.turn_on.' });
});

it("moves an artifact made before Visor's reply under that reply, but not past the turn", () => {
  const artifact = (id: string): Message => ({
    id,
    role: 'tool',
    text: 'Saved artifact',
    toolCallId: id,
    toolName: 'create_artifact',
    toolPhase: 'result',
  });

  const order = (messages: Message[]) => conversationMessages(messages).map((item) => item.id);

  expect(
    order([
      { id: 'ask', role: 'user', text: 'Make a dashboard' },
      artifact('made'),
      { id: 'reply', role: 'assistant', text: 'Created the dashboard.' },
    ]),
  ).toEqual(['ask', 'reply', 'made']);
  expect(
    order([
      { id: 'intro', role: 'assistant', text: 'Here it is.' },
      artifact('made'),
      { id: 'done', role: 'assistant', text: 'All done.' },
    ]),
  ).toEqual(['intro', 'made', 'done']);
  expect(order([artifact('made'), { id: 'next', role: 'user', text: 'Thanks' }])).toEqual([
    'made',
    'next',
  ]);
});

it("moves a voice note made before Visor's reply under that reply too", () => {
  const order = conversationMessages([
    { id: 'ask', role: 'user', text: 'Morning' },
    {
      id: 'note',
      role: 'tool',
      text: '[]',
      toolCallId: 'note',
      toolName: 'voice_note',
      toolPhase: 'result',
    },
    { id: 'reply', role: 'assistant', text: 'Good morning.' },
  ]).map((item) => item.id);

  expect(order).toEqual(['ask', 'reply', 'note']);
});

// One tool as the catalog names it, then the cases the catalog doesn't decide: names saved before a
// rename, a tool with no entry, and tools from other servers.
const TOOL_PRESENTATIONS = [
  ['read', 'Read', 'file', 'Read a file'],
  ['todo', 'Update checklist', 'other', 'Used a tool'],
  ['screen_fill_credential', 'screen fill credential', 'web', 'Used the browser'],
  ['chrome_fill_credential', 'chrome fill credential', 'web', 'Used the browser'],
  ['connected_tab_click', 'connected tab click', 'other', 'Used a tool'],
  ['mcp__my_server__some_tool', 'my_server', 'mcp', 'Used my_server'],
  ['unknown_tool', 'unknown tool', 'other', 'Used a tool'],
] as const;

it('keeps registered tools, historical checklist calls and external tools readable', () => {
  for (const [name, label, kind, summary] of TOOL_PRESENTATIONS) {
    expect(toolPresentation(name, '{}', '').label).toBe(label);
    expect(toolKind(name)).toBe(kind);
    expect(batchSummary([{ message: { id: name, role: 'tool', text: '', toolName: name } }])).toBe(
      summary,
    );
  }
});

it('keeps workflow context separate from ordinary text for local coding tasks', () => {
  const text = kickoffPrompt(
    {
      key: 'task-1',
      source: 'local',
      kind: 'coding',
      summary: 'Local work',
      description: 'First paragraph.\n\nSecond paragraph.',
    },
    DEFAULT_WORKFLOW,
  );

  expect(
    stageContext({
      id: 'local',
      role: 'user',
      source: 'workflow',
      workflow: workflowContext('research', {
        key: 'task-1',
        summary: 'Local work',
        description: 'First paragraph.\n\nSecond paragraph.',
      }),
      text,
    }),
  ).toEqual({
    stage: 'Research',
    ticket: 'task-1: Local work',
    description: 'First paragraph.\n\nSecond paragraph.',
    raw: text,
  });
  expect(stageContext({ id: 'owner', role: 'user', text })).toBeUndefined();
});

it('prefers structured context for general tasks over instruction-like prose', () => {
  const item = { key: 'task-2', summary: 'General work', description: 'A clear brief.' };
  const text = kickoffPrompt({ ...item, source: 'local', kind: 'general' }, DEFAULT_WORKFLOW);

  const message: Message = {
    id: 'general',
    role: 'user',
    source: 'workflow',
    workflow: workflowContext('research', item),
    text,
  };

  expect(stageContext(message)).toEqual({
    stage: 'Research',
    ticket: 'task-2: General work',
    description: 'A clear brief.',
    raw: text,
  });
  expect(stageContext({ ...message, text: 'Completely different instructions' })).toMatchObject({
    stage: 'Research',
    ticket: 'task-2: General work',
    description: 'A clear brief.',
  });
  expect(stageContext({ ...message, workflow: undefined }, DEFAULT_STAGES)).toEqual({
    stage: 'Research',
    ticket: 'task-2: General work',
    description: 'A clear brief.',
    raw: text,
  });
});

it.each(['coding', 'general'] as const)(
  'keeps historical %s workflow labels and descriptions without metadata',
  (kind) => {
    const description = JSON.stringify({
      type: 'doc',
      version: 1,
      content: [{ type: 'text', text: 'Historical brief' }],
    });

    const text = kickoffPrompt(
      {
        key: 'task-3',
        source: 'local',
        kind,
        summary: 'Historical task',
        description,
      },
      DEFAULT_WORKFLOW,
    );

    expect(
      stageContext({ id: 'history', role: 'user', source: 'workflow', text }, DEFAULT_STAGES),
    ).toEqual({
      stage: 'Research',
      ticket: 'task-3: Historical task',
      description: 'Historical brief',
      raw: text,
    });
  },
);

it('recognizes historical stage instructions without inventing reviewer stages', () => {
  const message: Message = { id: 'history', role: 'user', source: 'workflow', text: '' };

  expect(
    stageContext(
      { ...message, text: stageInstructions('validate', DEFAULT_WORKFLOW) },
      DEFAULT_STAGES,
    ),
  ).toMatchObject({
    stage: 'Validate',
    ticket: 'Stage instructions',
  });
  expect(stageContext({ ...message, text: '## Stage: reviewer' }, DEFAULT_STAGES)).toMatchObject({
    stage: 'workflow',
    ticket: 'Stage instructions',
  });
  // A stage of the ticket's own pipeline, by its hyphenated id, takes the name the ticket gives it.
  expect(
    stageContext({ ...message, text: '## Stage: code-review' }, [
      { id: 'code-review', name: 'Code review' },
    ]),
  ).toMatchObject({ stage: 'Code review' });
});
