import { describe, expect, it } from 'bun:test';

import { parseGithubLogLine } from '@visor/cli-shared/features/github/log-parser';

describe('parseGithubLogLine', () => {
  it('turns group markers into bold primary lines', () => {
    expect(parseGithubLogLine('2026-04-02T20:00:00Z ##[group]Install deps')).toMatchObject({
      text: 'Install deps',
      color: 'primary',
      bold: true,
    });
  });

  it('converts command markers into command-prefixed lines', () => {
    expect(parseGithubLogLine('##[command]npm test')).toMatchObject({
      text: '$ npm test',
      color: 'secondary',
    });
  });

  it.each([
    '\u001b[31mFAILED\u001b[0m plain',
    'unit\tTests\t2026-04-02T20:00:00Z ^[[31mFAILED^[[0m plain',
  ])('keeps the colors of %j out of its text', (raw) => {
    expect(parseGithubLogLine(raw)).toMatchObject({
      text: 'FAILED plain',
      content: '\u001b[31mFAILED\u001b[0m plain',
      color: 'error',
    });
  });

  it.each([
    ['Found 0 warnings and 0 errors.', 'muted'],
    ['12 passed, 0 failed', 'muted'],
    ['Found 3 warnings and 0 errors.', 'warn'],
    ['Found 10 errors.', 'error'],
  ])('colors %j by what went wrong', (raw, color) => {
    expect(parseGithubLogLine(raw)).toMatchObject({ color });
  });

  it('drops endgroup markers and empty lines', () => {
    expect(parseGithubLogLine('##[endgroup]')).toBeNull();
    expect(parseGithubLogLine('\u001b[0m')).toBeNull();
  });
});
