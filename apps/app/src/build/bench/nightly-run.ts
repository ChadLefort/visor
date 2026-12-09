import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { root } from './build';
import { BASELINE, runBench } from './cli';
import { DEFAULT_HISTORY } from './history';
import { formatNightly } from './nightly-report';

export const runNightly = async (args: string[]) => {
  const { values } = parseArgs({
    args,
    options: {
      baseline: { type: 'string', default: BASELINE },
      history: { type: 'string', default: DEFAULT_HISTORY },
    },
  });

  const baseline = resolve(values.baseline);
  const history = resolve(values.history);

  const outcome = await runBench(
    ['--compare', '--baseline', baseline, '--record', '--history', history],
    true,
  );

  return formatNightly(outcome, history, baseline, root);
};
