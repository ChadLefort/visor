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
export const AUTHENTICATION_KEY = ['authentication'] as const;
export const PASSKEYS_KEY = ['authentication', 'passkeys'] as const;
export const AUTH_METHODS_KEY = ['auth', 'methods'] as const;
export const DASHBOARD_KEY = ['dashboard'] as const;
export const NEEDS_KEY = ['needs'] as const;
export const snapshotKey = (key: string) => ['snapshot', key] as const;
export const modelCatalogKey = (key: string) => ['models', key] as const;
export const EXTENSION_PAIRINGS_KEY = ['browser-extension', 'pairings'] as const;
export const controlledTabsKey = (key: string) => ['browser-extension', 'tabs', key] as const;
