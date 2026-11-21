import { hostname as machineName } from 'node:os';

import {
  networkHostname,
  SHORT_NAME,
  SHORT_NAME_MAX,
  shortNameFrom,
} from '@visor/shared/network-names';
import { WorkflowControlError } from '@visor/shared/responses';
import { type NameCheck } from '@visor/shared/sharing';

import { type MdnsTools, resolveName } from './mdns';

const SUGGESTIONS = 5;

/** The short network name an instance starts with: its own name's, else the machine's. */
export const defaultShortName = (instanceName: string | undefined) =>
  shortNameFrom(instanceName ?? '') ||
  shortNameFrom(machineName().replace(/\.local$/, '')) ||
  'home';

/**
 * Whether a network name is free, asking the network who answers for it. This machine's own
 * answer, from its own advertisement, doesn't count.
 */
export const createNameCheck = (tools: MdnsTools, ownAddress: () => string | undefined) => {
  const taken = async (short: string) => {
    const mine = ownAddress();
    const answers = await resolveName(networkHostname(short), tools);

    return answers.some((address) => address !== mine);
  };

  return async (short: string): Promise<NameCheck> => {
    if (!SHORT_NAME.test(short))
      throw new WorkflowControlError(
        'invalid-request',
        'Use lower case letters, numbers and dashes.',
      );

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
