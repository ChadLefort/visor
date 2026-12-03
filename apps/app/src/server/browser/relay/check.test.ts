import { afterEach, expect, test } from 'bun:test';

import type { PaneSeen } from '@visor/shared/browser/browser-pane-check';

import { createPaneChecks } from './check';
import { MAC, PARTITION } from './link.fixture';
import { fakePane } from './pane.fixture';

const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
});

const setup = () => {
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));
  const checks = createPaneChecks({ origin: MAC, waitMs: 60_000 });

  seen = checks.seen;
  stops.push(pane.stop);

  const target = (partition: string | null) => {
    const view = pane.mount('tab', partition);
    const debuggerUrl = new URL(`/devtools/page/${view.id}`, pane.endpoint);

    debuggerUrl.protocol = 'ws:';

    return { id: view.id, title: view.title, url: view.url, debuggerUrl };
  };

  return { pane, checks, target };
};

test("a target whose CDP can't be reached is refused without waiting for a report", async () => {
  const { checks } = setup();

  const unreachable = {
    id: 'gone',
    title: 'gone',
    url: 'about:blank',
    debuggerUrl: new URL('ws://127.0.0.1:1/devtools/page/gone'),
  };

  expect(await checks.admit(unreachable, PARTITION, AbortSignal.timeout(5000))).toBe(false);
});

test('a check given up on while waiting for the report is refused', async () => {
  const { pane, checks, target } = setup();
  const stop = new AbortController();

  pane.behaviour.report = () => stop.abort();

  expect(await checks.admit(target(PARTITION), PARTITION, stop.signal)).toBe(false);
});
