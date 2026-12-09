import { describe, expect, test } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';

import { attachClaudeArtifacts, extractClaudeArtifacts, linkedInReplies } from './extract';

const url = (id: string) => `https://claude.ai/artifact/${id}`;
const codeUrl = (id: string) => `https://claude.ai/code/artifact/${id}`;

describe('extractClaudeArtifacts', () => {
  test('reads titles and canonical links from direct, nested, and double-encoded JSON outputs', () => {
    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          url: url('Pegyn9nkfvQ1RM5TEmgawf'),
          title: 'Visor iOS design canvas',
          version: 2,
        }),
      ),
    ).toEqual([
      {
        id: 'Pegyn9nkfvQ1RM5TEmgawf',
        url: url('Pegyn9nkfvQ1RM5TEmgawf'),
        title: 'Visor iOS design canvas',
      },
    ]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          url: `${codeUrl('codeArt_9')}?v=1`,
          title: 'PR walkthrough',
        }),
      ),
    ).toEqual([{ id: 'codeArt_9', url: codeUrl('codeArt_9'), title: 'PR walkthrough' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Outer wrapper',
          artifacts: [{ title: 'Overview', url: url('aaa111') }, { url: url('bbb222') }],
        }),
      ),
    ).toEqual([
      { id: 'aaa111', url: url('aaa111'), title: 'Overview' },
      { id: 'bbb222', url: url('bbb222') },
    ]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Release board',
          links: { view: `${url('rel-1')}/?version=3` },
        }),
      ),
    ).toEqual([{ id: 'rel-1', url: url('rel-1'), title: 'Release board' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          result: JSON.stringify({
            title: 'From code mode',
            url: url('code_42'),
          }),
        }),
      ),
    ).toEqual([{ id: 'code_42', url: url('code_42'), title: 'From code mode' }]);

    expect(
      extractClaudeArtifacts(
        JSON.stringify({
          title: 'Fix login redirect',
          body: `Design: ${url('prose_1')}`,
        }),
      ),
    ).toEqual([{ id: 'prose_1', url: url('prose_1') }]);
  });

  test('reads titles from script stdout, formatted JSON blocks, markdown links, quoted text, and adjacent title lines', () => {
    expect(
      extractClaudeArtifacts(
        `Published:\n{\n  "title": "Design tokens",\n  "url": "${url('fmt_1')}"\n}\n`,
      ),
    ).toEqual([{ id: 'fmt_1', url: url('fmt_1'), title: 'Design tokens' }]);

    expect(
      extractClaudeArtifacts(
        `Log: {"step":1}\nPublished:\n{\n  "title": "After log JSON",\n  "url": "${url('fmt_2')}"\n}\n`,
      ),
    ).toEqual([{ id: 'fmt_2', url: url('fmt_2'), title: 'After log JSON' }]);

    expect(
      extractClaudeArtifacts(
        `First ${url('pre_1')}\nPublished:\n{\n  "title": "Second",\n  "url": "${codeUrl('post_2')}"\n}\n`,
      ),
    ).toEqual([
      { id: 'pre_1', url: url('pre_1') },
      { id: 'post_2', url: codeUrl('post_2'), title: 'Second' },
    ]);

    expect(
      extractClaudeArtifacts(
        `Building bundle...\nPublished: {"title":"Design tokens","url":"${url('MEM5dpiWzY46eBFfYLL9ZD')}"}\n`,
      ),
    ).toEqual([
      { id: 'MEM5dpiWzY46eBFfYLL9ZD', url: url('MEM5dpiWzY46eBFfYLL9ZD'), title: 'Design tokens' },
    ]);

    expect(
      extractClaudeArtifacts(
        `Open [Architecture map](${url('arch_1')}) or [${codeUrl('arch_2')}](${codeUrl('arch_2')}).`,
      ),
    ).toEqual([
      { id: 'arch_1', url: url('arch_1'), title: 'Architecture map' },
      { id: 'arch_2', url: codeUrl('arch_2') },
    ]);

    expect(extractClaudeArtifacts(`Updated artifact "Checkout flow" at ${url('chk-9')}.`)).toEqual([
      { id: 'chk-9', url: url('chk-9'), title: 'Checkout flow' },
    ]);

    expect(
      extractClaudeArtifacts(`{\n  title: 'Sprint metrics',\n  url: '${url('spr_7')}',\n}`),
    ).toEqual([{ id: 'spr_7', url: url('spr_7'), title: 'Sprint metrics' }]);

    expect(
      extractClaudeArtifacts(`**Title:** Incident timeline\n**URL:** ${codeUrl('inc-3')}`),
    ).toEqual([{ id: 'inc-3', url: codeUrl('inc-3'), title: 'Incident timeline' }]);
  });

  test('falls back to a single-artifact tool input title without leaking across multiple links', () => {
    expect(extractClaudeArtifacts(url('solo1'), { title: 'Solo page' })).toEqual([
      { id: 'solo1', url: url('solo1'), title: 'Solo page' },
    ]);

    expect(
      extractClaudeArtifacts(`${url('first1')}\n${url('second2')}`, { title: 'Should not leak' }),
    ).toEqual([
      { id: 'first1', url: url('first1') },
      { id: 'second2', url: url('second2') },
    ]);
  });

  test('ignores placeholders, other hosts, subpaths, and unrelated prose quotes', () => {
    expect(
      extractClaudeArtifacts(
        [
          'https://claude.ai/artifact/<id>',
          'https://claude.ai/code/artifact/<id>',
          'https://notclaude.ai/artifact/fake1',
          'http://claude.ai/artifact/insecure1',
          'https://claude.ai/artifact/abc123/files',
          'https://claude.ai/other/artifact/abc123',
          `He said "hello" ${url('real1')}.`,
        ].join('\n'),
      ),
    ).toEqual([{ id: 'real1', url: url('real1') }]);
  });

  test('prefers persisted known artifacts so earlier transcript pages show the latest title', () => {
    const messages: Message[] = [
      {
        id: 'r1',
        role: 'tool',
        toolName: 'claude_artifact',
        toolCallId: 'c1',
        toolPhase: 'result',
        text: JSON.stringify([
          { type: 'text', text: `Published Claude artifact "Draft v1" at ${codeUrl('art-1')}.` },
        ]),
      },
      {
        id: 'r2',
        role: 'tool',
        toolName: 'read',
        toolCallId: 'c2',
        toolPhase: 'result',
        text: JSON.stringify([{ type: 'text', text: url('ignored') }]),
      },
    ];

    const known = [{ id: 'art-1', title: 'Final v2', url: codeUrl('art-1') }];
    const result = attachClaudeArtifacts(messages, known);

    expect(result.artifacts).toEqual(known);
    expect(result.messages[0]?.artifacts).toEqual(known);
    expect(result.messages[1]?.artifacts).toBeUndefined();
  });

  test('shows only artifacts the agent linked in a reply, not ones its tools only read', () => {
    const guide = [
      "{ type: { slug: '5f0c1e2a-7d3b-4c9e-8a61-2b4d6f8e0a13', tier: 'core', title: 'Design',",
      `  url: '${url('TypeDesignPage0000000001')}' },`,
      `  _notes: ['read it from the Design type: {action:"read",url:"${codeUrl('5f0c1e2a-7d3b-4c9e-8a61-2b4d6f8e0a13')}",path:"reference/shaders.md"}'] }`,
    ].join('\n');

    const published = `{ title: 'Phone screen', url: '${url('Published0000000000001')}', version: '1-a' }`;

    const messages: Message[] = [
      {
        id: 'g',
        role: 'tool',
        toolName: 'Poll',
        toolCallId: 'p1',
        toolPhase: 'result',
        text: guide,
      },
      {
        id: 'p',
        role: 'tool',
        toolName: 'Poll',
        toolCallId: 'p2',
        toolPhase: 'result',
        text: published,
      },
      {
        id: 'a',
        role: 'assistant',
        text: `Here's the prototype: ${url('Published0000000000001')}`,
      },
    ];

    const result = attachClaudeArtifacts(messages, [], linkedInReplies(messages));

    expect(result.artifacts.map(({ id }) => id)).toEqual(['Published0000000000001']);
    expect(result.messages[0]?.artifacts).toBeUndefined();
    expect(result.messages[1]?.artifacts?.map(({ title }) => title)).toEqual(['Phone screen']);
  });
});
