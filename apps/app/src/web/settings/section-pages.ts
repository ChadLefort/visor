import { lazyRouteComponent } from '@tanstack/react-router';
import type { AsyncRouteComponent } from '@tanstack/react-router';

import { sectionById } from './sections';
import type { SectionId, SectionProps } from './sections';

/** Each section's page in a chunk of its own, so Settings loads only the open section's code. */
export const SECTION_PAGES: Record<SectionId, AsyncRouteComponent<SectionProps>> = {
  account: lazyRouteComponent(() => import('./AccountSettings'), 'AccountSettings'),
  appearance: lazyRouteComponent(
    () => import('./appearance/AppearanceSettings'),
    'AppearanceSettings',
  ),
  keyboard: lazyRouteComponent(() => import('./KeyboardSettings'), 'KeyboardSettings'),
  editor: lazyRouteComponent(() => import('./SettingsSections'), 'EditorSection'),
  notifications: lazyRouteComponent(() => import('./NotificationSettings'), 'NotificationSettings'),
  calendars: lazyRouteComponent(() => import('./CalendarSettings'), 'CalendarSettings'),
  sidebar: lazyRouteComponent(() => import('./SidebarSettings'), 'SidebarSettings'),
  models: lazyRouteComponent(() => import('./ModelSettings'), 'ModelSettings'),
  instructions: lazyRouteComponent(() => import('./InstructionsSettings'), 'InstructionsSettings'),
  memory: lazyRouteComponent(() => import('./memory/MemorySettings'), 'MemorySettings'),
  providers: lazyRouteComponent(
    () => import('~/web/settings/model-logins/ProviderSettings'),
    'ProviderSettings',
  ),
  'image-generation': lazyRouteComponent(
    () => import('~/web/settings/model-logins/ImageSignIn'),
    'ImageSignIn',
  ),
  tools: lazyRouteComponent(() => import('./SettingsSections'), 'ToolSettings'),
  workflow: lazyRouteComponent(() => import('./workflow/WorkflowSettings'), 'WorkflowSettings'),
  stages: lazyRouteComponent(() => import('./workflow/StageSettings'), 'StageSettings'),
  projects: lazyRouteComponent(() => import('./ProjectSettings'), 'ProjectSettings'),
  github: lazyRouteComponent(() => import('./GithubSettings'), 'GithubSettings'),
  jira: lazyRouteComponent(() => import('./JiraSettings'), 'JiraSettings'),
  instances: lazyRouteComponent(() => import('./instances/InstanceSettings'), 'InstanceSettings'),
  browser: lazyRouteComponent(() => import('./BrowserSettings'), 'BrowserSettings'),
  'browser-extension': lazyRouteComponent(
    () => import('~/web/browser/extension/settings/BrowserExtensionSettings'),
    'BrowserExtensionSettings',
  ),
  frame: lazyRouteComponent(() => import('./frame/FrameSettings'), 'FrameSettings'),
  window: lazyRouteComponent(() => import('./appearance/WindowSettings'), 'WindowSettings'),
  background: lazyRouteComponent(
    () => import('./appearance/BackgroundSettings'),
    'BackgroundSettings',
  ),
  'mac-permissions': lazyRouteComponent(() => import('./SettingsSections'), 'MacPermissions'),
  devices: lazyRouteComponent(() => import('~/web/devices/DeviceSettings'), 'DeviceSettings'),
  backups: lazyRouteComponent(() => import('./backups/BackupSettings'), 'BackupSettings'),
  advanced: lazyRouteComponent(() => import('./SettingsSections'), 'AdvancedSettings'),
  help: lazyRouteComponent(() => import('~/web/help/HelpSettings'), 'HelpSettings'),
};

/** Loads a section's page before its route shows, so opening one never shows a loading state. */
export const preloadSectionPage = async ({ params }: { params: { section: string } }) => {
  const section = sectionById(params.section);

  await (section && SECTION_PAGES[section.id].preload?.());
};
