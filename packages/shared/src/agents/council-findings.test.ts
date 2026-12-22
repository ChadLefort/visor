import { describe, expect, it } from 'bun:test';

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

it('tones Critical as danger, Important as a warning and the rest muted', () => {
  for (const { severity, tone } of cases.tones) {
    expect<string>(severityTone(severity)).toBe(tone);
  }
});

it('asks to fix the ticked findings as the reviewer wrote them', () => {
  const { council, findings, message } = cases.fix;

  expect(fixMessage(council, findings)).toBe(message);
});
