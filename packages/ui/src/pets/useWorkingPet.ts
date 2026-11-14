import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { pacingPet, type Pet, petFor } from './pick';

/**
 * The pet a running conversation shows in place of the spinner, unless the owner turned pets off on
 * this device. A row that shows one drops its provider mark, since the pet already says who it is.
 */
export const useWorkingPet = (
  status: string,
  provider: string | undefined,
  key: string,
): Pet | undefined => {
  const on = use(UiPreferencesContext).pets;

  return on && status === 'running' ? petFor(provider, key) : undefined;
};

/** The pet that paces over a conversation's heading while its model thinks, unless pets are off here. */
export const usePacingPet = (provider: string | undefined): Pet | undefined =>
  use(UiPreferencesContext).pets ? pacingPet(provider) : undefined;
