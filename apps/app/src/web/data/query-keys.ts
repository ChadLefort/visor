import type { SettingsValues } from '@visor/shared/settings/settings';

declare module '@tanstack/react-query' {
  interface Register {
    /** The settings a query reads, so saving a change to any of them reads the query again. */
    queryMeta: {
      settings?: readonly (keyof SettingsValues)[];
      links?: true;
    };
  }
}

export const SESSION_KEY = ['session'] as const;
export const DASHBOARD_KEY = ['dashboard'] as const;
export const NEEDS_KEY = ['needs'] as const;
export const snapshotKey = (key: string) => ['snapshot', key] as const;
export const MODEL_CATALOGS_KEY = ['models'] as const;
export const modelCatalogKey = (key: string) => [...MODEL_CATALOGS_KEY, key] as const;
export const controlledTabsKey = (key: string) => ['browser-extension', 'tabs', key] as const;
export const EXTENSION_RECEIVER_KEY = ['browser-extension', 'receiver'] as const;
export const CONVERSATIONS_EXIST_KEY = ['conversations', 'exist'] as const;
