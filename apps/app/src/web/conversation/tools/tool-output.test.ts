import { expect, it } from 'bun:test';

import { readableOutput } from './tool-output';

it('summarizes unknown structured, malformed, oversized and deeply nested payloads instead of rendering JSON walls', () => {
  const payload = {
    unknown: 'DO NOT DUMP THIS VALUE '.repeat(1000),
    nested: { data: 'retained only in raw output' },
  };

  const output = readableOutput(JSON.stringify(payload));

  expect(output).toContain('2 fields: unknown, nested');
  expect(output).toContain('Only a readable preview is shown.');
  expect(output).not.toContain('DO NOT DUMP');
  expect(output.length).toBeLessThan(300);
  expect(readableOutput(JSON.stringify([payload, payload]))).toContain('2 entries');
  expect(readableOutput('{"fields": [', 'read_ticket')).toContain(
    'incomplete or could not be decoded',
  );
  expect(readableOutput('x'.repeat(2_000_001))).toContain('too large to preview');
  expect(readableOutput('{"content":'.repeat(10_000) + 'null' + '}'.repeat(10_000))).toMatch(
    /too deeply nested to preview|presentation depth limit/,
  );
});

it('keeps literal Markdown and fenced file code unchanged outside the recognized ticket boundary', () => {
  const code = '```json\n{"literal":"file contents"}\n```';

  expect(readableOutput(code, 'read')).toBe(code);
  expect(readableOutput('# Skill\n\n[Useful documentation](https://example.test)')).toBe(
    '# Skill\n\n[Useful documentation](https://example.test)',
  );
  expect(
    readableOutput(
      JSON.stringify({ key: 'not-a-ticket', fields: { summary: 'Not Jira' } }),
      'read_ticket',
    ),
  ).toContain('Structured output recorded');
  expect(
    readableOutput(
      JSON.stringify({
        key: 'PROJ-1',
        summary: 'Fixture',
        description: { unknown: 'JSON description payload' },
      }),
      'read_ticket',
    ),
  ).toContain('Structured ticket description recorded');
});

it.each(['read', 'read_file'])(
  'shows saved %s file text without treating it as an unknown object',
  (name) => {
    expect(readableOutput(JSON.stringify({ text: 'const answer = 42;' }), name)).toBe(
      'const answer = 42;',
    );
  },
);
