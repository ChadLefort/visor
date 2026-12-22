import { expect, it } from 'bun:test';

import { toolKind } from '../tools/tool-catalog';
import { readableOutput } from './readable-output';
import { batchSummary } from './tool-batches';
import { toolPresentation } from './tool-presentation';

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
    'stage',
    '{"action":"finish","outcome":"blocked","summary":"Tests failed","stage":"validate"}',
    '',
  );

  expect(report.note).toBe('Reported outcome: blocked · Tests failed');
  expect(report.label).toBe('Stage report');
  expect(report.subject).toBe('Validate');

  const stages = [{ id: 'stage-k3x9', name: 'Look around' }];

  const named = (args: object) =>
    toolPresentation(
      'stage',
      JSON.stringify({ action: 'return', ...args }),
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

  const folded = (output: string, error: boolean) =>
    toolPresentation('bash', '{"command":"ls"}', output, error, undefined, undefined, false);

  expect(folded(failed, true).note).toBe('ls: arcane.db-wal: No such file');
  expect(folded('total 6400', false).text).toBe('');
});

it('reads a command without its leading cd, keeping the directory for the opened view', () => {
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

it('labels code mode scripts and MCP tools by what they are', () => {
  expect(
    toolPresentation('codemode', JSON.stringify({ code: 'console.log(1)' }), 'Script completed'),
  ).toMatchObject({
    label: 'Run a script',
    inputCode: {
      label: 'Script',
      text: 'console.log(1)',
      source: { language: 'javascript' },
    },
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

const TOOL_PRESENTATIONS = [
  ['read', 'Read', 'file', 'Read a file'],
  ['checklist', 'Update checklist', 'other', 'Used a tool'],
  ['mcp__my_server__some_tool', 'my_server', 'mcp', 'Used my_server'],
  ['unknown_tool', 'unknown tool', 'other', 'Used a tool'],
] as const;

it('keeps registered, external and unknown tools readable', () => {
  for (const [name, label, kind, summary] of TOOL_PRESENTATIONS) {
    expect(toolPresentation(name, '{}', '').label).toBe(label);
    expect(toolKind(name)).toBe(kind);
    expect(batchSummary([{ message: { id: name, role: 'tool', text: '', toolName: name } }])).toBe(
      summary,
    );
  }
});

it('shows submitted write and edit source and recognizes bash commands', () => {
  const written = toolPresentation(
    'write',
    JSON.stringify({ path: 'file.ts', content: 'const answer = 42;' }),
    'File written.',
  );

  expect(written.inputCode).toEqual({
    label: 'Submitted changes',
    text: 'const answer = 42;',
    source: { path: 'file.ts' },
  });
  expect(written.text).toBe('File written.');

  const edited = toolPresentation(
    'edit',
    JSON.stringify({ path: 'file.ts', oldText: 'before', newText: 'after' }),
    'Edit applied.',
  );

  expect(edited.inputCode).toBeUndefined();
  expect(edited.edits).toMatchObject({
    path: 'file.ts',
    changes: [{ before: 'before', after: 'after' }],
    applied: true,
  });

  const multiple = toolPresentation(
    'edit',
    JSON.stringify({
      path: 'a.ts',
      edits: [
        { oldText: 'one', newText: 'two' },
        { old_string: 'three', new_string: 'four' },
      ],
    }),
    'Edit failed.',
    true,
  );

  expect(multiple.edits).toMatchObject({
    path: 'a.ts',
    changes: [
      { before: 'one', after: 'two' },
      { before: 'three', after: 'four' },
    ],
    applied: false,
  });

  expect(toolPresentation('bash', '{}', '\u001b[32mok\u001b[0m').source).toEqual({
    language: 'ansi',
  });
});

it('keeps bash commands in the terminal view', () => {
  expect(
    toolPresentation(
      'bash',
      JSON.stringify({ command: 'cd /tmp; git status' }),
      '\u001b[32mok\u001b[0m',
    ),
  ).toMatchObject({
    source: { language: 'ansi' },
    command: { folder: '/tmp', text: 'git status' },
    fields: [],
  });
});

it('opens read source at its requested line', () => {
  expect(
    toolPresentation(
      'read',
      JSON.stringify({ path: 'file.ts', offset: 3 }),
      JSON.stringify({ text: 'const answer = 42;' }),
    ),
  ).toMatchObject({
    text: 'const answer = 42;',
    source: { path: 'file.ts' },
    startLine: 3,
    file: { path: 'file.ts', line: 3 },
  });
});
