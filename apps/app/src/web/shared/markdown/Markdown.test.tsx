import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import links from './links.fixtures.json';
import { Markdown, MarkdownBlocks, TicketDescription } from './Markdown';
import { MarkdownMore } from './markdown-more';
import { CURSOR_MARK } from './stream-cursor';

it('renders GFM headings, tables, task lists, code and links', () => {
  const html = renderToStaticMarkup(
    <Markdown
      text={
        '## Heading\n\n**Bold** and [link](https://example.test).\n\n| Tool | Status |\n| --- | --- |\n| Read | Output |\n\n- [x] Task\n\n```ts\nconst a = 1;\n```'
      }
    />,
  );

  expect(html).toContain('<h2>Heading</h2>');
  expect(html).toContain('<strong>Bold</strong>');
  expect(html).toContain('<table>');
  expect(html).toContain('type="checkbox"');
  expect(html).toContain('checked=""');
  expect(html).toContain('class="language-ts"');
  expect(html).toContain('href="https://example.test"');
  expect(html).toContain('aria-label="Table"');
});

it("opens links to other pages in a new tab and keeps the app's own links in place", () => {
  const html = renderToStaticMarkup(
    <Markdown text={'[Paperless](https://paperless.test/documents/21) and [the todos](/todos)'} />,
  );

  expect(html).toContain(
    'href="https://paperless.test/documents/21" rel="noreferrer noopener" target="_blank"',
  );
  expect(html).toContain('<a href="/todos" rel="noreferrer noopener">');
});

it('a link written without a scheme that still leaves for another site opens beside Visor too', () => {
  for (const text of [
    '[Sign in again](//other.test/login)',
    '<a href="//other.test/login">Sign in again</a>',
    // A browser trims the space and drops the tab before it reads either.
    '<a href=" //other.test/login">Sign in again</a>',
    '<a href="/&#9;/other.test/login">Sign in again</a>',
  ]) {
    const html = renderToStaticMarkup(<Markdown html text={text} />);

    expect([text, html.includes('target="_blank"')]).toEqual([text, true]);
  }
});

it('gives highlighted code blocks a copy button, but not inline code', () => {
  const html = renderToStaticMarkup(
    <Markdown highlightCode text={'Run `bun test` or:\n\n```sh\nbun run check\n```'} />,
  );

  expect(html.match(/aria-label="Copy code"/g)).toHaveLength(1);
  expect(html).toContain('<code>bun test</code>');
});

it('escapes HTML, prevents unsafe URLs and never loads images including partial streamed Markdown', () => {
  const html = renderToStaticMarkup(
    <Markdown
      text={
        '<script>alert(1)</script>\n\n<img src="https://track.test/evil">\n\n[bad](javascript:alert%281%29) [data](data:text/html,evil) [vb](vbscript:evil)\n\n![private image](https://track.test/pixel) ![data image](data:image/png;base64,abc)\n\n```html\n<script>literal code</script>\n\n| unfinished |'
      }
    />,
  );

  expect(html).not.toContain('<script>');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('src="');
  expect(html).not.toContain('rel="preload"');
  expect(html).not.toContain('href="javascript:');
  expect(html).not.toContain('href="data:');
  expect(html).not.toContain('href="vbscript:');
  expect(html).toContain('[Image not loaded: private image]');
  expect(html).toContain('&lt;script&gt;literal code&lt;/script&gt;');
  expect(html).toContain('unfinished');
});

