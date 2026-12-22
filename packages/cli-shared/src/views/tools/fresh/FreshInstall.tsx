import { basename } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import type { FreshProgress } from '@visor/cli-shared/features/env-tools/fresh';
import { Ask } from '@visor/cli-shared/popup/Ask';
import type { Result } from '@visor/cli-shared/result';

import { useStartJob } from '../job/job';

const DOING: Record<FreshProgress['step'], string> = {
  locking: 'Checking that nothing runs here',
  'resetting-nx': 'Clearing the Nx cache',
  cleaning: 'Deleting old files',
  installing: 'Installing',
};

export const FreshInstall = () => {
  const { definition, tools } = useApp();
  const start = useStartJob();
  const folder = process.cwd();

  const install = () =>
    start({
      label: 'Fresh install',
      doing: DOING.locking,
      work: async (report): Promise<Result> => {
        const result = await tools.fresh(folder, {
          maintenance: await definition.maintenance?.(folder),
          onProgress: ({ step, log }) => report(DOING[step], log),
        });

        return result.ok ? { ok: true, data: undefined } : result;
      },
    });

  return (
    <Ask
      title="Install everything again?"
      body={`In ${basename(folder)}, this deletes node_modules, every node_modules and out-tsc folder in packages and apps, and the Nx cache if there is one. Then it installs everything again.`}
      yes="Delete and install"
      danger
      onYes={() => void install()}
    />
  );
};
