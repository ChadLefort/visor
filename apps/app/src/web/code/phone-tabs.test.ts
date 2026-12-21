import { expect, test } from 'bun:test';

import { recordingPhone } from '~/web/phone-host/phone-host.fixture';

import { phoneTabs } from './phone-tabs';

const TABS = [
  { path: 'src/a.ts', name: 'a.ts' },
  { path: 'src/index.ts', name: 'index.ts', folder: 'src' },
  { path: 'lib/index.ts', name: 'index.ts', folder: 'lib' },
];

test('tells the app the open files and the one showing, once for each change', () => {
  const { told, host } = recordingPhone();
  const { tabs } = phoneTabs(host);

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
  const { tabs, methods } = phoneTabs(recordingPhone().host);

  const letGo = tabs.handle({
    open: (path, line) => done.push(line ? `open ${path}:${line}` : `open ${path}`),
    close: (path) => done.push(`close ${path}`),
    closeOthers: (path) => done.push(`others ${path}`),
  });

  methods.openTab({ path: 'src/a.ts' });
  methods.openTab({ path: 'src/a.ts', line: 42 });
  methods.closeTab({ path: 'src/b.ts' });
  methods.closeOtherTabs({ path: 'src/a.ts' });
  expect(() => methods.openTab({ path: '' })).toThrow();
  expect(() => methods.openTab({ path: 'src/a.ts', line: 0 })).toThrow();
  expect(() => methods.closeTab('src/a.ts')).toThrow();
  letGo();
  methods.openTab({ path: 'src/c.ts' });

  expect(done).toEqual(['open src/a.ts', 'open src/a.ts:42', 'close src/b.ts', 'others src/a.ts']);
});

test('two pages keep their own tabs', () => {
  const done: string[] = [];
  const first = phoneTabs(recordingPhone().host);
  const second = phoneTabs(recordingPhone().host);
  const noop = () => {};

  first.tabs.handle({ open: (path) => done.push(`first ${path}`), close: noop, closeOthers: noop });
  second.methods.openTab({ path: 'src/a.ts' });

  expect(done).toEqual([]);
});

test('with no tabs up a pick opens the file, and the app hears whether it landed', () => {
  const opened: string[] = [];
  const noop = () => {};
  const { tabs, methods } = phoneTabs(recordingPhone().host, (path) => opened.push(path));

  expect(methods.openTab({ path: 'src/a.ts' })).toBe(true);

  tabs.handle({ open: (path) => opened.push(`tab ${path}`), close: noop, closeOthers: noop });

  expect(methods.openTab({ path: 'src/b.ts' })).toBe(true);
  expect(phoneTabs(recordingPhone().host).methods.openTab({ path: 'src/c.ts' })).toBe(false);
  expect(opened).toEqual(['src/a.ts', 'tab src/b.ts']);
});
