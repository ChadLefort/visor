import { createContext } from 'react';
import type { SyntheticEvent } from 'react';

import type { SharingDraft } from './instances/sharing-draft';
import type { SectionProps } from './sections';

type SettingsDraftValue = {
  props: SectionProps;
  submit: (event?: SyntheticEvent) => Promise<void>;
  sharing: SharingDraft;
};

export const SettingsDraftContext = createContext<SettingsDraftValue | undefined>(undefined);
