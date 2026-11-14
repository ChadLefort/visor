import { afterEach, expect, jest, test } from 'bun:test';

import type { CodeChanges } from '@visor/shared/code/code';

import { watchFolderChanges } from './folder-changes';

// Just enough of EventSource: tests open and speak through it by hand.
class FakeSource extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static opened: FakeSource[] = [];
  readyState = 1;

  constructor(readonly url: string) {
    super();
    FakeSource.opened.push(this);
  }

  close() {
    this.readyState = FakeSource.CLOSED;
  }

  say(data: string) {
    this.dispatchEvent(new MessageEvent('change', { data }));
  }
}

const globals = globalThis as Record<string, unknown>;

const saved = {
  EventSource: globals.EventSource,
  document: globals.document,
  window: globals.window,
};

const page = () => {
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    visibilityState: 'visible',
  });

  Object.assign(globals, { EventSource: FakeSource, document, window: new EventTarget() });
  jest.useFakeTimers();

  return document;
};

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();

  jest.advanceTimersByTime(LINGER_MS);
  jest.useRealTimers();
  Object.assign(globals, saved);
  FakeSource.opened = [];
});

const LOOK_AGAIN: CodeChanges = { changed: [], removed: [], rescan: true };
// How long a stream stays open after its last listener goes.
const LINGER_MS = 5_000;

const listen = (folder: string) => {
  const heard: CodeChanges[] = [];
  const stop = watchFolderChanges(folder, (changes) => heard.push(changes));

  stops.push(stop);

  return { heard, stop };
};

test('one stream per folder, however many listen, each told', () => {
  page();

  const first = listen('/one');
  const second = listen('/one');

  listen('/two');

  expect(FakeSource.opened.map(({ url }) => url)).toEqual([
    '/api/code/changes?folder=%2Fone',
    '/api/code/changes?folder=%2Ftwo',
  ]);

  const changes = { changed: ['a.ts'], removed: [] };

  FakeSource.opened[0]?.say(JSON.stringify(changes));
  expect(first.heard).toEqual([changes]);
  expect(second.heard).toEqual([changes]);
});

test('passes over what doesn’t read as changes', () => {
  page();

  const { heard } = listen('/three');

  FakeSource.opened[0]?.say('not json');
  FakeSource.opened[0]?.say(JSON.stringify({ changed: [1], removed: [] }));
  FakeSource.opened[0]?.say(JSON.stringify({ changed: 'a.ts', removed: [] }));
  expect(heard).toEqual([]);
});

test('switching files doesn’t cost a new connection, and leaving for good closes it', () => {
  page();

  const { stop } = listen('/four');

  stop();

  const { stop: stopAgain } = listen('/four');

  jest.advanceTimersByTime(LINGER_MS);
  expect(FakeSource.opened).toHaveLength(1);
  expect(FakeSource.opened[0]?.readyState).toBe(FakeSource.OPEN);

  stopAgain();
  jest.advanceTimersByTime(LINGER_MS);
  expect(FakeSource.opened[0]?.readyState).toBe(FakeSource.CLOSED);
});

test('a hidden page lets go of its stream, and coming back looks again', () => {
  const document = page();
  const { heard } = listen('/five');
  const stream = FakeSource.opened[0];

  stream?.dispatchEvent(new Event('open'));
  expect(heard).toEqual([]);

  document.hidden = true;
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  expect(stream?.readyState).toBe(FakeSource.CLOSED);

  document.hidden = false;
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));

  const next = FakeSource.opened[1];

  expect(FakeSource.opened).toHaveLength(2);
  next?.dispatchEvent(new Event('open'));
  expect(heard).toEqual([LOOK_AGAIN]);
});

test('a page opened hidden doesn’t connect until it’s shown', () => {
  const document = page();

  document.hidden = true;
  listen('/six');
  expect(FakeSource.opened).toHaveLength(0);

  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  expect(FakeSource.opened).toHaveLength(1);
});
