import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EditorPreferencesSchema, InstalledEditorsSchema } from '@visor/shared/code/editor';
import type { EditorPreferences } from '@visor/shared/code/editor';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useEditorBridge } from './native';

const KEY = ['desktop-editor-preferences'] as const;

const prepared = (value: EditorPreferences) => ({
  ...value,
  hosts: value.hosts.filter((host) => host.ssh || host.herdrMachine),
});

export const useEditorQuery = () => {
  const native = useEditorBridge();

  const query = useQuery({
    queryKey: KEY,
    enabled: Boolean(native),
    retry: false,
    queryFn: async () => {
      if (!native) throw new Error('Open the desktop app to choose an editor.');

      const [preferences, installed] = await Promise.all([
        native.preferences(),
        native.installed(),
      ]);

      if (
        !z.validate(EditorPreferencesSchema, preferences) ||
        !z.validate(InstalledEditorsSchema, installed)
      ) {
        throw new Error('Could not detect editors. Reopen Visor and try again.');
      }

      return { preferences, installed };
    },
  });

  return { native, query };
};

export const useEditorPreferences = () => {
  const { native, query } = useEditorQuery();
  const client = useQueryClient();
  const [draft, setDraft] = useState<EditorPreferences>();
  const value = draft ?? query.data?.preferences;
  const installed = query.data?.installed ?? [];

  const dirty = Boolean(
    draft && JSON.stringify(prepared(draft)) !== JSON.stringify(query.data?.preferences),
  );

  const validate = () => {
    if (!dirty || !value) return undefined;

    if (!z.validate(EditorPreferencesSchema, prepared(value))) {
      return 'Enter a valid SSH alias and Herdr machine name.';
    }

    if (!installed.includes(value.editor)) return 'Choose an installed editor.';

    return undefined;
  };

  const persist = async () => {
    if (!dirty || !value) return;

    const problem = validate();

    if (problem) throw new Error(problem);

    if (!native) throw new Error('The desktop editor connection is unavailable.');

    // The shared Save action must reach the native bridge before its user gesture expires.
    const result = await native.save(prepared(value));

    if (!z.validate(EditorPreferencesSchema, result)) {
      throw new Error('Visor returned invalid editor preferences.');
    }

    await client.cancelQueries({ queryKey: KEY });
    client.setQueryData(KEY, { preferences: result, installed });
    setDraft(undefined);
  };

  return {
    native,
    query,
    value,
    installed,
    dirty,
    change: setDraft,
    cancel: () => setDraft(undefined),
    validate,
    persist,
  };
};
