import { expect, test } from 'bun:test';

import { PANE_CHECK_PATH, PANE_CHECK_WAIT_MS } from '~/server/browser/relay/pane-check';
import type { PaneSeen } from '~/server/browser/relay/pane-check';

import { createPaneViews, PANE_SEEN_KEEP_MS } from './pane-views';

const home = 'http://127.0.0.1:3141';
const partition = 'persist:visor-linked-0123456789abcdef-0123456789abcdef';

const nonce = (n: number) => n.toString(16).padStart(32, '0');

const detail = (url: string) => JSON.stringify({ url, allowed: true });

const check = (value: string, origin = home) => detail(`${origin}${PANE_CHECK_PATH}/${value}`);

const fixture = (report?: (seen: PaneSeen) => Promise<void>) => {
  const reports: PaneSeen[] = [];
  const clock = { at: 1000 };

  const panes = createPaneViews({
    home,
    now: () => clock.at,
    report:
      report ??
      (async (seen) => {
        reports.push(seen);
      }),
  });

  return { panes, reports, clock };
};

test("a view's check is reported once, for the first view, with the partition it was made with", () => {
  const { panes, reports } = fixture();

  panes.created({ id: 7, partition });
  panes.created({ id: 8, partition: 'persist:visor-_general' });
  panes.navigating(7, check(nonce(1)));
  panes.navigating(8, check(nonce(1)));
  panes.navigating(7, check(nonce(1)));

  expect(reports).toEqual([{ nonce: nonce(1), view: 7, partition }]);
});

test('a view the host never saw made, like the main view, reports no partition', () => {
  const { panes, reports } = fixture();

  panes.created({ id: 9, partition: undefined });
  panes.navigating(1, check(nonce(1)));
  panes.navigating(9, check(nonce(2)));

  expect(reports).toEqual([
    { nonce: nonce(1), view: 1, partition: null },
    { nonce: nonce(2), view: 9, partition: null },
  ]);
});

test('anything but a check address on this Mac is ignored', () => {
  const { panes, reports } = fixture();

  panes.created({ id: 7, partition });

  for (const ignored of [
    check(nonce(1), 'https://cake.example.com'),
    check(nonce(1), 'http://127.0.0.1:3142'),
    detail(`${home}/api/pane-checks/${nonce(1)}`),
    detail(`${home}${PANE_CHECK_PATH}/${nonce(1)}/more`),
    check(nonce(0xa_bc).toUpperCase()),
    check(nonce(1).slice(1)),
    check('g'.repeat(32)),
    'not json',
    JSON.stringify({ url: 3 }),
    JSON.stringify(null),
    { url: `${home}${PANE_CHECK_PATH}/${nonce(1)}` },
    undefined,
  ]) {
    panes.navigating(7, ignored);
  }

  expect(reports).toEqual([]);

  panes.navigating(7, check(nonce(1)));
  expect(reports).toHaveLength(1);
});

test('a check address is read from its path alone, in a detail of bounded size', () => {
  const { panes, reports } = fixture();
  const url = `${home}${PANE_CHECK_PATH}/${nonce(1)}`;

  panes.navigating(7, JSON.stringify({ url, allowed: true, padding: 'p'.repeat(16_384) }));
  panes.navigating(7, JSON.stringify([url]));
  expect(reports).toEqual([]);

  panes.navigating(7, detail(`${url}?again=1`));
  panes.navigating(7, detail(`${home}${PANE_CHECK_PATH}/${nonce(2)}#again`));
  expect(reports.map((seen) => seen.nonce)).toEqual([nonce(1), nonce(2)]);
});

test('a failed report leaves the nonce burned', async () => {
  const reports: PaneSeen[] = [];

  let failed = Promise.resolve();

  const { panes } = fixture((seen) => {
    reports.push(seen);
    failed = Promise.reject(new Error('The backend is restarting.'));

    return failed;
  });

  panes.navigating(7, check(nonce(1)));
  await failed.catch(() => {});
  panes.navigating(8, check(nonce(1)));
  panes.navigating(8, check(nonce(2)));

  expect(reports.map((seen) => [seen.nonce, seen.view])).toEqual([
    [nonce(1), 7],
    [nonce(2), 8],
  ]);
});

const floodUntilDropped = async (
  panes: ReturnType<typeof fixture>['panes'],
  reports: PaneSeen[],
) => {
  for (let n = 1; n <= 10_000; n += 1) {
    panes.navigating(3, check(nonce(n)));
    // oxlint-disable-next-line visor/test-sleeps -- A finished report frees its slot a few promise turns later, and nothing reports when it has.
    await Bun.sleep(0);

    if (reports.length < n) return n;
  }

  throw new Error('The host never dropped a sighting.');
};

test('a flood of sightings silences the host instead of letting a later view go first', async () => {
  const { panes, reports, clock } = fixture();
  const dropped = await floodUntilDropped(panes, reports);
  const kept = reports.length;

  panes.created({ id: 8, partition });
  clock.at += 1;
  panes.navigating(8, check(nonce(dropped)));
  clock.at += PANE_SEEN_KEEP_MS - 1;
  panes.navigating(8, check(nonce(dropped + 1)));
  expect(reports).toHaveLength(kept);

  // The flood's nonces have expired, but the last dropped sighting keeps the host quiet a while.
  panes.navigating(8, check(nonce(dropped)));
  expect(reports).toHaveLength(kept);

  clock.at += PANE_SEEN_KEEP_MS;
  panes.navigating(8, check(nonce(dropped + 2)));
  expect(reports.at(-1)).toEqual({ nonce: nonce(dropped + 2), view: 8, partition });
});

test('too many reports in flight drop the sighting and quiet the host', async () => {
  const waiting = Promise.withResolvers<void>();
  const reports: PaneSeen[] = [];

  const { panes, clock } = fixture(async (seen) => {
    reports.push(seen);
    await waiting.promise;
  });

  let sent = 0;

  do {
    sent += 1;
    panes.navigating(3, check(nonce(sent)));
  } while (reports.length === sent && sent < 10_000);

  const kept = reports.length;

  expect(kept).toBeLessThan(sent);

  waiting.resolve();
  // oxlint-disable-next-line visor/test-sleeps -- The held reports free their slots a few promise turns after they settle, and nothing reports when they have.
  await Bun.sleep(0);
  panes.navigating(4, check(nonce(sent + 1)));
  expect(reports).toHaveLength(kept);

  clock.at += PANE_SEEN_KEEP_MS;
  panes.navigating(4, check(nonce(sent + 2)));
  expect(reports.at(-1)).toEqual({ nonce: nonce(sent + 2), view: 4, partition: null });
});

test('a reported nonce stays burned past the time the backend waits for it', () => {
  const { panes, reports, clock } = fixture();

  panes.created({ id: 7, partition });
  panes.created({ id: 8, partition });
  panes.navigating(7, check(nonce(1)));
  clock.at += PANE_CHECK_WAIT_MS;
  panes.navigating(8, check(nonce(1)));

  expect(reports).toEqual([{ nonce: nonce(1), view: 7, partition }]);
});
