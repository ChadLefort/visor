import { afterEach, expect, test, vi } from 'bun:test';

import { connect } from '~/server/browser/cdp';
import type { CdpConnect } from '~/server/browser/cdp';

import { createPaneChecks } from './check';
import { MAC, PARTITION } from './link.fixture';
import type { PaneSeen } from './pane-check';
import { fakePane } from './pane.fixture';

const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const stop of stops.splice(0)) await stop();
});

const connectTo =
  (url: URL): CdpConnect =>
  (signal, options) =>
    connect(url, signal, options);

const setup = () => {
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));
  const checks = createPaneChecks(MAC);

  // oxlint-disable-next-line visor/comments -- the check's wait has no timeout
  // The check's wait never runs out on its own, so a test that waited for a report would hang.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  seen = checks.seen;
  stops.push(pane.stop);

  const target = (partition: string | null) => {
    const view = pane.mount('tab', partition);
    const debuggerUrl = new URL(`/devtools/page/${view.id}`, pane.endpoint);

    debuggerUrl.protocol = 'ws:';

    return { id: view.id, title: view.title, url: view.url, connect: connectTo(debuggerUrl) };
  };

  return { pane, checks, target };
};

test("a target whose CDP can't be reached is refused without waiting for a report", async () => {
  const { checks } = setup();

  const unreachable = {
    id: 'gone',
    title: 'gone',
    url: 'about:blank',
    connect: connectTo(new URL('ws://127.0.0.1:1/devtools/page/gone')),
  };

  expect(await checks.admit(unreachable, PARTITION, new AbortController().signal)).toBe(false);
});

test('a check given up on while waiting for the report is refused', async () => {
  const { pane, checks, target } = setup();
  const stop = new AbortController();

  pane.behaviour.report = () => stop.abort();

  expect(await checks.admit(target(PARTITION), PARTITION, stop.signal)).toBe(false);
});
