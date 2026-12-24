import { expect, it } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ExtractSchema } from 'hono/types';

import type { ArchiveApp } from '~/server/archive/route';
import type { CalendarApp } from '~/server/calendar/route';
import type { DashboardApp } from '~/server/dashboard/route';
import type { DirectoriesApp } from '~/server/directories/route';
import type { GithubApp } from '~/server/github/route';
import type { InstalledToolsApp } from '~/server/integrations/installed-tools-route';
import type { JiraApp } from '~/server/jira/route';
import type { KeybindingsApp } from '~/server/keybindings/route';
import type { LinkApp } from '~/server/link/route';
import type { BackgroundApp } from '~/server/local-backend/background-route';
import type { LocalTasksApp } from '~/server/local-tasks/route';
import type { ModelsApp } from '~/server/models/route';
import type { NeedsApp } from '~/server/needs/route';
import type { NoticesApp } from '~/server/notices/route';
import type { PinsApp } from '~/server/pins/route';
import type { PlanningApp } from '~/server/planning/route';
import type { RepositoriesApp } from '~/server/repositories/route';
import type { SectionsApp } from '~/server/sections/route';
import type { SettingsApp } from '~/server/settings/route';
import type { CapabilitiesApp, SetupApp } from '~/server/setup/route';
import type { SharingApp } from '~/server/sharing/route';
import type { SitesApp } from '~/server/sites/route';
import type { TodosApp } from '~/server/todos/route';
import type { UploadsApp } from '~/server/uploads/route';
import type { VmsApp } from '~/server/vms/route';

import type { ConversationsApp } from './api';

type ServedApp =
  | ArchiveApp
  | BackgroundApp
  | CalendarApp
  | CapabilitiesApp
  | ConversationsApp
  | DashboardApp
  | DirectoriesApp
  | GithubApp
  | InstalledToolsApp
  | JiraApp
  | KeybindingsApp
  | LinkApp
  | LocalTasksApp
  | ModelsApp
  | NeedsApp
  | NoticesApp
  | PinsApp
  | PlanningApp
  | RepositoriesApp
  | SectionsApp
  | SettingsApp
  | SetupApp
  | SharingApp
  | SitesApp
  | TodosApp
  | UploadsApp
  | VmsApp;

type ServedPath = `/api${Extract<keyof ExtractSchema<ServedApp>, string>}`;

it('names only paths a route serves, which the type check compares', () => {
  const served = Object.values(API_PATHS satisfies Record<string, ServedPath>);

  expect(new Set(served).size).toBe(served.length);
});