it('loads GitHub Markdown and sanitized HTML attachments only with the explicit image policy', () => {
  const source = 'https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc';
  const text = `![Dashboard screenshot](${source})\n\n<img width="1200" src="${source}" alt="HTML screenshot" onerror="evil()" srcset="https://track.test/evil 2x">`;

  const html = renderToStaticMarkup(
    <Markdown html imagePolicy={{ repository: 'example/site', number: 4 }} text={text} />,
  );

  expect(html.match(/src="\/api\/github\/pulls\/example\/site\/4\/image\?source=/g)).toHaveLength(
    2,
  );
  expect(html).toContain(encodeURIComponent(source));
  expect(html).toContain('alt="Dashboard screenshot"');
  expect(html).toContain('alt="HTML screenshot"');
  expect(html).toContain('loading="lazy"');
  expect(html).not.toContain('srcset=');
  expect(html).not.toContain('onerror=');
  expect(html).not.toContain('width="1200"');
  expect(html).not.toContain('rel="preload"');
  expect(renderToStaticMarkup(<Markdown html text={text} />)).not.toContain('<img');
});

it('keeps unsafe, local and arbitrary remote sources blocked in GitHub content', () => {
  const html = renderToStaticMarkup(
    <Markdown
      html
      imagePolicy={{ repository: 'example/site', number: 4 }}
      text={[
        '![tracking](https://track.test/pixel.png)',
        '![local](/tmp/private.png)',
        '![data](data:image/png;base64,abc)',
        '<img src="javascript:evil()" alt="script">',
        '<img src="https://github.com/login" alt="page">',
        '<iframe src="https://evil.test"></iframe><script>evil()</script>',
      ].join('\n\n')}
    />,
  );

  expect(html).not.toContain('<img');
  expect(html).not.toContain('<iframe');
  expect(html).not.toContain('<script');
  expect(html).not.toContain('/api/local-image');
  expect(html).toContain('[Image not loaded: tracking]');
  expect(html).toContain('[Image not loaded: local]');
});

it('loads only a Jira issue’s own attachments under the Jira image policy', () => {
  const text = [
    '![shot.png](/api/jira/attachments/10010)',
    '![local](/tmp/private.png)',
    '![tracking](https://track.test/pixel.png)',
    '![around](/api/jira/attachments/10010/../../local-image)',
  ].join('\n\n');

  const html = renderToStaticMarkup(<Markdown imagePolicy="jira" text={text} />);

  expect(html.match(/<img[^>]*>/g)).toEqual([
    '<img class="markdown-local-image" src="/api/jira/attachments/10010" alt="shot.png" loading="lazy"/>',
  ]);
  expect(html).toContain('[Image not loaded: local]');
  expect(html).toContain('[Image not loaded: tracking]');
  expect(html).toContain('[Image not loaded: around]');
  expect(renderToStaticMarkup(<Markdown text={text} />)).not.toContain('/api/jira/attachments');
});

it('keeps picture sources from loading images around the image policy', () => {
  const text = [
    '<picture>',
    '<source media="(prefers-color-scheme: dark)" srcset="/api/local-image?path=/tmp/private.png">',
    '<source srcset="https://track.test/pixel.png 2x">',
    '<img src="https://track.test/fallback.png" alt="fallback" srcset="/api/local-image?path=/tmp/private.png 2x">',
    '</picture>',
  ].join('');

  for (const imagePolicy of ['local', { repository: 'example/site', number: 4 }] as const) {
    const html = renderToStaticMarkup(<Markdown html imagePolicy={imagePolicy} text={text} />);

    expect(html).not.toContain('<source');
    expect(html).not.toContain('srcSet');
    expect(html).not.toContain('srcset');
    expect(html).not.toContain('/tmp/private.png');
    expect(html).not.toContain('track.test');
  }
});

it('shows a ticket description with the exact Jira document it came from', () => {
  const raw = JSON.stringify({
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Readable ticket' }] }],
  });

  const html = renderToStaticMarkup(
    <TicketDescription description="Readable ticket" descriptionDocument={raw} />,
  );

  expect(html).toContain('<p>Readable ticket</p>');
  expect(html).toContain('Original ticket document');
  expect(html).toContain('&quot;version&quot;:1');
});

it('renders sanitized HTML tables and details for GitHub comments', () => {
  const html = renderToStaticMarkup(
    <Markdown
      html
      text={
        '<table><tr><th>Metric</th></tr><tr><td onclick="evil()">95%</td></tr></table>\n\n<details><summary>More</summary>\n\nHidden\n</details>\n\n<script>alert(1)</script><img src="https://track.test/evil">'
      }
    />,
  );

  expect(html).toContain('aria-label="Table"');
  expect(html).toContain('<td>95%</td>');
  expect(html).toContain('<summary>More</summary>');
  expect(html).not.toContain('onclick');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('src="');
});

it('links bare and bracketed web addresses but leaves punctuation, words and links alone', () => {
  const html = renderToStaticMarkup(
    <Markdown
      text={
        'See https://example.test/docs. Or (https://wiki.test/A_(b)), <https://angle.test/x>, xhttps://no.test and [named](https://named.test).'
      }
    />,
  );

  expect(html).toContain(
    '<a href="https://example.test/docs" rel="noreferrer noopener" target="_blank">https://example.test/docs</a>.',
  );
  expect(html).toContain('href="https://wiki.test/A_(b)"');
  expect(html).toContain('>https://angle.test/x</a>,');
  expect(html).toContain('xhttps://no.test');
  expect(html).not.toContain('href="https://no.test"');
  expect(html.match(/href="https:\/\/named.test"/g)).toHaveLength(1);
});

it('keeps single line breaks only where asked', () => {
  const text = 'One\nTwo **bold\nthree**';

  expect(renderToStaticMarkup(<Markdown breaks text={text} />)).toContain(
    '<p>One<br/>Two <strong>bold<br/>three</strong></p>',
  );
  expect(renderToStaticMarkup(<Markdown text={text} />)).not.toContain('<br/>');
});

it('decodes character references in text but not in code', () => {
  const html = renderToStaticMarkup(
    <Markdown text={'Tom &amp; Jerry &copy; &#169; &#x1F600; &bogus; &#0; `&amp;`'} />,
  );

  expect(html).toContain('Tom &amp; Jerry © © 😀 &amp;bogus; � <code>&amp;amp;</code>');
});

it('hides an empty trailing list item while streaming', () => {
  const html = renderToStaticMarkup(<Markdown streaming text={'- one\n- '} />);

  expect(html.match(/<li>/g)).toHaveLength(1);
  expect(html).toContain('<li>one</li>');
});

it("draws a streaming reply's cursor where its mark is, after code rather than in it", () => {
  const cursor = '<span class="stream-cursor" aria-hidden="true"></span>';

  const text = renderToStaticMarkup(
    <Markdown streaming text={`Take the **cake${CURSOR_MARK}** to`} />,
  );

  const code = renderToStaticMarkup(
    <Markdown streaming text={`Go to \`chamber 19${CURSOR_MARK}\``} />,
  );

  expect(text).toContain(`<p>Take the <strong>cake${cursor}</strong> to</p>`);
  expect(code).toContain(`chamber 19</code>${cursor}`);
  expect(renderToStaticMarkup(<Markdown streaming text="Take the cake" />)).toContain(
    '<p>Take the cake</p>',
  );
});

it('reads a leading rule as Markdown, gives headings no ids and drops tel links', () => {
  const html = renderToStaticMarkup(
    <Markdown text={'---\n\n# Title\n\n---\n\n[call](tel:123) [mail](mailto:a@b.test)'} />,
  );

  expect(html).toContain('<hr/>');
  expect(html).toContain('<h1>Title</h1>');
  expect(html).not.toContain('href="tel:');
  expect(html).toContain('href="mailto:a@b.test"');
});

it('links only to web, mail and relative addresses', () => {
  const linked = (address: string) =>
    renderToStaticMarkup(<Markdown text={`[it](${address})`} />).includes('<a ');

  expect(links.opens.filter(linked)).toEqual(links.opens);
  expect(links.plain.filter(linked)).toEqual([]);
});

it('keeps HTML links in GitHub text to web, mail and relative addresses', () => {
  const html = renderToStaticMarkup(
    <Markdown
      html
      text={
        '<a href="javascript:evil()">bad</a> <a href="xmpp:x@y.test">chat</a> <a href="/todos">ok</a>'
      }
    />,
  );

  expect(html).not.toContain('javascript:');
  expect(html).not.toContain('xmpp:');
  expect(html).toContain('<a href="/todos" rel="noreferrer noopener">ok</a>');
});

const MORE = {
  extensions: [
    {
      name: 'bold-word',
      inlineParser: {
        markers: 'w',
        parse: ({ source, index }: { source: string; index: number }) =>
          source.startsWith('word', index)
            ? {
                node: {
                  type: 'inlineComponent' as const,
                  name: 'word',
                  tagName: 'pi-word',
                  attributes: {},
                  properties: {},
                  children: [{ type: 'text' as const, value: 'word' }],
                },
                length: 4,
              }
            : undefined,
      },
    },
  ],
  components: (shown: Record<string, unknown>) => ({ ...shown, 'pi-word': 'b' }),
};

it('draws with what the page adds, once the text has finished arriving', () => {
  const more = (streaming: boolean) =>
    renderToStaticMarkup(
      <MarkdownMore value={MORE}>
        <MarkdownBlocks text="A word here." streaming={streaming} />
      </MarkdownMore>,
    );

  expect(more(false)).toContain('<b>word</b>');
  expect(more(true)).not.toContain('<b>');
});
