import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';

import type { Run } from './useRuns';
import { FailureOutput } from './WorktreeLines';

export const outcomeRows = (
  path: string,
  { failure, notes = [] }: Partial<Run> = {},
): PageRow[] => [
  ...(failure
    ? [
        {
          id: `${path} failure`,
          start: <Says text={failure.message} failed />,
          inside:
            failure.tail.length || failure.log ? <FailureOutput failure={failure} /> : undefined,
          opened: true,
        },
      ]
    : []),
  ...notes.map((note, index) => ({
    id: `${path} note ${index}`,
    start: <Says text={note} />,
  })),
];
