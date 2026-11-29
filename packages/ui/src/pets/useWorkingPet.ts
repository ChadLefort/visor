import { use } from 'react';

import { UiPreferencesContext } from '../preferences/context';
import { petFor } from './pick';
import type { Pet } from './pick';

export const useWorkingPet = (
  status: string,
  provider: string | undefined,
  key: string,
): Pet | undefined => {
  const on = use(UiPreferencesContext).pets;

  return on && status === 'running' ? petFor(provider, key) : undefined;
};
