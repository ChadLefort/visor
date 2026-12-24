import { expect, it } from 'bun:test';

import { quickly } from '../time/quickly.fixture';
import { richTextPlain } from './rich-text';

it('turns a Google invite into plain text with its breaks, lists and link addresses', () => {
  expect(
    richTextPlain(
      '<html-blob><p>Planning   sync</p>Bring notes<br><a href="https://meet.google.com/abc" onclick="steal()">Join with Google Meet</a>' +
        '<br><a href="https://docs.test/plan">https://docs.test/plan</a>' +
        '<ul><li>Intros</li><li><b>Plan</b> the week</li></ul><ol><li>First</li><li>Second</li></ol>' +
        '<script>steal()</script><style>p { color: red }</style>' +
        '<a href="javascript:alert(1)">Click me</a> <a href="data:text/html,hi">Data</a> ' +
        '<a href="/relative">Relative</a> <a href="mailto:sam@example.test">Email Sam</a></html-blob>',
      'html',
    ),
  ).toBe(
    [
      'Planning sync',
      'Bring notes',
      'Join with Google Meet (https://meet.google.com/abc)',
      'https://docs.test/plan',
      '- Intros',
      '- Plan the week',
      '',
      '1. First',
      '2. Second',
      'Click me Data Relative Email Sam (mailto:sam@example.test)',
    ].join('\n'),
  );
});

it('leaves a plain text description as it was written', () => {
  const text = 'Bring <b>notes</b>\n  and the agenda at https://docs.test/plan';

  expect(richTextPlain(text, 'text')).toBe(text);
  expect(richTextPlain('First line\nSecond line', 'html')).toBe('First line\nSecond line');
});

it('reads brackets that never close as text, however many there are', () => {
  const text = `1 > 0 ${'<a'.repeat(60_000)}`;

  expect(quickly(() => richTextPlain(text, 'html'))).toBe(text);
});
