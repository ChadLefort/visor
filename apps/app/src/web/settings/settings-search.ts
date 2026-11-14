import type { Section } from './sections';

type SettingsResult = { label: string; setting?: string };

export const searchSettings = (sections: readonly Section[], query: string) => {
  const term = query.trim().toLowerCase();

  if (!term) return [];

  const has = (text: string) => text.toLowerCase().includes(term);

  return sections.flatMap((section) => {
    const settings: SettingsResult[] = section.settings
      .filter(({ label }) => has(label))
      .map(({ id, label }) => ({ label, setting: id }));

    const named =
      (has(section.title) || (section.terms ?? []).some(has)) &&
      !settings.some(({ label }) => label === section.title);

    const results = named ? [{ label: section.title }, ...settings] : settings;

    return results.length ? [{ section, results }] : [];
  });
};
