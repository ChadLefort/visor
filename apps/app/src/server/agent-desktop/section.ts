import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { defineExtension, section } from '@earendil-works/pi-durable';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { readOwnedItem } from '~/server/workflow/documents';
import { keepsToWorktree } from '~/server/workflow/guard';

const AGENT_DESKTOP =
  '`agent-desktop` on your PATH sees and uses other Mac apps. Before first use, run `agent-desktop skills get desktop` and follow it over any installed agent-desktop skill, which may be older. The owner may allow only some apps, so if it says permission is denied, name the app with `--app` before asking them for access. Web pages go through the screen tool. Never type a password with it.';

export const createAgentDesktopExtension = (bundledTools: string | undefined) => {
  const bundled =
    bundledTools !== undefined &&
    existsSync(join(bundledTools, DESKTOP_RUNTIME.helpers.agentDesktop));

  return defineExtension({
    name: 'durable.agent-desktop',
    sections: [
      section('agent-desktop', async ({ agent, read, conversationId }, context) => {
        if (!bundled || !agent.tools.some(({ name }) => name === TOOL_NAMES.bash)) return undefined;

        const { item } = await readOwnedItem(read, conversationId, context);

        return item && !item.sandboxed && !keepsToWorktree(item) ? AGENT_DESKTOP : undefined;
      }),
    ],
  });
};
