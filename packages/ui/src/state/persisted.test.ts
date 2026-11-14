import { expect, it } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import {
  clearPersistedStores,
  hasFields,
  isBoolean,
  isRecordOf,
  isStringList,
  latest,
  persistedStore,
  subscribeTo,
} from './persisted';

const saved = memoryStorage();

type Tabs = { open: string[] };

const isTabs = (value: unknown): value is Tabs =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Tabs).open) &&
  (value as Tabs).open.every((item) => typeof item === 'string');

const tabs = () =>
  persistedStore<Tabs>({ key: 'visor:test:tabs', defaults: { open: [] }, accept: isTabs });

type Settings = { wrap: boolean; width: number; folders: Record<string, string[]> };

const isSettings = (value: unknown): value is Settings =>
  hasFields<Settings>(value, {
    wrap: isBoolean,
    width: (field) => typeof field === 'number',
    folders: (field) => isRecordOf(field, isStringList),
  });

const settings = () =>
  persistedStore<Settings>({
    key: 'visor:test:settings',
    defaults: { wrap: false, width: 80, folders: {} },
    accept: isSettings,
  });

const stored = (state: object) => JSON.stringify({ state, version: 1 });

it('starts from its defaults, keeps each change, and reads it back next time', () => {
  const first = tabs();

  expect(first.getState()).toEqual({ open: [] });
  first.setState({ open: ['a.ts'] });
  expect(JSON.parse(saved.get('visor:test:tabs') ?? '')).toEqual({
    state: { open: ['a.ts'] },
    version: 1,
  });
  expect(tabs().getState()).toEqual({ open: ['a.ts'] });
});

it('takes the defaults over anything stored that it can’t use', () => {
  saved.set('visor:test:tabs', stored({ open: [3] }));
  expect(tabs().getState()).toEqual({ open: [] });

  saved.set('visor:test:tabs', 'not json');
  expect(tabs().getState()).toEqual({ open: [] });
});

it('fills a field it didn’t have from the defaults, and refuses one that’s wrong', () => {
  saved.set('visor:test:settings', stored({ wrap: true }));
  expect(settings().getState()).toEqual({ wrap: true, width: 80, folders: {} });

  saved.set('visor:test:settings', stored({ wrap: true, width: 'wide' }));
  expect(settings().getState()).toEqual({ wrap: false, width: 80, folders: {} });
});

it('picks up what another window wrote', async () => {
  const store = settings();
  const heard: boolean[] = [];

  store.subscribe((state) => heard.push(state.wrap));
  saved.set('visor:test:settings', stored({ wrap: true, width: 80, folders: {} }));
  await store.rehydrate();

  expect(store.getState().wrap).toBe(true);
  expect(heard).toContain(true);
});

it('keeps what didn’t change the same when it reads another window’s write', async () => {
  const store = settings();

  store.setState({ folders: { '/repo': ['a.ts'] } });

  const { folders } = store.getState();

  saved.set(
    'visor:test:settings',
    stored({ wrap: true, width: 80, folders: { '/repo': ['a.ts'] } }),
  );
  await store.rehydrate();

  expect(store.getState().wrap).toBe(true);
  expect(store.getState().folders).toBe(folders);
});

it('starts a change from what another window stored, so it can’t undo that window’s change', () => {
  const here = settings();
  const there = settings();

  there.setState({ wrap: true });
  // This window hasn't heard about it yet when it changes another setting.
  here.setState({ width: 100 });

  expect(JSON.parse(saved.get('visor:test:settings') ?? '').state).toEqual({
    wrap: true,
    width: 100,
    folders: {},
  });
});

it('tells a listener only about the part it follows', () => {
  const store = settings();
  const heard: boolean[] = [];

  subscribeTo(
    store,
    (state) => state.wrap,
    (wrap) => heard.push(wrap),
  );
  store.setState({ width: 100 });
  store.setState({ wrap: true });

  expect(heard).toEqual([true]);
});

it('clears back to its defaults, keeping nothing, and follows another window that clears it', async () => {
  const first = tabs();
  const other = tabs();

  first.setState({ open: ['a.ts'] });
  await other.rehydrate();
  expect(other.getState()).toEqual({ open: ['a.ts'] });

  first.clear();
  expect(first.getState()).toEqual({ open: [] });
  expect(saved.has('visor:test:tabs')).toBe(false);

  await other.rehydrate();
  expect(other.getState()).toEqual({ open: [] });
});

it('clears a named store this page never loaded, straight from where it is kept', () => {
  const loaded = tabs();

  loaded.setState({ open: ['a.ts'] });
  saved.set('visor:test:never-loaded', stored({ visited: ['https://bank.test/'] }));
  saved.set('visor:test:not-named', stored({ kept: true }));

  clearPersistedStores(['visor:test:tabs', 'visor:test:never-loaded']);

  expect(loaded.getState()).toEqual({ open: [] });
  expect([...saved.keys()]).toEqual(['visor:test:not-named']);
});

it('drops a field another window dropped', async () => {
  type Resume = { page?: string; instance?: string };

  const resume = persistedStore<Resume>({
    key: 'visor:test:resume',
    defaults: {},
    accept: (value): value is Resume => typeof value === 'object' && value !== null,
  });

  resume.setState({ page: '/chat', instance: 'https://mac.example' });
  saved.set('visor:test:resume', stored({ page: '/jira' }));
  await resume.rehydrate();

  expect(resume.getState()).toEqual({ page: '/jira' });
  expect('instance' in resume.getState()).toBe(false);
});

it('still works for the page when storage refuses', () => {
  Object.assign(globalThis, {
    localStorage: {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {},
    },
  });

  const store = settings();

  store.setState({ wrap: true });
  store.setState({ width: 100 });
  expect(store.getState()).toMatchObject({ wrap: true, width: 100 });
});

it('keeps a change for the page when storage is full, through the changes after it', () => {
  const store = settings();

  Object.assign(globalThis.localStorage, {
    setItem: () => {
      throw new Error('full');
    },
  });
  store.setState({ wrap: true });
  store.setState({ width: 100 });

  expect(store.getState()).toMatchObject({ wrap: true, width: 100 });
});

it('reads another window’s write before a change builds on it', () => {
  const store = tabs();

  saved.set('visor:test:tabs', stored({ open: ['b.ts'] }));
  expect(latest(store)).toEqual({ open: ['b.ts'] });
});
