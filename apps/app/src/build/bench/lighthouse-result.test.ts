import { expect, it } from 'bun:test';

import { failingAudits, lighthouseMetrics } from './lighthouse-result';
import type { LighthouseResult } from './lighthouse-result';

const category = (score: number | null, ids: string[] = []) => ({
  score,
  auditRefs: ids.map((id) => ({ id, weight: id === 'informative' ? 0 : 1 })),
});

const run = (performance: number, lcp: number): LighthouseResult => ({
  finalDisplayedUrl: 'http://127.0.0.1/todos',
  categories: {
    performance: category(performance),
    accessibility: category(1, ['color-contrast', 'label', 'informative']),
    'best-practices': category(0.96, ['errors-in-console']),
  },
  audits: {
    'color-contrast': { title: 'Contrast', score: 0 },
    label: { title: 'Labels', score: 1 },
    informative: { title: 'Informative', score: 0 },
    'errors-in-console': { title: 'Console errors', score: 0 },
    'first-contentful-paint': { title: 'FCP', score: 1, numericValue: 400 },
    'largest-contentful-paint': { title: 'LCP', score: 1, numericValue: lcp },
    'speed-index': { title: 'SI', score: 1, numericValue: 1400 },
    interactive: { title: 'TTI', score: 1, numericValue: 2800 },
    'total-blocking-time': { title: 'TBT', score: 1, numericValue: 20 },
    'cumulative-layout-shift': { title: 'CLS', score: 1, numericValue: 0.02 },
  },
});

it('records the median of each score and metric across runs', () => {
  const metrics = lighthouseMetrics('/todos phone', [
    run(0.6, 3000),
    run(0.9, 9000),
    run(0.7, 4000),
  ]);

  const byName = new Map(metrics.map((metric) => [metric.name, metric]));

  expect(byName.get('lighthouse: /todos phone performance')).toMatchObject({
    value: 0.7,
    unit: 'score',
  });
  expect(byName.get('lighthouse: /todos phone lcp')).toMatchObject({ value: 4000, unit: 'ms' });
  expect(byName.get('lighthouse: /todos phone best practices')?.value).toBe(0.96);
  expect(byName.get('lighthouse: /todos phone cls')?.value).toBe(0.02);
  expect(byName.has('lighthouse: /todos phone tbt')).toBe(true);
});

it('fails a run without a category score or metric', () => {
  const scoreless = run(0.9, 3000);

  scoreless.categories.performance.score = null;
  expect(() => lighthouseMetrics('/ desktop', [scoreless])).toThrow('no performance score');

  const { interactive: _interactive, ...audits } = run(0.9, 3000).audits;

  expect(() => lighthouseMetrics('/ desktop', [{ ...run(0.9, 3000), audits }])).toThrow(
    'no interactive',
  );
});

it('lists the scored accessibility and best-practices audits a page fails', () => {
  expect(failingAudits(run(0.9, 3000))).toEqual([
    'color-contrast (Contrast)',
    'errors-in-console (Console errors)',
  ]);
});
