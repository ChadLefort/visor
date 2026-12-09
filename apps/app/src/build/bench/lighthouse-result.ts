import { objectKeys } from '@visor/shared/object-keys';
import * as z from 'zod/mini';

import { measured, median } from './metrics';
import type { Metric } from './metrics';

export const CATEGORIES = {
  performance: 'performance',
  accessibility: 'accessibility',
  'best-practices': 'best practices',
} as const;

const TIMINGS = {
  'first-contentful-paint': ['lighthouse timing', 'fcp'],
  'largest-contentful-paint': ['lighthouse timing', 'lcp'],
  'speed-index': ['lighthouse timing', 'speed index'],
  interactive: ['lighthouse timing', 'tti'],
  'total-blocking-time': ['lighthouse blocking', 'tbt'],
  'cumulative-layout-shift': ['shift', 'cls'],
} as const;

const CategorySchema = z.object({
  score: z.nullable(z.number()),
  auditRefs: z.array(z.object({ id: z.string(), weight: z.number() })),
});

export const LighthouseResultSchema = z.object({
  finalDisplayedUrl: z.string(),
  runtimeError: z.optional(z.object({ code: z.string(), message: z.string() })),
  categories: z.object({
    performance: CategorySchema,
    accessibility: CategorySchema,
    'best-practices': CategorySchema,
  }),
  audits: z.record(
    z.string(),
    z.object({
      title: z.string(),
      score: z.nullable(z.number()),
      numericValue: z.optional(z.number()),
    }),
  ),
});

export type LighthouseResult = z.infer<typeof LighthouseResultSchema>;

export const lighthouseMetrics = (label: string, results: LighthouseResult[]): Metric[] => {
  const categoryScore = (category: keyof typeof CATEGORIES) =>
    median(
      results.map(({ categories }) => {
        const { score } = categories[category];

        if (score === null) throw new Error(`Lighthouse gave ${label} no ${category} score.`);

        return score;
      }),
    );

  const auditValue = (id: keyof typeof TIMINGS) =>
    median(
      results.map(({ audits }) => {
        const value = audits[id]?.numericValue;

        if (value === undefined) throw new Error(`Lighthouse gave ${label} no ${id}.`);

        return value;
      }),
    );

  return [
    ...objectKeys(CATEGORIES).map((category) =>
      measured(
        'lighthouse score',
        `lighthouse: ${label} ${CATEGORIES[category]}`,
        categoryScore(category),
      ),
    ),
    ...objectKeys(TIMINGS).map((id) => {
      const [kind, name] = TIMINGS[id];

      return measured(kind, `lighthouse: ${label} ${name}`, auditValue(id));
    }),
  ];
};

export const failingAudits = ({ categories, audits }: LighthouseResult) =>
  [categories.accessibility, categories['best-practices']].flatMap(({ auditRefs }) =>
    auditRefs.flatMap(({ id, weight }) => {
      const audit = audits[id];

      return audit !== undefined && audit.score !== null && audit.score < 1 && weight > 0
        ? [`${id} (${audit.title})`]
        : [];
    }),
  );
