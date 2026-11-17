import { createContext, type FormEvent } from 'react';

import type { SectionProps } from './sections';

type SettingsDraftValue = { props: SectionProps; submit: (event?: FormEvent) => Promise<void> };

/** The settings being edited, which every section's page shares until it's saved or discarded. */
export const SettingsDraftContext = createContext<SettingsDraftValue | undefined>(undefined);
