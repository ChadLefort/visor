import { describe, expect, test } from 'bun:test';

import { extractClaudeArtifacts } from './claude-artifacts';

describe('extractClaudeArtifacts', () => {
  test('reads titles and canonical links from direct, nested, and double-encoded JSON outputs', () => {
    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          url: 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf',
          title: 'Visor iOS design canvas',
          version: 2,
        }),
      ),
    ).toEqual([{ id: 'Pegyn9nkfvQ1RM5TEmgawf', title: 'Visor iOS design canvas' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Outer wrapper',
          artifacts: [
            { title: 'Overview', url: 'https://claude.ai/artifact/aaa111' },
            { url: 'https://claude.ai/artifact/bbb222' },
          ],
        }),
      ),
    ).toEqual([{ id: 'aaa111', title: 'Overview' }, { id: 'bbb222' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Release board',
          links: { view: 'https://claude.ai/artifact/rel-1/?version=3' },
        }),
      ),
    ).toEqual([{ id: 'rel-1', title: 'Release board' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          result: JSON.stringify({
            title: 'From code mode',
            url: 'https://claude.ai/artifact/code_42',
          }),
        }),
      ),
    ).toEqual([{ id: 'code_42', title: 'From code mode' }]);
    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Fix login redirect',
          body: 'Design: https://claude.ai/artifact/prose_1',
        }),
      ),
    ).toEqual([{ id: 'prose_1' }]);
  });

  test('reads titles from script stdout, formatted JSON blocks, markdown links, quoted text, and adjacent title lines', () => {
    expect(
      extractClaudeArtifacts(
        'Published:\n{\n  "title": "Design tokens",\n  "url": "https://claude.ai/artifact/fmt_1"\n}\n',
      ),
    ).toEqual([{ id: 'fmt_1', title: 'Design tokens' }]);

    expect(
      extractClaudeArtifacts(
        'Log: {"step":1}\nPublished:\n{\n  "title": "After log JSON",\n  "url": "https://claude.ai/artifact/fmt_2"\n}\n',
      ),
    ).toEqual([{ id: 'fmt_2', title: 'After log JSON' }]);

    expect(
      extractClaudeArtifacts(
        'First https://claude.ai/artifact/pre_1\nPublished:\n{\n  "title": "Second",\n  "url": "https://claude.ai/artifact/post_2"\n}\n',
      ),
    ).toEqual([{ id: 'pre_1' }, { id: 'post_2', title: 'Second' }]);

    expect(
      extractClaudeArtifacts(
        'Building bundle...\nPublished: {"title":"Design tokens","url":"https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD"}\n',
      ),
    ).toEqual([{ id: 'MEM5dpiWzY46eBFfYLL9ZD', title: 'Design tokens' }]);

    expect(
      extractClaudeArtifacts(
        'Open [Architecture map](https://claude.ai/artifact/arch_1) or [https://claude.ai/artifact/arch_2](https://claude.ai/artifact/arch_2).',
      ),
    ).toEqual([{ id: 'arch_1', title: 'Architecture map' }, { id: 'arch_2' }]);

    expect(
      extractClaudeArtifacts(
        'Updated artifact "Checkout flow" at https://claude.ai/artifact/chk-9.',
      ),
    ).toEqual([{ id: 'chk-9', title: 'Checkout flow' }]);

    expect(
      extractClaudeArtifacts(
        "{\n  title: 'Sprint metrics',\n  url: 'https://claude.ai/artifact/spr_7',\n}",
      ),
    ).toEqual([{ id: 'spr_7', title: 'Sprint metrics' }]);

    expect(
      extractClaudeArtifacts(
        '**Title:** Incident timeline\n**URL:** https://claude.ai/artifact/inc-3',
      ),
    ).toEqual([{ id: 'inc-3', title: 'Incident timeline' }]);
  });

  test('falls back to a single-artifact tool input title without leaking across multiple links', () => {
    expect(
      extractClaudeArtifacts('https://claude.ai/artifact/solo1', { title: 'Solo page' }),
    ).toEqual([{ id: 'solo1', title: 'Solo page' }]);

    expect(
      extractClaudeArtifacts(
        'https://claude.ai/artifact/first1\nhttps://claude.ai/artifact/second2',
        { title: 'Should not leak' },
      ),
    ).toEqual([{ id: 'first1' }, { id: 'second2' }]);
  });

  test('ignores placeholders, other hosts, subpaths, and unrelated prose quotes', () => {
    expect(
      extractClaudeArtifacts(
        [
          'https://claude.ai/artifact/<id>',
          'https://notclaude.ai/artifact/fake1',
          'http://claude.ai/artifact/insecure1',
          'https://claude.ai/artifact/abc123/files',
          'He said "hello" https://claude.ai/artifact/real1.',
        ].join('\n'),
      ),
    ).toEqual([{ id: 'real1' }]);
  });
});
