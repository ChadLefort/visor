import { createContext } from 'react';
import type { FormEvent } from 'react';

import type { SharingDraft } from './instances/sharing-draft';
import type { SectionProps } from './sections';

type SettingsDraftValue = {
  props: SectionProps;
  submit: (event?: FormEvent) => Promise<void>;
  sharing: SharingDraft;
};

export const SettingsDraftContext = createContext<SettingsDraftValue | undefined>(undefined);
