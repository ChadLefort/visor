import { expect, it } from 'bun:test';

import type { Conversation } from '@earendil-works/pi-durable';
import { vmAddress } from '@visor/shared/link/vm-address';

import { requireModelForVm } from '~/server/vm-models/offers';

import type { StoredRun } from './documents';
import { checkLines } from './lines';
import type { LineChecks } from './lines';
import { modelOf } from './split';
import type { SplitDependencies } from './split';

const VM = vmAddress({ machine: 'https://tower.example.test', folder: '/work/shop' });
const PACKAGED = { provider: 'packaged', modelId: 'agent', thinkingLevel: 'high' as const };
const LUNA = { ...PACKAGED, provider: 'openai-codex' };

const requireModel: LineChecks['requireModelForVm'] = (model) =>
  requireModelForVm(
    { whenLoaded: async () => {}, fromPackage: (provider) => provider === 'packaged' },
    model,
  );

it('refuses a part in a VM on a model from a Pi package before it starts', async () => {
  const checks = {
    projects: [],
    requireModelForVm: requireModel,
    peers: { other: () => ({}), identity: async () => undefined },
  } as unknown as LineChecks;

  const line = { id: 'part', title: 'Part', brief: 'Do it.', instance: VM };

  await expect(checkLines([{ ...line, model: PACKAGED }], checks, [])).rejects.toThrow(
    'a Pi package',
  );
  await checkLines([{ ...line, model: LUNA }], checks, []);
});

it.each([
  [VM, PACKAGED, undefined],
  [VM, LUNA, LUNA],
  ['https://mac.example.test', PACKAGED, PACKAGED],
])(
  'a part at %s takes its chat’s model along only when it can run there',
  async (url, own, kept) => {
    const dependencies = {
      requireModelForVm: requireModel,
      harness: () => ({
        snapshot: async () => ({ model: own, thinkingLevel: own.thinkingLevel }),
      }),
    } as unknown as SplitDependencies;

    const run = { instance: { url, name: 'There' } } as StoredRun;

    expect(await modelOf(dependencies, { id: 1 } as unknown as Conversation, run)).toEqual(kept);
  },
);
