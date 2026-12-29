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
  'home-lab': { iphone: 'ConnectorsView' },
  window: 'web',
  background: 'web',
  'mac-permissions': 'web',
  devices: 'web',
  storage: 'web',
  backups: 'web',
  advanced: { iphone: 'ErrorReportsView' },
  help: { iphone: 'SettingsView' },
} satisfies Record<SectionId, Phone>;

test('every settings section on the web is on the iPhone or left on the web', () => {
  expect(Object.keys(PHONE).toSorted()).toEqual(SECTIONS.map(({ id }) => id).toSorted());
});

const sectionsIn = async (paths: string[]) => {
  const sources = await Promise.all(paths.map((path) => Bun.file(join(ROOT, path)).text()));

  return sources.flatMap((source) =>
    [...source.matchAll(/(?:SettingsSection\.find\(|, web: )"([^"]+)"/g)].map(([, id = '']) => id),
  );
};

test('a section left on the web has no row in the iPhone settings', async () => {
  const rows = await sectionsIn([
    'apps/ios/Visor/Settings/Pages/SettingsView.swift',
    'apps/ios/Visor/Settings/Pages/SettingsPagesOnPhone.swift',
  ]);

  const web = Object.entries(PHONE).flatMap(([id, phone]) => (phone === 'web' ? [id] : []));

  expect(rows).not.toBeEmpty();
  expect(web.filter((id) => rows.includes(id))).toEqual([]);
});

test("a row that takes a web section's icon names a section the web has", async () => {
  const ids = new Set<string>(SECTIONS.map(({ id }) => id));

  const asked = await sectionsIn(
    await swiftFiles([
      'apps/ios/Visor/Settings',
      'apps/macos/VisorMac/Settings',
      'packages/apple/VisorUI/Settings',
    ]),
  );

  expect(asked).not.toBeEmpty();
  expect(asked.filter((id) => !ids.has(id))).toEqual([]);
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
