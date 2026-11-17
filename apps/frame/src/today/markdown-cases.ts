/**
 * The markdown both frames show, as `describeMarkdown` writes it: the web frame's tests read these,
 * and `android/tools/generate.ts` writes them as Kotlin for the native parser's JVM tests, so the
 * two parsers can't drift apart.
 */
export const MARKDOWN_CASES: readonly { name: string; source: string; shows: string }[] = [
  { name: 'plain text', source: 'Hello there.', shows: '<p>Hello there.</p>' },
  { name: 'nothing', source: '  \n\n ', shows: '' },
  {
    name: 'paragraphs and line breaks',
    source: 'Line one\nline two  \n\n\nNew paragraph\r\nwith Windows ends',
    shows: '<p>Line one<br>line two</p><p>New paragraph<br>with Windows ends</p>',
  },
  {
    name: 'headings',
    source: '# Title\n## Sub ##\n###### Six\n####### Seven\n#hashtag\n#',
    shows: '<h1>Title</h1><h2>Sub</h2><h6>Six</h6><p>####### Seven<br>#hashtag</p><h1></h1>',
  },
  {
    name: 'bold, italic and strikethrough',
    source: '**bold** __also__ *it* _it_ ***both*** ~~gone~~ ~one~',
    shows:
      '<p><b>bold</b> <b>also</b> <i>it</i> <i>it</i> <b><i>both</i></b> <s>gone</s> ~one~</p>',
  },
  {
    name: 'nested emphasis',
    source: '**bold *in* bold** and *it **in** it* and ~~**struck bold**~~',
    shows:
      '<p><b>bold <i>in</i> bold</b> and <i>it <b>in</b> it</i> and <s><b>struck bold</b></s></p>',
  },
  {
    name: 'emphasis that never closes, or flanks a space, is text',
    source: '**unclosed and * spaced * and 2 * 3 * 4',
    shows: '<p>**unclosed and * spaced * and 2 * 3 * 4</p>',
  },
  {
    name: 'underscores inside words',
    source: 'snake_case_name and file_ and _real_',
    shows: '<p>snake_case_name and file_ and <i>real</i></p>',
  },
  {
    name: 'inline code',
    source: 'Run `ha core restart`, not `*this*`; ``a ` tick`` and `unclosed',
    shows:
      '<p>Run <code>ha core restart</code>, not <code>*this*</code>; <code>a ` tick</code> and `unclosed</p>',
  },
  {
    // As a reply's list often is: a path too long for its line, which wraps inside its item.
    name: 'long inline code that wraps in a list item',
    source:
      '- **Backup:** The old automations were copied to `~/.homeassistant/backups/automations-before-porch-lights.yaml`. But the copy of `scenes.yaml` shows as skipped in the log.\n- **Error:** `no entity matches light.porch_steps in area outside`',
    shows:
      '<ul><li><p><b>Backup:</b> The old automations were copied to <code>~/.homeassistant/backups/automations-before-porch-lights.yaml</code>. But the copy of <code>scenes.yaml</code> shows as skipped in the log.</p></li><li><p><b>Error:</b> <code>no entity matches light.porch_steps in area outside</code></p></li></ul>',
  },
  {
    name: 'escapes',
    source: '\\*not em\\*, \\_, \\` and a back\\slash',
    shows: '<p>*not em*, _, ` and a back\\slash</p>',
  },
  {
    name: 'fenced code',
    source: 'Before\n```yaml\nlights:\n  - porch\n```\nAfter',
    shows: '<p>Before</p><pre lang="yaml">lights:\n  - porch</pre><p>After</p>',
  },
  {
    name: 'tilde fence, indented fence',
    source: '~~~\n**not bold**\n~~~\n  ```\n  two\n   three\n  ```',
    shows: '<pre>**not bold**</pre><pre>two\n three</pre>',
  },
  {
    name: 'an unclosed fence runs to the end',
    source: '```\nunclosed\n# not a heading',
    shows: '<pre>unclosed\n# not a heading</pre>',
  },
  {
    name: 'backticks on one line are code, not a fence',
    source: '```bash```',
    shows: '<p><code>bash</code></p>',
  },
  {
    name: 'bullet list with nesting',
    source: '- one\n- two\n  - two a\n    - two a i\n* three\n+ four',
    shows:
      '<ul><li><p>one</p></li><li><p>two</p><ul><li><p>two a</p><ul><li><p>two a i</p></li></ul></li></ul></li><li><p>three</p></li><li><p>four</p></li></ul>',
  },
  {
    name: 'numbered list with a bullet list inside',
    source: '1. one\n2. two\n   - nested\n3. three',
    shows:
      '<ol><li><p>one</p></li><li><p>two</p><ul><li><p>nested</p></li></ul></li><li><p>three</p></li></ol>',
  },
  {
    name: 'numbered list from another number, nested by two spaces',
    source: '3) three\n  - under\n4) four',
    shows:
      '<ol start="3"><li><p>three</p><ul><li><p>under</p></li></ul></li><li><p>four</p></li></ol>',
  },
  {
    name: 'markers without a space are text',
    source: '-x and 1.5 hours\n10. ten\n-',
    shows: '<p>-x and 1.5 hours</p><ol start="10"><li><p>ten</p></li></ol><ul><li></li></ul>',
  },
  {
    name: 'loose list, with a second paragraph in an item',
    source: '- a\n\n- b\n\n  more of b\n\nAfter',
    shows: '<ul><li><p>a</p></li><li><p>b</p><p>more of b</p></li></ul><p>After</p>',
  },
  {
    name: 'a list after a paragraph, and a lazy line',
    source: 'Steps:\n- first\nstill first\n1. other list',
    shows:
      '<p>Steps:</p><ul><li><p>first<br>still first</p></li></ul><ol><li><p>other list</p></li></ol>',
  },
  {
    name: 'block quote with a lazy line, and nested',
    source: '> quoted\n> more\nlazy\n\n> > deeper\n> - a list',
    shows:
      '<blockquote><p>quoted<br>more<br>lazy</p></blockquote><blockquote><blockquote><p>deeper</p></blockquote><ul><li><p>a list</p></li></ul></blockquote>',
  },
  {
    name: 'horizontal rules',
    source: 'Above\n\n---\n* * *\n___\n\nBelow',
    shows: '<p>Above</p><hr><hr><hr><p>Below</p>',
  },
  {
    name: 'links',
    source:
      'See [the docs](https://example.com/docs "Docs") or [**bold** words](<https://example.com/a b>).',
    shows:
      '<p>See <a href="https://example.com/docs">the docs</a> or <a href="https://example.com/a b"><b>bold</b> words</a>.</p>',
  },
  {
    name: 'bare and angle addresses',
    source:
      'Go to https://example.com/a_b_c. Or <https://example.org/x>, (https://example.net/(1)).',
    shows:
      '<p>Go to <a href="https://example.com/a_b_c">https://example.com/a_b_c</a>. Or <a href="https://example.org/x">https://example.org/x</a>, (<a href="https://example.net/(1)">https://example.net/(1)</a>).</p>',
  },
  {
    name: 'angle addresses in capitals, and other schemes',
    source: '<HTTPS://EXAMPLE.COM> <mailto:me@example.com> <ftp://example.com> <https://>',
    shows:
      '<p><a href="HTTPS://EXAMPLE.COM">HTTPS://EXAMPLE.COM</a> <a href="mailto:me@example.com">mailto:me@example.com</a> &lt;ftp://example.com&gt; &lt;https://&gt;</p>',
  },
  {
    name: 'a link whose words are its address',
    source: '[https://example.com](https://example.com)',
    shows: '<p><a href="https://example.com">https://example.com</a></p>',
  },
  {
    name: 'images show their words as a link',
    source: '![The porch at dusk](https://example.com/porch.png) ![](https://example.com/x.png)',
    shows:
      '<p><a href="https://example.com/porch.png">The porch at dusk</a> <a href="https://example.com/x.png">https://example.com/x.png</a></p>',
  },
  {
    name: 'broken links are text',
    source: '[no address] and [unclosed](https://example.com and [x]( y',
    shows:
      '<p>[no address] and [unclosed](<a href="https://example.com">https://example.com</a> and [x]( y</p>',
  },
  {
    name: 'table with alignment',
    source: '| Room | Lights | Level |\n|:--|:-:|--:|\n| Porch | On | 80% |\n| Hall | `off` | 0% |',
    shows:
      '<table><tr><th align="left">Room</th><th align="center">Lights</th><th align="right">Level</th></tr><tr><td align="left">Porch</td><td align="center">On</td><td align="right">80%</td></tr><tr><td align="left">Hall</td><td align="center"><code>off</code></td><td align="right">0%</td></tr></table>',
  },
  {
    name: 'a table without outer pipes ends at a line without one',
    source: 'a | b\n--- | ---\nonly one\nx | y | extra\n\nAfter',
    shows:
      '<table><tr><th>a</th><th>b</th></tr></table><p>only one<br>x | y | extra</p><p>After</p>',
  },
  {
    name: 'table rows short and long',
    source: '| a | b |\n|---|---|\n| 1 |\n| 2 | 3 | 4 |\n| 5 \\| 6 | 7 |',
    shows:
      '<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td></td></tr><tr><td>2</td><td>3</td></tr><tr><td>5 | 6</td><td>7</td></tr></table>',
  },
  {
    name: 'a table past 200 cells goes on as text',
    source: `| a |\n|---|\n${'| x |\n'.repeat(205)}`,
    shows: `<table><tr><th>a</th></tr>${'<tr><td>x</td></tr>'.repeat(199)}</table><p>${Array.from({ length: 6 }, () => '| x |').join('<br>')}</p>`,
  },
  {
    name: 'a table past 12 columns is text',
    source: `${'| a '.repeat(13)}|\n${'|---'.repeat(13)}|`,
    shows: `<p>${'| a '.repeat(13)}|<br>${'|---'.repeat(13)}|</p>`,
  },
  {
    name: 'a delimiter row that does not match its header is text',
    source: '| a | b |\n|---|\n| c | d |',
    shows: '<p>| a | b |<br>|---|<br>| c | d |</p>',
  },
  {
    name: 'a thousand asterisks',
    source: `a${'*'.repeat(1000)}b`,
    shows: `<p>a${'*'.repeat(1000)}b</p>`,
  },
  {
    name: 'a thousand asterisks alone are a rule',
    source: '*'.repeat(1000),
    shows: '<hr>',
  },
  {
    name: 'emphasis on every other letter',
    source: '*a'.repeat(500),
    shows: `<p>${'<i>a</i>a'.repeat(250)}</p>`,
  },
  {
    name: 'openers that never close',
    source: '**a '.repeat(400),
    shows: `<p>${'**a '.repeat(399)}**a</p>`,
  },
  {
    name: 'emphasis nested past the limit is text',
    source: '*a _b **c __d ~~e ***f ___g x___ f*** e~~ d__ c** b_ a*',
    shows:
      '<p><i>a <i>b <b>c <b>d <s>e <b><i>f ___g x___ f</i></b> e</s> d</b> c</b> b</i> a</i></p>',
  },
  {
    name: 'quotes nested past the limit are text',
    source: '> '.repeat(8) + 'deep',
    shows: `${'<blockquote>'.repeat(6)}<p>&gt; &gt; deep</p>${'</blockquote>'.repeat(6)}`,
  },
  {
    name: 'brackets that never close',
    source: '['.repeat(600),
    shows: `<p>${'['.repeat(600)}</p>`,
  },
  {
    name: 'a very long line',
    source: `${'word '.repeat(400)}https://example.com/${'a'.repeat(1200)}`,
    shows: `<p>${'word '.repeat(400)}<a href="https://example.com/${'a'.repeat(980)}">https://example.com/${'a'.repeat(980)}</a>${'a'.repeat(220)}</p>`,
  },
  {
    name: 'markup characters are only text',
    source: '<script>alert("x")</script> & <b>',
    shows: '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;</p>',
  },
];

