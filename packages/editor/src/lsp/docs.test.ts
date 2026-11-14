import { expect, test } from 'bun:test';

import { sanitizeDocs } from './docs';

test('docs keep their formatting, classes and web links', () => {
  expect(sanitizeDocs('<pre><code class="language-ts">const a</code></pre>')).toBe(
    '<pre><code class="language-ts">const a</code></pre>',
  );
  expect(sanitizeDocs('<h2>Title</h2><p><em>a</em> <strong>b</strong><br>c</p><hr>')).toBe(
    '<h2>Title</h2><p><em>a</em> <strong>b</strong><br>c</p><hr>',
  );
  expect(sanitizeDocs('<a href="https://example.com/a?b=1&amp;c=2">yes</a>')).toBe(
    '<a href="https://example.com/a?b=1&#x26;c=2" target="_blank" rel="noopener noreferrer">yes</a>',
  );
});

test('scripts and styles go with their contents', () => {
  expect(sanitizeDocs('<script>x()</script>after')).toBe('after');
  expect(sanitizeDocs('<p>a<style>p { color: red }</style>b</p>')).toBe('<p>ab</p>');
  expect(sanitizeDocs('<p>a<script src="https://evil.test/x.js"></script>b</p>')).toBe('<p>ab</p>');
});

test('event handlers and inline styles are dropped', () => {
  expect(sanitizeDocs('<p onclick="x()" style="color: red" id="a">hi</p>')).toBe('<p>hi</p>');
  expect(sanitizeDocs('<img src=x onerror="x()">after')).toBe('after');
  expect(sanitizeDocs('<code onmouseover="x()">a</code>')).toBe('<code>a</code>');
});

test('a link only keeps an http or https address', () => {
  for (const href of [
    'javascript:x()',
    'JaVaScRiPt:x()',
    ' javascript:x()',
    'java&#x09;script:x()',
    'data:text/html,<script>x()</script>',
    'vbscript:x()',
    '/relative',
    '#anchor',
  ]) {
    expect(sanitizeDocs(`<a href="${href}">no</a>`)).toBe('<a>no</a>');
  }
});

test('SVG, MathML and frames are unwrapped to plain text', () => {
  expect(
    sanitizeDocs('<svg onload="x()"><a href="javascript:x()"><text>drawn</text></a></svg>'),
  ).toBe('<a>drawn</a>');
  expect(sanitizeDocs('<svg><script>x()</script><foreignObject>in</foreignObject></svg>')).toBe(
    'in',
  );
  expect(sanitizeDocs('<math><mi xlink:href="javascript:x()">m</mi></math>')).toBe('m');
  expect(sanitizeDocs('<p><iframe src="x"></iframe>text</p>')).toBe('<p>text</p>');
  expect(sanitizeDocs('<form action="https://evil.test"><input value="a">b</form>')).toBe('b');
});
