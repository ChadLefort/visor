import type { SettingsValues } from '@visor/shared/settings/settings';

import type { Application } from '~/server/runtime/application';

import type { DemoCard } from '../jira/issues';
import type { HandOffReport, Machine } from '../linked';
import type { ProviderModels } from '../models';
import type { ChatReply } from '../replies/replies';
import type { PlayCommand } from '../sealed';

export type Files = Record<string, string | Uint8Array>;

export type Story = {
  files?: Files;
  projects?: Record<string, Files>;
  cards?: readonly DemoCard[];
  settings?: Partial<SettingsValues>;
  models?: readonly ProviderModels[];
  machines?: readonly Machine[];
  reports?: readonly HandOffReport[];
  reply?: ChatReply;
  play?: (app: () => Application) => PlayCommand;
  runs?: (key: string) => boolean;
  seed?: (app: Application, repository: string) => Promise<unknown>;
  settle?: (app: Application, repository: string) => Promise<unknown>;
};
