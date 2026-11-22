import { expect, test } from 'bun:test';

import { phoneTabMethods, phoneTabs, retellTabs } from './phone-tabs';

const TABS = [
  { path: 'src/a.ts', name: 'a.ts' },
  { path: 'src/index.ts', name: 'index.ts', folder: 'src' },
  { path: 'lib/index.ts', name: 'index.ts', folder: 'lib' },
];

test('tells the app the open files and the one showing, once for each change', () => {
  const told: unknown[] = [];
  const tabs = phoneTabs((message) => told.push(message));

  tabs.show('/repo', TABS, 'src/a.ts');
  tabs.show('/repo', TABS, 'src/a.ts');
  tabs.show('/repo', TABS, 'lib/index.ts');

  expect(told).toEqual([
    { type: 'tabs', folder: '/repo', tabs: TABS, active: 'src/a.ts' },
    { type: 'tabs', folder: '/repo', tabs: TABS, active: 'lib/index.ts' },
  ]);
});

test("the app's picks reach the tabs while they're up, and nothing after", () => {
  const done: string[] = [];
  const tabs = phoneTabs(() => {});

  const letGo = tabs.handle({
    open: (path) => done.push(`open ${path}`),
    close: (path) => done.push(`close ${path}`),
    closeOthers: (path) => done.push(`others ${path}`),
  });

  phoneTabMethods.openTab({ path: 'src/a.ts' });
  phoneTabMethods.closeTab({ path: 'src/b.ts' });
  phoneTabMethods.closeOtherTabs({ path: 'src/a.ts' });
  expect(() => phoneTabMethods.openTab({ path: '' })).toThrow();
  expect(() => phoneTabMethods.closeTab('src/a.ts')).toThrow();
  letGo();
  phoneTabMethods.openTab({ path: 'src/c.ts' });

  expect(done).toEqual(['open src/a.ts', 'close src/b.ts', 'others src/a.ts']);
});

test('tells the app again what the tabs said before it was listening', () => {
  const told: unknown[] = [];
  let listening = false;
  const tabs = phoneTabs((message) => listening && told.push(message));

  tabs.show('/repo', TABS, 'src/a.ts');
  tabs.show('/repo', TABS, 'src/a.ts');
  expect(told).toEqual([]);

  listening = true;
  retellTabs();

  expect(told).toEqual([{ type: 'tabs', folder: '/repo', tabs: TABS, active: 'src/a.ts' }]);
});
