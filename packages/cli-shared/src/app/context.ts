import { createContext, use } from 'react';

import type { Ring } from '../chat/alerts/ring';
import type { ChatBackend } from '../chat/backend/client';
import type { CliConfig } from '../cli/config';
import type { ManagedClient } from '../managed/client';
import type { AppearanceClient } from '../theme/appearance';
import type { AppDefinition } from './definition';

type App = {
  definition: AppDefinition;
  config: CliConfig;
  managed: ManagedClient;
  appearance: AppearanceClient;
  chats: ChatBackend;
  ring: Ring;
};

const AppContext = createContext<App | null>(null);

export const AppProvider = AppContext.Provider;

export const useApp = () => {
  const app = use(AppContext);

  if (!app) throw new Error('useApp() needs an AppProvider.');

  return app;
};

export const useAppConfig = () => useApp().config;
