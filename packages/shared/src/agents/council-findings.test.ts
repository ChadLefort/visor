import { describe, expect, it } from 'bun:test';

import { quickly } from '../time/quickly.fixture';
import { fixMessage, parseReport, severityTone } from './council-findings';
import cases from './council-findings.fixtures.json';

describe('parseReport', () => {
  for (const { name, text, blocks } of cases.reports) {
    it(name, () => {
      const read: unknown = parseReport(text);

      expect(read).toEqual(blocks);
    });
  }
});

it.each([
  ['a gap before its last word', (gap: string) => `Gone${gap}now`, 75_000],
  ['a gap after its source', (gap: string) => `Gone (Source: Worker 1)${gap}now`, 24_000],
  ['a source that never closes', (gap: string) => `Gone (Source:${gap}now`, 32_000],
])('reads a finding with %s as text, however long the gap', (_name, body, length) => {
  const text = body(' '.repeat(length));

  expect(quickly(() => parseReport(`- **Low** ${text}`))).toEqual([
    { kind: 'findings', at: 0, findings: [{ index: 0, severity: 'Low', text }] },
  ]);
});

it('tones Critical as danger, Important as a warning and the rest muted', () => {
  for (const { severity, tone } of cases.tones) {
    expect<string>(severityTone(severity)).toBe(tone);
  }
});

it('asks to fix the ticked findings as the reviewer wrote them', () => {
  const { council, findings, message } = cases.fix;

  expect(fixMessage(council, findings)).toBe(message);
});
