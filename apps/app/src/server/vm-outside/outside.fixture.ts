import type { LinkView } from '@visor/shared/link/link';

import { createOutside } from './outside';
import type { OutsideRecords } from './records';

const unused = async () => {
  throw new Error('Nothing outside this VM is asked here.');
};

const noRecords: OutsideRecords = {
  ready: async () => {},
  all: () => [],
  isKept: () => false,
  keep: async () => {},
  settle: async () => {},
  forget: async () => {},
  note: async () => {},
  hopsFrom: () => 1,
  sandbox: async () => {},
  isSandboxed: () => false,
};

export const outsideFixture = (view: LinkView = { linked: false }) =>
  createOutside({
    records: noRecords,
    cronsVm: '/profile/vms/crons',
    view: () => view,
    listed: () => [],
    nameOf: () => undefined,
    tickets: async () => [],
    holds: async () => false,
    ask: unused,
    fetchBundle: unused,
    passing: () => ({ reach: unused }),
  });
