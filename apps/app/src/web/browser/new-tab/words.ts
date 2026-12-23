import { NEW_TAB_SECTIONS } from '@visor/shared/browser/new-tab-choices';
import type { NewTabSectionId } from '@visor/shared/browser/new-tab-choices';

export const sectionSettingId = <Id extends NewTabSectionId>(id: Id) => `newTab.${id}` as const;

type SectionInfo = { name: string; about: string; whenOff?: string };

export const sectionInfo = (id: NewTabSectionId): SectionInfo => {
  const info = NEW_TAB_SECTIONS.find((section) => section.id === id);

  if (!info) throw new Error(`No new tab section is called ${id}.`);

  return info;
};
