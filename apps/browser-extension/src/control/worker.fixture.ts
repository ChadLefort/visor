import { jest } from 'bun:test';

import { chromeFixture } from '../testing/chrome.fixture';
import { createWorker } from '../worker';
import { controlBroker, controlEndpoint, nextTurn } from './broker.fixture';
import { controlDom, type DomRequest, type DomResult } from './dom';

/**
 * The extension's worker on a fake Chrome, paired with a backend whose control routes the app's own
 * broker answers (`controlBroker`). Commands go out with `queue`, as from the agent.
 */
export const controlFixture = ({ now }: { now?: () => number } = {}) => {
  const fixture = chromeFixture();
  const broker = controlBroker({ now });
  const injections: DomRequest[] = [];

  const state = Object.assign(broker.faults, {
    beforeScript: async () => {},
    domResult: { outcome: 'executed', text: 'Fixture page' } as DomResult,
    failScript: false,
  });

  const scripting = fixture.api.scripting.executeScript;

  fixture.api.scripting.executeScript = (async (
    injection: chrome.scripting.ScriptInjection<unknown[], unknown>,
  ) => {
    if (injection.func !== controlDom) return scripting(injection);

    const request = ('args' in injection ? injection.args : undefined)?.[0] as DomRequest;

    injections.push(request);
    await state.beforeScript();

    if (state.failScript) throw new Error('Lost Chrome response');

    return [
      {
        frameId: 0,
        documentId: fixture.documents.get(injection.target.tabId),
        result: state.domResult,
      },
    ];
  }) as typeof scripting;

  fixture.state.onFetch = async (url, init) => {
    const endpoint = controlEndpoint(url.pathname);

    if (!endpoint) {
      if (url.pathname.includes('/control-')) throw new Error('Unexpected control endpoint');

      return undefined;
    }

    return broker.handle(endpoint, JSON.parse(String(init?.body)));
  };

  const worker = createWorker(fixture.api, fixture.fetcher);

  worker.register();

  const request = (enabled: boolean) =>
    worker.handle({ action: 'set-control', tabId: 1, enabled }, fixture.popup);

  const connect = () =>
    worker.handle(
      {
        action: 'connect',
        tabId: 1,
        origin: 'http://localhost:3141',
        key: 'chat:1',
        receiverId: fixture.receiverId,
      },
      fixture.popup,
    );

  const status = () => worker.handle({ action: 'status', tabId: 1 }, fixture.popup);

  return {
    ...fixture,
    worker,
    control: state,
    get grantId() {
      return broker.grantId;
    },
    results: broker.results,
    polls: broker.polls,
    queue: broker.queue,
    arrived: broker.arrived,
    close: broker.close,
    injections,
    request,
    connect,
    status,
  };
};

/**
 * Runs fake timers on by `ms` once what's already running has settled, so a timer the worker sets
 * as it finishes handling an answer is among them.
 */
export const advance = async (ms: number) => {
  await nextTurn();
  jest.advanceTimersByTime(ms);
};

export const until = async (condition: () => boolean, timeout = 2000) => {
  const end = Date.now() + timeout;

  while (!condition()) {
    if (Date.now() >= end) throw new Error('Timed out waiting for control fixture');

    await Bun.sleep(5);
  }
};

export const gate = () => {
  let release = () => {};

  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release };
};
