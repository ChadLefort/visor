import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { moodPet, type Pet, petFor, type PetMood } from './pick';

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

/** The pet a conversation shows while its model thinks or is on its way, unless pets are off here. */
export const useMoodPet = (provider: string | undefined, mood: PetMood): Pet | undefined =>
  use(UiPreferencesContext).pets ? moodPet(provider, mood) : undefined;
