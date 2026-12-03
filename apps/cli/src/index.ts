import { runVisor } from '@visor/cli-shared/cli/visor';
import { rootEnvFiles } from '@visor/cli-shared/features/env-tools/env-files';

import { version } from '../package.json';
import { loadConfig } from './config';

await runVisor({
  id: 'default',
  name: 'Visor',
  version,
  definition: async () => (await import('./definition')).definition,
  loadConfig,
  status: (_config, root) => ({ agentDirs: [], envFiles: rootEnvFiles(root) }),
  commands: async () => ({ licenses: (await import('./licenses/licenses')).licensesCommand }),
  providers: {
    generic: async () =>
      (await import('@visor/cli-shared/managed/generic-provider')).genericProvider,
  },
});
