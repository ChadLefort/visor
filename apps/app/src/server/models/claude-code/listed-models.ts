import { getLogger } from '@logtape/logtape';
import { VM_PROVIDER } from '@visor/shared/vms/vm-models';

import { memoPromise } from '~/server/cache/promises';
import type { ApplicationModelState } from '~/server/models/application-models';
import { GivenModelsSchema, keepGivenModels } from '~/server/models/given-models';

const logger = getLogger(['visor', 'models', 'claude-code']);

const REUSE_MS = 60_000;

const askClaude = async () => {
  const [{ discoverClaudeModels }, { modelFromDiscovery }, { claudeCodeEnv }] = await Promise.all([
    import('@earendil-works/pi-claude-code/src/claude-cli.ts'),
    import('@earendil-works/pi-claude-code/src/model-catalog.ts'),
    import('@earendil-works/pi-claude-code/src/provider.ts'),
  ]);

  const listed = await discoverClaudeModels(claudeCodeEnv());

  return GivenModelsSchema.parse({ models: listed.map(modelFromDiscovery) });
};

// oxlint-disable-next-line visor/comments -- where pi-claude-code's own list comes from
// pi-claude-code's own list is only as new as its release, so a signed-in Claude Code is asked too.
export const createClaudeModels = ({
  whenLoaded,
  runtimeModels,
  reload,
}: Pick<ApplicationModelState, 'whenLoaded' | 'runtimeModels' | 'reload'>) => {
  const list = memoPromise(
    async () => {
      try {
        if (await keepGivenModels(await askClaude())) await reload();
      } catch (error) {
        logger.warning(
          "Claude Code couldn't list its models, so Visor keeps the last ones: {error}",
          {
            error,
          },
        );
      }
    },
    { ttlMs: REUSE_MS },
  );

  return async () => {
    await whenLoaded();

    if (await runtimeModels.checkAuth(VM_PROVIDER).catch(() => undefined)) await list();
  };
};
