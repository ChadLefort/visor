import { createCliRenderer } from '@opentui/core';
import { createRoot } from '@opentui/react';
import type { ExitOptions } from '@visor/cli-shared/hooks/useExit';
import type { CliConfig } from '@visor/cli-shared/types/config';
import type { View } from '@visor/cli-shared/types/view';

import type { ManagedClient } from '../managed/client';
import { backendAppearance } from '../theme/appearance';
import { prefetchHome } from '../views/home/home-data';
import { AppShell } from './AppShell';
import type { AppDefinition } from './definition';

/** Runs the TUI until a view exits it. Resolves once the terminal is restored. */
export const renderApp = async (
  definition: AppDefinition,
  config: CliConfig,
  managed: ManagedClient,
  initialView?: View,
) => {
  const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse: true });
  const root = createRoot(renderer);
  // The splash greets the menu, not a view a command opens; Home starts reading behind it.
  const splash = !initialView && Boolean(process.stdout.isTTY);
  let exited = false;

  if (splash) prefetchHome(definition, managed);

  await new Promise<void>((resolve) => {
    const exit = async (options?: ExitOptions) => {
      if (exited) return;

      exited = true;
      process.off('SIGINT', onSigint);

      root.unmount();
      renderer.destroy();
      await renderer.closed;
      resolve();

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
        initialView={initialView}
        onExit={exit}
        splash={splash}
      />,
    );
  });
};
