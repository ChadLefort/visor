import type { SettingsValues } from '@visor/shared/settings';

export const optionalText = (value: string) => (value.trim() ? value : undefined);

export const prepareSettings = (value: SettingsValues): SettingsValues => {
  // A row left blank is one that was added and never filled in.
  const instances = value.instances?.flatMap(({ name, url, ...badge }) =>
    name.trim() || url.trim()
      ? [{ name: name.trim(), url: url.trim().replace(/\/$/, ''), ...badge }]
      : [],
  );

  return {
    ...value,
    instances: instances?.length ? instances : undefined,
    instanceName: value.instanceName?.trim() || undefined,
  };
};
