import { createContext, use } from 'react';

import type { Ring } from '../chat/alerts/ring';
import type { ChatBackend } from '../chat/backend/client';
import type { CliConfig } from '../cli/config';
import type { UsageClient } from '../features/ai-usage/client';
import type { GithubClient } from '../features/github/client';
import type { ToolsClient } from '../features/tools/client';
import type { ManagedClient } from '../managed/client';
import type { SetupClient } from '../setup/client/client';
import type { AppearanceClient } from '../theme/appearance';
import type { AppDefinition } from './definition';
import type { View } from './view';

export type App = {
  definition: AppDefinition;
  initialView?: View;
  config: CliConfig;
  managed: ManagedClient;
  appearance: AppearanceClient;
  chats: ChatBackend;
  ring: Ring;
  github: GithubClient;
  tools: ToolsClient;
  usage: UsageClient;
  setup: SetupClient;
};

const AppContext = createContext<App | null>(null);

export const AppProvider = AppContext.Provider;

export const useApp = () => {
  const app = use(AppContext);

  if (!app) throw new Error('useApp() needs an AppProvider.');

  return app;
};

export const useAppConfig = () => useApp().config;
