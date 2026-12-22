import { expect, test } from 'bun:test';

import { CouncilLineupSchema } from '@visor/shared/agents/council';

import { councilSummary } from './council-summary';
import cases from './council-summary.fixtures.json';

test.each(cases)('$name', ({ scope, lineup, summary }) => {
  const look = lineup && { lineup: CouncilLineupSchema.parse(lineup) };

  expect(councilSummary(scope === 'project' ? 'project' : 'global', look)).toBe(summary);
});
