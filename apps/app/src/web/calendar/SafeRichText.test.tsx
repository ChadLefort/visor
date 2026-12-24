import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { SafeRichText } from './SafeRichText';

// React Aria's own attributes on its links aren't what these check.
const markup = (element: React.ReactElement) =>
  renderToStaticMarkup(element).replaceAll(
    / (class="react-aria-Link"|data-rac=""|tabindex="0"|data-react-aria-pressable="true")/g,
    '',
  );

const html = (text: string) => markup(<SafeRichText text={text} format="html" />);
const plain = (text: string) => markup(<SafeRichText text={text} format="text" />);
const LINK = 'target="_blank" rel="noopener noreferrer nofollow"';

it('strips scripts, frames, images, styles, forms and event handlers but keeps readable text', () => {
  const rendered = html(
    '<div onclick="steal()" style="color:red" class="x">Hi<script>alert(1)</script>' +
      '<iframe src="https://evil.test">frame</iframe><img src="x" onerror="alert(2)">' +
      '<style>p { color: red }</style><form action="https://evil.test"><input name="a">Form text</form>' +
      '<span onmouseover="alert(3)">Span text</span></div>',
  );

  expect(rendered).toBe(
    '<div class="rich-text" data-format="html"><div>HiForm textSpan text</div></div>',
  );
});

it('keeps javascript:, data: and relative links as plain text', () => {
  const rendered = html(
    '<a href="javascript:alert(1)">Click</a> <a href=" JaVaScRiPt:alert(1)">Again</a> ' +
      '<a href="data:text/html,hi">Data</a> <a href="/relative">Relative</a>',
  );

  expect(rendered).toBe(
    '<div class="rich-text" data-format="html">Click Again Data Relative</div>',
  );
});

it("shows a disguised link's real host and opens links in a new tab without a referrer", () => {
  expect(html('<a href="https://evil.test/login">https://bank.test</a>')).toBe(
    `<div class="rich-text" data-format="html"><a href="https://evil.test/login" ${LINK}>https://bank.test</a><span class="rich-text-host"> (evil.test)</span></div>`,
  );
  expect(html('<a href="https://www.zoom.us/j/1">zoom.us/j/1</a>')).not.toContain('rich-text-host');
  expect(html('<a href="mailto:sam@example.test">Email Sam</a>')).toContain(
    '<span class="rich-text-host"> (sam@example.test)</span>',
  );
});

it('links bare web addresses in plain text and keeps everything else escaped', () => {
  expect(plain('Join at https://meet.test/abc. Bring <b>notes</b> & coffee')).toBe(
    `<div class="rich-text" data-format="text">Join at <a href="https://meet.test/abc" ${LINK}>https://meet.test/abc</a>. Bring &lt;b&gt;notes&lt;/b&gt; &amp; coffee</div>`,
  );
  expect(html('Bring <b>notes</b>')).toContain('Bring <b>notes</b>');
});

it('keeps a closing bracket the address opened, and leaves out one around it', () => {
  const linked = (text: string) => /href="([^"]*)"/.exec(plain(text))?.[1];

  expect(linked('See https://wiki.test/Portal_(game).')).toBe('https://wiki.test/Portal_(game)');
  expect(linked('(see https://wiki.test/Portal_(game))')).toBe('https://wiki.test/Portal_(game)');
  expect(linked('[https://meet.test/abc]')).toBe('https://meet.test/abc');
  expect(linked('https://meet.test/find?id[]')).toBe('https://meet.test/find?id[]');
});

it('renders a Google invite with its breaks, links and list', () => {
  expect(
    html(
      '<html-blob>Planning sync<br><br><a href="https://meet.google.com/abc-defg-hij">Join with Google Meet</a><br>' +
        'Agenda:<ul><li>Intros</li><li>Notes at https://docs.test/plan</li></ul></html-blob>',
    ),
  ).toBe(
    '<div class="rich-text" data-format="html">Planning sync<br/><br/>' +
      `<a href="https://meet.google.com/abc-defg-hij" ${LINK}>Join with Google Meet</a><span class="rich-text-host"> (meet.google.com)</span><br/>` +
      `Agenda:<ul><li>Intros</li><li>Notes at <a href="https://docs.test/plan" ${LINK}>https://docs.test/plan</a></li></ul></div>`,
  );
});

it('reads a Google description written as plain text as text', () => {
  expect(html('First line\nSecond line')).toBe(
    '<div class="rich-text" data-format="text">First line\nSecond line</div>',
  );
});

it('survives a link whose address has a broken escape', () => {
  expect(() => html('<a href="mailto:%">Mail us</a>')).not.toThrow();
  expect(html('<a href="mailto:%">Mail us</a>')).toContain('(%)');
});

it('names the real place when only hidden text or a look-alike host would hide it', () => {
  expect(
    html('<a href="https://evil.test/"><style>evil.test</style>https://bank.test</a>'),
  ).toContain('(evil.test)');
  expect(html('<a href="https://mybank.co/login">mybank.com/login</a>')).toContain('(mybank.co)');
  expect(html('<a href="mailto:?to=evil@x.test">Write to support</a>')).toContain(
    '(mailto:?to=evil@x.test)',
  );
  expect(html('<a href="https://zoom.us/j/1">zoom.us/j/1</a>')).not.toContain('(zoom.us)');
});
