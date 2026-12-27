import { homeSection, sharedSections } from '@visor/cli-shared/app/sections';
import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { fixtureBackend } from '@visor/cli-shared/chat/backend/backend.fixture';
import { dashboardFixture } from '@visor/cli-shared/chat/backend/conversation.fixture';
import { useThemeStore } from '@visor/cli-shared/theme/appearance';
import type { AppearanceClient } from '@visor/cli-shared/theme/appearance';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { ModelLoginStatus } from '@visor/shared/setup/setup';

import type { SetupClient } from '../client/client';
import { setupFixture } from '../client/client.fixture';

const OWNER = { id: 'owner', username: 'chell', name: 'chell' };

const project = (path: string) => ({ path, name: path.split('/').at(-1) ?? path });

type Projects = ReturnType<typeof project>[];

const SKILLS = ['merge-conflict', 'pr-babysit'].map((name) => ({
  name,
  description: `About ${name}.`,
  installed: false,
}));

type SetupOptions = {
  settings?: object;
  projects?: string[];
  logins?: ModelLoginStatus;
  setup?: Partial<SetupClient>;
  answers?: Record<string, unknown>;
  width?: number;
  height?: number;
};

export const openSetup = async (given: SetupOptions = {}) => {
  let settings: Record<string, unknown> = {
    setupComplete: false,
    setupRerun: false,
    jiraBoard: DEFAULT_JIRA_BOARD,
    jiraEnabled: false,
    ...given.settings,
  };

  let owner = OWNER;
  let hasPassword = false;
  let projects: Projects = (given.projects ?? []).map(project);
  let skills = SKILLS;
  let appearance: Appearance = DEFAULT_APPEARANCE;

  const lastSent = <T>() => backend.sent.at(-1)?.body as T;

  const showProjects = (next: Projects) => {
    projects = next;
    backend.show('/api/events', dashboardFixture({ chats: [], projects }));
  };

  const backend = fixtureBackend({
    [API_PATHS.settings]: () => ({ revision: 1, settings }),
    [`PUT ${API_PATHS.settings}`]: () => {
      settings = lastSent<{ settings: typeof settings }>().settings;

      return { ok: true };
    },
    [AUTH_ENDPOINTS.session]: () => ({ authenticated: true, requiresAuth: false, owner }),
    [`POST ${AUTH_ENDPOINTS.profile}`]: () => {
      owner = { ...owner, ...lastSent<{ name: string }>() };

      return { owner };
    },
    [AUTH_ENDPOINTS.metadata]: () => ({
      passwordConfigured: hasPassword,
      localTrust: 'enabled',
      authSource: 'trusted-local',
    }),
    [`POST ${AUTH_ENDPOINTS.password}`]: () => {
      hasPassword = true;

      return { ok: true };
    },
    [API_PATHS.setupModels]: given.logins ?? { providers: [], models: [] },
    [API_PATHS.setupTools]: [
      { tool: 'git', installed: true, version: 'git version 3.0.0' },
      { tool: 'gh', installed: true, signedIn: false, fix: 'gh auth login --web' },
      { tool: 'jira', installed: false, fix: 'brew install jira-cli' },
    ],
    [`POST ${API_PATHS.projects}`]: () => {
      showProjects([...projects, ...lastSent<{ paths: string[] }>().paths.map(project)]);

      return projects;
    },
    [API_PATHS.jiraConnection]: { connected: false },
    [API_PATHS.setupSkills]: () => ({ folder: '~/.agents/skills', skills }),
    [`POST ${API_PATHS.installSkills}`]: () => {
      const { names } = lastSent<{ names: string[] }>();

      skills = skills.map((skill) => ({
        ...skill,
        installed: skill.installed || names.includes(skill.name),
      }));

      return { folder: '~/.agents/skills', skills };
    },
    [API_PATHS.background]: { available: false, enabled: false },
    ...given.answers,
  });

  showProjects(projects);

  const themes: AppearanceClient = {
    read: async () => appearance,
    choose: async (theme) => (appearance = { ...appearance, theme }),
  };

  const page = await openShell({
    definition: { sections: [[homeSection, sharedSections.tools]], views: sharedViews },
    chats: backend.chats,
    setup: setupFixture(given.setup),
    appearance: themes,
    width: given.width,
    height: given.height,
  });

  return {
    ...page,
    backend,
    settings: () => settings,
    theme: () => appearance.theme,
    sentTo: (path: string) =>
      backend.sent.filter((sent) => sent.path === path).map(({ body }) => body),
    leave: async () => {
      await page.leave();
      await backend.close();
      useThemeStore.getState().apply(DEFAULT_APPEARANCE);
      useThemeStore.setState({ appearance: undefined });
    },
  };
};
