import { createContext, use } from 'react';

import type { ManagedClient } from '../managed/client';
import type { AppearanceClient } from '../theme/appearance';
import type { CliConfig } from '../types/config';
import type { AppDefinition } from './definition';

type App = {
  definition: AppDefinition;
  config: CliConfig;
  /** The managed commands, for dev containers and Home's worktrees. */
  managed: ManagedClient;
  /** The owner's theme in Visor, which the theme picker saves through; absent in tests. */
  appearance?: AppearanceClient;
};

const AppContext = createContext<App | null>(null);

export const AppProvider = AppContext.Provider;

export const useApp = () => {
  const app = use(AppContext);

  if (!app) throw new Error('useApp() needs an AppProvider.');

  return app;
};

/** The config of the running CLI; each CLI narrows it to its own type. */
export const useAppConfig = <Config extends CliConfig = CliConfig>() => useApp().config as Config;
