import { expect, test } from 'bun:test';

import { recordingPhone } from '~/web/phone-host/phone-host.fixture';

import { phoneTabs } from './phone-tabs';

const EDITS = { text: 'b', saved: 'a', revision: 'r1', anchor: 1, head: 1, scrollTop: 0 };

const noop = () => {};

const idle = {
  close: noop,
  closeOthers: noop,
  read: async () => EDITS,
  take: async () => true,
  leave: async () => {},
};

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
    ...idle,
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

  first.tabs.handle({ open: (path) => done.push(`first ${path}`), ...idle });
  second.methods.openTab({ path: 'src/a.ts' });

  expect(done).toEqual([]);
});

test('with no tabs up a pick opens the file, and the app hears whether it landed', () => {
  const opened: string[] = [];
  const { tabs, methods } = phoneTabs(recordingPhone().host, (path) => opened.push(path));

  expect(methods.openTab({ path: 'src/a.ts' })).toBe(true);

  tabs.handle({ open: (path) => opened.push(`tab ${path}`), ...idle });

  expect(methods.openTab({ path: 'src/b.ts' })).toBe(true);
  expect(phoneTabs(recordingPhone().host).methods.openTab({ path: 'src/c.ts' })).toBe(false);
  expect(opened).toEqual(['src/a.ts', 'tab src/b.ts']);
});

test('a moving tab gives up its edits, takes them and lets go, and only while the tabs are up', async () => {
  const left: string[] = [];
  const { tabs, methods } = phoneTabs(recordingPhone().host);
  const move = { path: 'src/a.ts', edits: EDITS };

  expect(await methods.takeEdits(move)).toBe(false);

  tabs.handle({
    ...idle,
    open: noop,
    leave: async (path, text) => void left.push(`${path} ${text}`),
  });

  expect(await methods.readEdits({ path: 'src/a.ts' })).toEqual(EDITS);
  expect(await methods.takeEdits(move)).toBe(true);
  await methods.leaveTab({ path: 'src/a.ts', text: 'b' });
  expect(left).toEqual(['src/a.ts b']);
});
