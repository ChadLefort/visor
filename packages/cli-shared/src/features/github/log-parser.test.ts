import { describe, expect, it } from 'bun:test';

import { parseGithubLogLine } from '@visor/cli-shared/features/github/log-parser';

describe('parseGithubLogLine', () => {
  it('turns group markers into bold primary lines', () => {
    const line = parseGithubLogLine('2026-04-02T20:00:00Z ##[group]Install deps');

    expect(line).not.toBeNull();

    if (!line) return;

    expect(line.text).toBe('Install deps');
    expect(line.color).toBe('primary');
    expect(line.bold).toBe(true);
  });

  it('converts command markers into command-prefixed lines', () => {
    const line = parseGithubLogLine('##[command]npm test');

    expect(line).not.toBeNull();

    if (!line) return;

    expect(line.text).toBe('$ npm test');
    expect(line.color).toBe('secondary');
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

  it('drops endgroup markers and empty lines', () => {
    expect(parseGithubLogLine('##[endgroup]')).toBeNull();
    expect(parseGithubLogLine('\u001b[0m')).toBeNull();
  });
});
