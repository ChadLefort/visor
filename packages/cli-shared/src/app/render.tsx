import { createCliRenderer } from '@opentui/core';
import { createRoot } from '@opentui/react';
import type { View } from '@visor/cli-shared/app/view';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import type { ExitOptions } from '@visor/cli-shared/hooks/useExit';

import { terminalRing } from '../chat/alerts/ring';
import { createChatBackend } from '../chat/backend/client';
import { durableSignIn } from '../chat/backend/session';
import { usageClient } from '../features/ai-usage/client';
import { githubClient } from '../features/github/client';
import { toolsClient } from '../features/tools/client';
import type { ManagedClient } from '../managed/client';
import { setupClient } from '../setup/client/client';
import { backendAppearance } from '../theme/appearance';
import { AppShell } from './AppShell';
import type { AppDefinition } from './definition';

export const renderApp = async (
  definition: AppDefinition,
  config: CliConfig,
  managed: ManagedClient,
  initialView?: View,
) => {
  const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse: true });
  const root = createRoot(renderer);
  let exited = false;

  return new Promise<ExitOptions['run']>((resolve) => {
    const exit = async (options?: ExitOptions) => {
      if (exited) return;

      exited = true;
      process.off('SIGINT', onSigint);

      root.unmount();
      renderer.destroy();
      await renderer.closed;
      resolve(options?.run);

      if (options?.force) process.exit(0);
    };

    const onSigint = () => void exit({ force: true });

    process.once('SIGINT', onSigint);
    root.render(
      <AppShell
        definition={definition}
        config={config}
        managed={managed}
        appearance={backendAppearance()}
        chats={createChatBackend(durableSignIn)}
        ring={terminalRing({
          write: (text) => process.stdout.write(text),
          notify: (message, title) => renderer.triggerNotification(message, title),
        })}
        github={githubClient}
        tools={toolsClient}
        usage={usageClient}
        setup={setupClient}
        initialView={initialView}
        onExit={exit}
      />,
    );
  });
};
