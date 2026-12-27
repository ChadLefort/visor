import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { SECTIONS } from '@visor/app/src/web/settings/sections';
import type { SectionId } from '@visor/app/src/web/settings/sections';

import { ROOT } from '../repo';
import { swiftFiles } from './xcode';

// oxlint-disable-next-line visor/comments -- listed in docs/internal/improvements.md
// 'web' is left on the web on purpose.
type Phone = { iphone: string } | 'web';

const PHONE = {
  account: { iphone: 'AccountView' },
  appearance: { iphone: 'AppearanceView' },
  keyboard: 'web',
  editor: { iphone: 'EditorSettingsView' },
  notifications: { iphone: 'NotificationsView' },
  calendars: { iphone: 'CalendarsView' },
  sidebar: { iphone: 'NavigationSettingsView' },
  models: { iphone: 'ModelsView' },
  instructions: 'web',
  memory: { iphone: 'MemoryView' },
  providers: { iphone: 'ModelProvidersView' },
  'image-generation': { iphone: 'ImageGenerationView' },
  tools: { iphone: 'WebSearchView' },
  workflow: { iphone: 'WorkflowView' },
  stages: 'web',
  projects: { iphone: 'ProjectsView' },
  github: { iphone: 'GithubSettingsView' },
  jira: { iphone: 'JiraSettingsView' },
  instances: { iphone: 'LinkedInstancesSection' },
  browser: 'web',
  'browser-extension': 'web',
  frame: { iphone: 'PhoneFrameSettingsView' },
  window: 'web',
  background: 'web',
  'mac-permissions': 'web',
  devices: 'web',
  backups: 'web',
  advanced: { iphone: 'ErrorReportsView' },
  help: { iphone: 'SettingsView' },
} satisfies Record<SectionId, Phone>;

test('every settings section on the web is on the iPhone or left on the web', () => {
  expect(Object.keys(PHONE).toSorted()).toEqual(SECTIONS.map(({ id }) => id).toSorted());
});

test('a section left on the web has no row in the iPhone settings', async () => {
  const source = await Bun.file(
    join(ROOT, 'apps/ios/Visor/Settings/Pages/SettingsView.swift'),
  ).text();

  const rows = [...source.matchAll(/Self\.section\("([^"]+)"\)/g)].map(([, id]) => id);
  const web = Object.entries(PHONE).flatMap(([id, phone]) => (phone === 'web' ? [id] : []));

  expect(rows).not.toBeEmpty();
  expect(web.filter((id) => rows.includes(id))).toEqual([]);
});

test('each settings section the iPhone has names a screen the app has', async () => {
  const screens = new Set<string>();

  for (const path of await swiftFiles(['apps/ios/Visor', 'packages/apple/VisorUI'])) {
    const source = await Bun.file(join(ROOT, path)).text();

    for (const [, name] of source.matchAll(/^struct (\w+): View\b/gm)) {
      if (name) screens.add(name);
    }
  }

  for (const phone of Object.values(PHONE)) {
    if (typeof phone === 'object') expect(screens).toContain(phone.iphone);
  }
});
