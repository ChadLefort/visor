import { OutputText } from '@visor/cli-shared/page/Output';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';

import type { Run } from './useRuns';

export const outcomeRows = (
  path: string,
  { step, failure, notes = [] }: Partial<Run> = {},
): PageRow[] => [
  ...(step ? [{ id: `${path} step`, start: <Says text={VM_SETUP_WORDS[step]} /> }] : []),
  ...(failure
    ? [
        {
          id: `${path} failure`,
          start: <Says text={failure.message} failed />,
          inside: failure.tail.length ? <OutputText text={failure.tail.join('\n')} /> : undefined,
          opened: true,
        },
      ]
    : []),
  ...notes.map((note, index) => ({
    id: `${path} note ${index}`,
    start: <Says text={note} />,
  })),
];
