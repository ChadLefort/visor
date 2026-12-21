import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { root } from './build';
import { BASELINE, MAC_BASELINE, runBench } from './cli';
import { DEFAULT_HISTORY } from './history';
import { formatNightly } from './nightly-report';

export const runNightly = async (args: string[]) => {
  const { values } = parseArgs({
    args,
    options: {
      only: { type: 'string' },
      baseline: { type: 'string' },
      history: { type: 'string', default: DEFAULT_HISTORY },
    },
  });

  const mac = values.only === 'mac';
  const baseline = resolve(values.baseline ?? (mac ? MAC_BASELINE : BASELINE));
  const history = resolve(values.history);

  const outcome = await runBench(
    [
      ...(values.only ? ['--only', values.only] : []),
      '--compare',
      '--baseline',
      baseline,
      '--record',
      '--history',
      history,
    ],
    true,
  );

  return formatNightly(outcome, history, baseline, root);
};