/**
 * Hostile replies far longer than Visor sends, each a `unit` repeated `times`: every parser must
 * read each in well under a second, without throwing.
 */
export const MARKDOWN_STRESS: readonly { name: string; unit: string; times: number }[] = [
  { name: 'asterisks', unit: '*', times: 20_000 },
  { name: 'alternating emphasis', unit: '*a', times: 10_000 },
  { name: 'unclosed bold', unit: '**a', times: 7000 },
  { name: 'unclosed strikes', unit: '~~a', times: 7000 },
  { name: 'underscores', unit: '_a', times: 10_000 },
  { name: 'brackets', unit: '[', times: 20_000 },
  { name: 'unfinished links', unit: '[a](', times: 5000 },
  { name: 'long link words', unit: `[${'a'.repeat(400)}`, times: 50 },
  { name: 'angle brackets', unit: '<https://', times: 2000 },
  { name: 'backticks of every length', unit: '``a`', times: 5000 },
  { name: 'quotes', unit: '> ', times: 10_000 },
  { name: 'list markers', unit: '- ', times: 10_000 },
  { name: 'nested list lines', unit: '- a\n  ', times: 5000 },
  { name: 'lines', unit: 'a\n', times: 20_000 },
  { name: 'fences', unit: '```\n', times: 5000 },
  { name: 'table rows', unit: '| a | b |\n|---|---|\n', times: 2000 },
  { name: 'wide table', unit: '| a ', times: 5000 },
  { name: 'addresses', unit: 'https://', times: 3000 },
];
