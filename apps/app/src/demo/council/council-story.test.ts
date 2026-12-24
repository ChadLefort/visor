import { expect, it } from 'bun:test';

import { fixMessage, parseReport, reportFindings } from '@visor/shared/agents/council-findings';

import { councilOf, parsePrompt } from '~/server/council/catalog';

import { COUNCIL_STORY } from './council-story';

const { files } = COUNCIL_STORY;

const answer = (owner: string[], results: number) =>
  COUNCIL_STORY.reply({ owner, results, messages: [] });

const said = (reply: ReturnType<typeof answer>) =>
  (reply?.content ?? [])
    .map((block) => (typeof block !== 'string' && block.type === 'text' ? block.text : ''))
    .join('');

it('has two models work alone and a third check them', () => {
  const parsed = parsePrompt(files['.visor/councils/second-look.md'] ?? '');

  if (parsed.kind === 'other') throw new Error('It reads as no council.');

  const { lineup } = councilOf('second-look', parsed, undefined);

  expect(lineup?.workers.map(({ model }) => model?.modelId)).toEqual([
    'claude-opus-5-6',
    'gpt-6.3-astra',
  ]);
  expect(lineup?.reviewers.map(({ model }) => model?.modelId)).toEqual(['claude-sonnet-5-6']);
});

it('ends in one finding about the line it names, and fixes it when asked', () => {
  const report = said(answer(['[Review boundaries]'], 1));
  const findings = reportFindings(parseReport(report));
  const lines = files['src/chambers.ts'].split('\n');

  expect(findings.map(({ path }) => path)).toEqual(['src/chambers.ts:15']);
  expect(lines[14]).toContain('a.id.localeCompare(b.id);');

  const fix = answer(['Check it. @council:second-look', fixMessage('second-look', findings)], 0);

  expect(fix?.content).toContainEqual(
    expect.objectContaining({
      name: 'edit',
      arguments: expect.objectContaining({ path: 'src/chambers.ts' }),
    }),
  );
});
