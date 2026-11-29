import { createContext, type FormEvent } from 'react';

import type { SharingDraft } from './instances/sharing-draft';
import type { SectionProps } from './sections';

type SettingsDraftValue = {
  props: SectionProps;
  submit: (event?: FormEvent) => Promise<void>;
  /** The network name and own address being edited, which Save sends to sharing. */
  sharing: SharingDraft;
};

/** The settings being edited, which every section's page shares until it's saved or discarded. */
export const SettingsDraftContext = createContext<SettingsDraftValue | undefined>(undefined);
