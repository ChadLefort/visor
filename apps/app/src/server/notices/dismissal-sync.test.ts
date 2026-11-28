import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';

import type { NeedDismissalInput } from '@visor/shared/needs-you-dismissals';

import { random } from '@/server/todos/start-checks.fixture';

import { memoryDismissals } from './dismissal-store.fixture';
import { createDismissalSync, type DismissalSync } from './dismissal-sync';

type Instance = { url: string; sync: DismissalSync; clock: { now: number } };

/**
 * Linked instances in one process. A trade crosses as JSON, the way the link carries it, and fails
 * while the link between the two is cut.
 */
const group = (names: string[], start = Date.parse('2026-11-20T15:00:00.000Z')) => {
  const instances = new Map<string, Instance>();
  const state = { linked: true };
  const cut = new Set<string>();
  const going = new Set<Promise<unknown>>();
  const between = (a: string, b: string) => [a, b].toSorted().join(' ');

  for (const name of names) {
    const url = `https://visor-${name}.local`;
    const clock = { now: start };

    const sync = createDismissalSync(
      memoryDismissals(),
      {
        self: () => (state.linked ? url : undefined),
        members: () => (state.linked ? [...instances.keys()].filter((other) => other !== url) : []),
        send: (to, trade) => {
          const sent = cut.has(between(url, to))
            ? Promise.reject(new Error(`${to} isn't answering.`))
            : Promise.resolve().then(() => instances.get(to)?.sync.receive(structuredClone(trade)));

          going.add(sent);
          void sent.finally(() => going.delete(sent)).catch(() => {});

          return sent;
        },
      },
      () => clock.now,
    );

    instances.set(url, { url, sync, clock });
  }

  const all = [...instances.values()];

  return {
    all,
    at: (index: number) => all[index] as Instance,
    cut: (a: Instance, b: Instance) => cut.add(between(a.url, b.url)),
    heal: (a: Instance, b: Instance) => cut.delete(between(a.url, b.url)),
    /** Waits for every change still crossing to land. */
    settle: async () => {
      while (going.size) await Promise.allSettled([...going]);
    },
    /** `asker` asks `other` what it has on now, as a Needs you read does. */
    ask: async (asker: Instance, other: Instance) => {
      if (cut.has(between(asker.url, other.url))) return;

      await asker.sync.heard(other.url, await other.sync.nowFields());
    },
    /** Links or unlinks every instance. */
    linked: (linked: boolean) => {
      state.linked = linked;
    },
    tick: (ms: number) => {
      for (const instance of all) instance.clock.now += ms;
    },
  };
};

const held = async (instance: Instance) =>
  (await instance.sync.read()).map(({ key }) => key).toSorted();

const mute = (name: string): NeedDismissalInput => ({
  key: `mute:jira:${name}:Move to Testing`,
  mode: 'mute',
  subject: `jira:${name}`,
  kind: 'jira',
  label: name,
  title: 'A fix',
  action: 'Move to Testing',
});

const garbageDay: NeedDismissalInput = {
  key: 'dismiss:event:home-assistant:calendar.home|garbage|2026-11-20:2026-11-20',
  mode: 'dismiss',
  subject: 'event:home-assistant:calendar.home|garbage',
  until: '2026-11-21T06:00:00.000Z',
  kind: 'event',
  label: 'All day',
  title: 'Garbage Day',
  action: 'Today',
};

test('a dismissal and its restore reach every linked instance at once', async () => {
  const { all, at, settle } = group(['studio', 'mini', 'lab']);

  await at(0).sync.change({ add: [mute('PROJ-1')] });
  await settle();

  for (const instance of all) expect(await held(instance)).toEqual([mute('PROJ-1').key]);

  await at(1).sync.change({ remove: [mute('PROJ-1').key] });
  await settle();

  for (const instance of all) expect(await held(instance)).toEqual([]);
});

test('an instance that was away catches up when either asks the other what it has on now', async () => {
  const { at, cut, heal, settle, ask } = group(['studio', 'lab']);
  const [studio, lab] = [at(0), at(1)];

  cut(studio, lab);
  await studio.sync.change({ add: [mute('PROJ-1')] });
  await lab.sync.change({ add: [mute('PROJ-2')] });
  await settle();

  expect(await held(lab)).toEqual([mute('PROJ-2').key]);

  heal(studio, lab);
  await ask(lab, studio);

  const both = [mute('PROJ-1').key, mute('PROJ-2').key].toSorted();

  expect(await held(lab)).toEqual(both);
  expect(await held(studio)).toEqual(both);
});

test("a restore made while another instance was away isn't undone by its older copy", async () => {
  const { at, cut, heal, settle, ask, tick } = group(['studio', 'lab']);
  const [studio, lab] = [at(0), at(1)];

  await studio.sync.change({ add: [mute('PROJ-1')] });
  await settle();
  cut(studio, lab);
  tick(60_000);
  await studio.sync.change({ remove: [mute('PROJ-1').key] });
  heal(studio, lab);
  await ask(studio, lab);

  expect(await held(studio)).toEqual([]);
  expect(await held(lab)).toEqual([]);
});

