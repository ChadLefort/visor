import { expect, test } from 'bun:test';

import { parseMarkdown } from './markdown';
import { MARKDOWN_CASES, MARKDOWN_STRESS } from './markdown-cases';
import { describeMarkdown } from './markdown.fixture';

test.each(MARKDOWN_CASES.map((each) => [each.name, each] as const))(
  'shows %s as the native frame does',
  (_, { source, shows }) => {
    expect(describeMarkdown(parseMarkdown(source))).toBe(shows);
  },
);

test.each(MARKDOWN_STRESS.map((each) => [each.name, each] as const))(
  'reads hostile %s quickly',
  (_, { unit, times }) => {
    const started = performance.now();

    expect(() => parseMarkdown(unit.repeat(times))).not.toThrow();
    expect(performance.now() - started).toBeLessThan(500);
  },
);
