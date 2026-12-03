import { describe, expect, it } from 'bun:test';

import { replaceGithubEmojis } from '@visor/cli-shared/features/github/github-emoji';
import { icons } from '@visor/cli-shared/theme/icons';

describe('replaceGithubEmojis', () => {
  it('replaces :white_check_mark: with the success nerd icon', () => {
    expect(replaceGithubEmojis(':white_check_mark: passing')).toBe(`${icons.success} passing`);
  });

  it('leaves unknown shortcodes alone', () => {
    expect(replaceGithubEmojis('custom :totally_made_up: tag')).toBe(
      'custom :totally_made_up: tag',
    );
  });

  it('does not touch numeric time/ratio sequences', () => {
    expect(replaceGithubEmojis('started at 12:30:15')).toBe('started at 12:30:15');
    expect(replaceGithubEmojis('ratio 1:2:3')).toBe('ratio 1:2:3');
  });

  it('replaces multiple shortcodes on the same line', () => {
    expect(replaceGithubEmojis(':white_check_mark: :x: :warning:')).toBe(
      `${icons.success} ${icons.error} ${icons.warning}`,
    );
  });

  it('handles shortcodes adjacent to punctuation', () => {
    expect(replaceGithubEmojis('Result::white_check_mark:.')).toBe(`Result:${icons.success}.`);
  });
});
