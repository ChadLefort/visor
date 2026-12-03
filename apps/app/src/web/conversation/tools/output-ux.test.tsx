import { expect, it } from 'bun:test';

import { highlightHtml } from '@visor/editor/code-view/highlights';
import { renderToStaticMarkup } from 'react-dom/server';

import { conciseResult } from '~/web/runs/result-summary';
import { CodeOutput } from '~/web/shared/markdown/CodeOutput';

import { toolPresentation } from '../presentation';

// Terminal output goes into the page as the highlighter's own HTML, so what it escapes matters.
it('keeps terminal colors without letting terminal output in as HTML', async () => {
  const terminal = await highlightHtml('\u001b[31m<script>failed</script>\u001b[0m', {
    lang: 'ansi',
    theme: 'dark-plus',
  });

  expect(terminal).toContain('&lt;script&gt;');
  expect(terminal).not.toContain('<script>');
  expect(terminal).not.toContain('\u001b');
  expect(terminal).toContain('color:');
});

it('shows running terminal output as plain text in the same box, without escape codes', () => {
  const html = renderToStaticMarkup(
    <CodeOutput text={'\u001b[32mok\u001b[0m <b>done</b>'} language="ansi" plain />,
  );

  expect(html).not.toContain('\u001b');
  expect(html).toContain('ok &lt;b&gt;done&lt;/b&gt;');
});

it.each([
  ['write', 'edit', 'bash'],
  ['write_file', 'edit_file', 'run_command'],
])('shows submitted %s/%s source and recognizes %s commands', (write, edit, command) => {
  const written = toolPresentation(
    write,
    JSON.stringify({ path: 'file.ts', content: 'const answer = 42;' }),
    'File written.',
  );

  expect(written.inputCode).toEqual({
    label: 'Submitted changes',
    text: 'const answer = 42;',
    language: 'typescript',
  });
  expect(written.text).toBe('File written.');

  const edited = toolPresentation(
    edit,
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
    edit,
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

  expect(toolPresentation(command, '{}', '\u001b[32mok\u001b[0m').language).toBe('ansi');
});

it('generates bounded result previews while keeping short results intact', () => {
  expect(conciseResult('Branch plan recorded. Long additional instructions.')).toBe(
    'Branch plan recorded.',
  );
  expect(conciseResult('  Checks\npassed  ')).toBe('Checks passed');
  expect(conciseResult('word '.repeat(100)).length).toBeLessThanOrEqual(180);
  expect(conciseResult('x'.repeat(300)).length).toBeLessThanOrEqual(180);
});

it.each(['run_command', 'terminal', 'git'])(
  'keeps saved %s commands in the terminal view',
  (name) => {
    expect(
      toolPresentation(
        name,
        JSON.stringify({ command: 'cd /tmp; git status' }),
        '\u001b[32mok\u001b[0m',
      ),
    ).toMatchObject({
      language: 'ansi',
      command: { folder: '/tmp', text: 'git status' },
      fields: [],
    });
  },
);

it.each(['read', 'read_file'])('opens saved %s source at its requested line', (name) => {
  expect(
    toolPresentation(
      name,
      JSON.stringify({ path: 'file.ts', offset: 3 }),
      JSON.stringify({ text: 'const answer = 42;' }),
    ),
  ).toMatchObject({
    text: 'const answer = 42;',
    language: 'typescript',
    startLine: 3,
    file: { path: 'file.ts', line: 3 },
  });
});
