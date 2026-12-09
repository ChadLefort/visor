import { expect, it } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import * as z from 'zod/mini';

import { clearPersistedStores, latest, persistedStore, subscribeTo } from './persisted';
import { persistedSeed } from './persisted.fixture';

const saved = memoryStorage();

const TabsSchema = z.object({ open: z.array(z.string()) });

const tabs = () =>
  persistedStore<z.infer<typeof TabsSchema>>({
    key: 'visor:test:tabs',
    defaults: { open: [] },
    schema: TabsSchema,
  });

const SettingsSchema = z.object({
  wrap: z.boolean(),
  width: z.number(),
  folders: z.record(z.string(), z.array(z.string())),
});

const settings = () =>
  persistedStore<z.infer<typeof SettingsSchema>>({
    key: 'visor:test:settings',
    defaults: { wrap: false, width: 80, folders: {} },
    schema: z.partial(SettingsSchema),
  });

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
  saved.set('visor:test:tabs', persistedSeed({ open: [3] }));
  expect(tabs().getState()).toEqual({ open: [] });

  saved.set('visor:test:tabs', 'not json');
  expect(tabs().getState()).toEqual({ open: [] });
});

it('fills a field it didn’t have from the defaults, and refuses one that’s wrong', () => {
  saved.set('visor:test:settings', persistedSeed({ wrap: true }));
  expect(settings().getState()).toEqual({ wrap: true, width: 80, folders: {} });

  saved.set('visor:test:settings', persistedSeed({ wrap: true, width: 'wide' }));
  expect(settings().getState()).toEqual({ wrap: false, width: 80, folders: {} });
});

it('picks up what another window wrote', async () => {
  const store = settings();
  const heard: boolean[] = [];

  store.subscribe((state) => heard.push(state.wrap));
  saved.set('visor:test:settings', persistedSeed({ wrap: true, width: 80, folders: {} }));
  await store.rehydrate();

  expect(store.getState().wrap).toBe(true);
  expect(heard).toContain(true);
});

it('keeps what didn’t change the same when it reads another window’s write', async () => {
  const store = settings();

  store.setState({ folders: { '/repo': ['a.ts'] } });

  const { folders: directories } = store.getState();

  saved.set(
    'visor:test:settings',
    persistedSeed({ wrap: true, width: 80, folders: { '/repo': ['a.ts'] } }),
  );
  await store.rehydrate();

  expect(store.getState().wrap).toBe(true);
  expect(store.getState().folders).toBe(directories);
});

it('starts a change from what another window stored, so it can’t undo that window’s change', () => {
  const here = settings();
  const there = settings();

  there.setState({ wrap: true });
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
  saved.set('visor:test:never-loaded', persistedSeed({ visited: ['https://bank.test/'] }));
  saved.set('visor:test:not-named', persistedSeed({ kept: true }));

  clearPersistedStores(['visor:test:tabs', 'visor:test:never-loaded']);

  expect(loaded.getState()).toEqual({ open: [] });
  expect([...saved.keys()]).toEqual(['visor:test:not-named']);
});

it('drops a field another window dropped', async () => {
  const ResumeSchema = z.object({ page: z.optional(z.string()), instance: z.optional(z.string()) });

  const resume = persistedStore<z.infer<typeof ResumeSchema>>({
    key: 'visor:test:resume',
    defaults: {},
    schema: ResumeSchema,
  });

  resume.setState({ page: '/chat', instance: 'https://mac.example' });
  saved.set('visor:test:resume', persistedSeed({ page: '/jira' }));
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

  saved.set('visor:test:tabs', persistedSeed({ open: ['b.ts'] }));
  expect(latest(store)).toEqual({ open: ['b.ts'] });
});
