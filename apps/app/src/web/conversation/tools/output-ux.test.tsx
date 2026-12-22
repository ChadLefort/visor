import { expect, it } from 'bun:test';

import { highlightHtml } from '@visor/editor/code-view/highlights';
import { conciseResult } from '@visor/shared/chats/result-summary';
import { renderToStaticMarkup } from 'react-dom/server';

import { CodeOutput } from '~/web/shared/markdown/CodeOutput';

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

it('generates bounded result previews while keeping short results intact', () => {
  expect(conciseResult('Branch plan recorded. Long additional instructions.')).toBe(
    'Branch plan recorded.',
  );
  expect(conciseResult('  Checks\npassed  ')).toBe('Checks passed');
  expect(conciseResult('word '.repeat(100)).length).toBeLessThanOrEqual(180);
  expect(conciseResult('x'.repeat(300)).length).toBeLessThanOrEqual(180);
});
