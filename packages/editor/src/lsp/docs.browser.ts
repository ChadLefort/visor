// In a real browser: it proves the HTML parser's browser build, which Bun's own tests never load.
import { expect, test } from '../file-editor/file-editor-page.fixture';

test('hover docs keep their formatting and lose anything that could run', async ({
  page,
  openEditor,
}) => {
  await openEditor();

  const clean = (html: string) => page.evaluate(`window.sanitizeDocs(${JSON.stringify(html)})`);

  expect(await clean('<pre><code class="language-ts">const a</code></pre>')).toBe(
    '<pre><code class="language-ts">const a</code></pre>',
  );
  expect(await clean('<p onclick="x()">hi</p>')).toBe('<p>hi</p>');
  expect(await clean('<img src=x onerror="x()">after')).toBe('after');
  expect(await clean('<script>x()</script>')).toBe('');
  expect(await clean('<a href="javascript:x()">no</a>')).toBe('<a>no</a>');
  expect(await clean('<a href="https://example.com">yes</a>')).toBe(
    '<a href="https://example.com" target="_blank" rel="noopener noreferrer">yes</a>',
  );
  expect(await clean('<p><iframe src="x"></iframe>text</p>')).toBe('<p>text</p>');
});