// Past five minutes ahead, another instance's stamp counts as five, so a clock further out than
// that holds its own change until the others' clocks reach it.
test('dismissing again after a restore wins, even when the restoring clock ran minutes ahead', async () => {
  const { at, settle } = group(['studio', 'lab']);
  const [studio, lab] = [at(0), at(1)];

  await studio.sync.change({ add: [mute('PROJ-1')] });
  await settle();
  studio.clock.now += 4 * 60_000;
  await studio.sync.change({ remove: [mute('PROJ-1').key] });
  await settle();
  lab.clock.now += 60_000;
  await lab.sync.change({ add: [mute('PROJ-1')] });
  await settle();

  expect(await held(studio)).toEqual([mute('PROJ-1').key]);
  expect(await held(lab)).toEqual([mute('PROJ-1').key]);
});

test('a dismissal that lapsed on its own never comes back from another instance', async () => {
  const { at, settle, ask, tick } = group(['studio', 'lab']);
  const [studio, lab] = [at(0), at(1)];

  await studio.sync.change({ add: [garbageDay] });
  await settle();
  tick(24 * 60 * 60_000);
  await studio.sync.change({ add: [mute('PROJ-1')] });
  await settle();
  await ask(studio, lab);
  await ask(lab, studio);

  expect(await held(studio)).toEqual([mute('PROJ-1').key]);
  expect(await held(lab)).toEqual([mute('PROJ-1').key]);
});

test("a dismissal made before linking reaches the others as that instance's own", async () => {
  const net = group(['studio', 'lab']);
  const [studio, lab] = [net.at(0), net.at(1)];

  net.linked(false);
  await studio.sync.change({ add: [mute('PROJ-1')] });
  net.linked(true);
  await net.ask(lab, studio);

  expect((await lab.sync.read()).map(({ key, instance }) => [key, instance])).toEqual([
    [mute('PROJ-1').key, studio.url],
  ]);
});

test('past 500 dismissals the oldest are restored, here and everywhere', async () => {
  const { at, settle, tick } = group(['studio', 'lab']);
  const [studio, lab] = [at(0), at(1)];
  const keys = Array.from({ length: 501 }, (_, index) => mute(`PROJ-${index}`));

  for (const dismissal of keys) {
    tick(1000);
    await studio.sync.change({ add: [dismissal] });
  }

  await settle();

  for (const instance of [studio, lab]) {
    const kept = await held(instance);

    expect(kept).toHaveLength(500);
    expect(kept).not.toContain(mute('PROJ-0').key);
  }
});

test("a dismissal stamped far ahead is kept as of now, so it can't outlast every later change", async () => {
  const start = Date.parse('2026-11-20T15:00:00.000Z');
  const { at } = group(['studio'], start);
  const { key, ...rest } = mute('PROJ-9');
  const id = createHash('sha256').update(key).digest('hex').slice(0, 32);

  await at(0).sync.receive({ give: [{ id, at: 8.64e15, value: { key, ...rest } }] });

  expect((await at(0).sync.read()).map((kept) => [kept.key, kept.at])).toEqual([
    [key, new Date(start + 5 * 60_000).toISOString()],
  ]);
});

type Step =
  | { do: 'dismiss' | 'restore'; on: number; key: number }
  | { do: 'cut' | 'heal' | 'ask'; on: number; other: number };

const steps = (seed: number, count: number): Step[] => {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);

  return Array.from({ length: count }, (): Step => {
    const roll = pick(100);
    const on = pick(3);

    if (roll < 35) return { do: 'dismiss', on, key: pick(4) };

    if (roll < 60) return { do: 'restore', on, key: pick(4) };

    return {
      do: roll < 75 ? 'cut' : roll < 85 ? 'heal' : 'ask',
      on,
      other: (on + 1 + pick(2)) % 3,
    };
  });
};

type Group = ReturnType<typeof group>;

const play = async (net: Group, last: Map<string, boolean>, step: Step) => {
  const instance = net.at(step.on);

  switch (step.do) {
    case 'dismiss': {
      const dismissal = mute(`PROJ-${step.key}`);

      await instance.sync.change({ add: [dismissal] });
      last.set(dismissal.key, true);

      return;
    }
    case 'restore': {
      const { key } = mute(`PROJ-${step.key}`);

      // Restore is only offered where the row is hidden.
      if (!(await held(instance)).includes(key)) return;

      await instance.sync.change({ remove: [key] });
      last.set(key, false);

      return;
    }
    case 'cut':
      return net.cut(instance, net.at(step.other));
    case 'heal':
      return net.heal(instance, net.at(step.other));
    case 'ask':
      return net.ask(instance, net.at(step.other));
  }
};

// Dismissals and restores on three instances with links cut and healed at random: once every link
// is back and each has asked the others, all three hold what the last change to each row said.
test.each([1, 2, 3, 4, 5, 6, 7, 8])(
  'seed %i: linked instances agree once they can talk',
  async (seed) => {
    const net = group(['studio', 'mini', 'lab']);
    const last = new Map<string, boolean>();
    const played = steps(seed, 60);

    for (const step of played) {
      net.tick(1000);

      await play(net, last, step);
      await net.settle();
    }

    for (const a of net.all) for (const b of net.all) if (a !== b) net.heal(a, b);

    for (const a of net.all) for (const b of net.all) if (a !== b) await net.ask(a, b);

    const expected = [...last].flatMap(([key, hidden]) => (hidden ? [key] : [])).toSorted();

    for (const instance of net.all) {
      expect({ seed, steps: played, held: await held(instance) }).toEqual({
        seed,
        steps: played,
        held: expected,
      });
    }
  },
);
