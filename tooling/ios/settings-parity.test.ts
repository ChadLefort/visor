import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { SECTIONS } from '@visor/app/src/web/settings/sections';
import type { SectionId } from '@visor/app/src/web/settings/sections';

import { ROOT } from '../repo';
import { swiftFiles } from './xcode';

// oxlint-disable-next-line visor/comments -- tracked in docs/internal/improvements.md
// 'web' is left on the web on purpose, and 'to-add' is on the To add list in
// docs/internal/improvements.md. Each names the iPhone screen once it has one.
type Phone = { iphone: string } | 'web' | 'to-add';

const PHONE = {
  account: { iphone: 'AccountView' },
  appearance: { iphone: 'AppearanceView' },
  keyboard: 'web',
  editor: 'web',
  notifications: { iphone: 'NotificationsView' },
  calendars: { iphone: 'CalendarsView' },
  sidebar: { iphone: 'NavigationSettingsView' },
  models: { iphone: 'ModelsView' },
  instructions: 'web',
  memory: { iphone: 'MemoryView' },
  providers: { iphone: 'ModelProvidersView' },
  'image-generation': 'web',
  tools: { iphone: 'WebSearchView' },
  workflow: { iphone: 'WorkflowView' },
  stages: 'web',
  projects: { iphone: 'ProjectsView' },
  github: 'web',
  jira: 'web',
  instances: { iphone: 'LinkedInstancesSection' },
  browser: 'web',
  'browser-extension': 'web',
  frame: 'web',
  window: 'web',
  background: 'web',
  'mac-permissions': 'web',
  devices: 'web',
  backups: 'web',
  advanced: { iphone: 'ErrorReportsView' },
} satisfies Record<SectionId, Phone>;

test('every settings section on the web is on the iPhone, left on the web or on the To add list', () => {
  expect(Object.keys(PHONE).toSorted()).toEqual(SECTIONS.map(({ id }) => id).toSorted());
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
