import { type AsyncRouteComponent, lazyRouteComponent } from '@tanstack/react-router';

import { sectionById, type SectionId, type SectionProps } from './sections';

/**
 * Each section's page loads when it opens, so Settings loads only the open section's code; the
 * pages SettingsSections puts together share one chunk. The list stays out of `sections`, which
 * every page loads first through the route's checks.
 */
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
  'image-generation': lazyRouteComponent(
    () => import('@/web/settings/model-logins/ImageSignIn'),
    'ImageSignIn',
  ),
  tools: lazyRouteComponent(() => import('./SettingsSections'), 'ToolSettings'),
  workflow: lazyRouteComponent(() => import('./WorkflowSettings'), 'WorkflowSettings'),
  stages: lazyRouteComponent(() => import('./StageSettings'), 'StageSettings'),
  projects: lazyRouteComponent(() => import('./ProjectSettings'), 'ProjectSettings'),
  github: lazyRouteComponent(() => import('./GithubSettings'), 'GithubSettings'),
  jira: lazyRouteComponent(() => import('./JiraSettings'), 'JiraSettings'),
  instances: lazyRouteComponent(() => import('./instances/InstanceSettings'), 'InstanceSettings'),
  browser: lazyRouteComponent(() => import('./BrowserSettings'), 'BrowserSettings'),
  'browser-extension': lazyRouteComponent(
    () => import('@/web/browser/extension/settings/BrowserExtensionSettings'),
    'BrowserExtensionSettings',
  ),
  frame: lazyRouteComponent(() => import('./frame/FrameSettings'), 'FrameSettings'),
  window: lazyRouteComponent(() => import('./appearance/WindowSettings'), 'WindowSettings'),
  background: lazyRouteComponent(
    () => import('./appearance/BackgroundSettings'),
    'BackgroundSettings',
  ),
  'mac-permissions': lazyRouteComponent(() => import('./SettingsSections'), 'MacPermissions'),
  devices: lazyRouteComponent(() => import('@/web/devices/DeviceSettings'), 'DeviceSettings'),
  advanced: lazyRouteComponent(() => import('./SettingsSections'), 'AdvancedSettings'),
};

/** Loads a section's page before its route shows, so opening one never shows a loading state. */
export const preloadSectionPage = async ({ params }: { params: { section: string } }) => {
  const section = sectionById(params.section);

  await (section && SECTION_PAGES[section.id].preload?.());
};
