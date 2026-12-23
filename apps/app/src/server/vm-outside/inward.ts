import type { LinkedReport, LinkMember } from '@visor/shared/link/link';
import { machineOf, OWN_MACHINE, vmAddress } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';

import type { InstanceRoute } from '~/server/chats/instance-route';
import type { LinkedRunBundleRequest } from '~/server/orchestration/linked-runs';
import { guestBundle } from '~/server/vm-runs/guest-bundle';
import { GUEST_REPORTS_PATH } from '~/server/vm-visors/guest-route';
import type { Passing } from '~/server/vm-visors/passing';
import { post } from '~/server/vm-visors/start-post';

import type { CallsOptions } from './calls';
import { placeOf } from './places';
import type { OutsideRecords, Work } from './records';

export type InwardOptions = Pick<CallsOptions, 'asking'> & {
  records: OutsideRecords;
  passing: () => Pick<Passing, 'reach'>;
  fetchBundle: InstanceRoute['fetchBundle'];
  nameOf: (address: string) => string | undefined;
};

export type BundleAsk = { caller: string; request: LinkedRunBundleRequest };

const isBundleOf = (work: Work, { origin, run, exec }: LinkedRunBundleRequest) =>
  work.origin === origin &&
  (exec
    ? work.kind === 'exec' && work.id === run
    : work.kind === 'run' && (work.id === run || work.carried === run));

const reaching = async ({ passing }: InwardOptions, vm: string) =>
  passing()
    .reach(vm, false)
    .catch((error: unknown) => {
      throw error instanceof RequestError && error.code === 'vm-stopped'
        ? new RequestError('unavailable', error.message)
        : error;
    });

const reportInto = async (
  options: InwardOptions,
  vm: string,
  machine: LinkMember,
  { vm: folder, ...report }: LinkedReport,
) => {
  await options.records.ready();

  const address = folder ? vmAddress({ folder, machine: machine.url }) : machine.url || OWN_MACHINE;

  const started = options.records
    .all(vm)
    .filter(
      (work) => work.kind === 'chat' && work.origin === report.origin && work.address === address,
    );

  if (!started.some(({ key }) => key === report.chat.key)) {
    throw started.some(({ key }) => key === undefined)
      ? new RequestError('unavailable', 'That chat is still starting.')
      : new RequestError('not-found', 'No conversation in that VM started this chat.');
  }

  const caller = { url: placeOf(vm, address), name: options.nameOf(address) ?? machine.name };

  const answer = await post(await reaching(options, vm), GUEST_REPORTS_PATH, {
    caller,
    request: report,
  });

  if (report.removed) {
    for (const work of started) {
      if (work.key === report.chat.key) await options.records.settle(work, true);
    }
  }

  return answer;
};

export const createInward = (options: InwardOptions) => ({
  reportInto: (vm: string, machine: LinkMember, report: LinkedReport) =>
    reportInto(options, vm, machine, report),
  fetchOutside: async (vm: string, { caller, request }: BundleAsk) => {
    await options.records.ready();

    const work = options.records
      .all(vm)
      .find(
        (each) =>
          each.kind === 'run' && isBundleOf(each, request) && placeOf(vm, each.address) === caller,
      );

    return (
      work &&
      ((dest: string) => options.fetchBundle(work.address, request, dest, options.asking(vm)))
    );
  },
  bundleOutOf: async (vm: string, machine: LinkMember, request: LinkedRunBundleRequest) => {
    await options.records.ready();

    const work = options.records
      .all(vm)
      .find((each) => isBundleOf(each, request) && machineOf(each.address) === machine.url);

    return (
      work &&
      guestBundle(() => reaching(options, vm), {
        caller: { url: placeOf(vm, machineOf(work.address)), name: machine.name },
        request,
      })
    );
  },
});
