import { hostname as machineName } from 'node:os';

import { WorkflowControlError } from '@visor/shared/responses';
import {
  localLabel,
  networkHostname,
  SHORT_NAME,
  SHORT_NAME_MAX,
  shortNameFrom,
} from '@visor/shared/sharing/network-names';
import type { NameCheck } from '@visor/shared/sharing/sharing';

import type { Mdns } from './mdns';

const SUGGESTIONS = 5;

export const defaultShortName = (instanceName: string | undefined) =>
  shortNameFrom(instanceName ?? '') || shortNameFrom(localLabel(machineName())) || 'home';

export const createNameCheck = (
  mdns: Pick<Mdns, 'resolve'>,
  ownAddress: () => string | undefined,
) => {
  const taken = async (short: string) => {
    const mine = ownAddress();
    const answers = await mdns.resolve(networkHostname(short));

    return answers.some((address) => address !== mine);
  };

  return async (short: string): Promise<NameCheck> => {
    if (!SHORT_NAME.test(short)) {
      throw new WorkflowControlError(
        'invalid-request',
        'Use lower case letters, numbers and dashes.',
      );
    }

    if (!(await taken(short))) return { available: true };

    const base = short.replace(/-\d+$/, '');

    for (let index = 2; index < 2 + SUGGESTIONS; index++) {
      const suffix = `-${index}`;
      const candidate = `${base.slice(0, SHORT_NAME_MAX - suffix.length)}${suffix}`;

      if (!(await taken(candidate))) return { available: false, suggestion: candidate };
    }

    return { available: false };
  };
};
