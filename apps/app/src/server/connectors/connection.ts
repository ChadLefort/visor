import type { Connection } from '@visor/shared/integrations/connection';

export const NOT_SET_UP: Connection = { state: 'off', text: 'Not set up' };

export const connected = (text: string, account?: string): Connection => ({
  state: 'on',
  text,
  ...(account ? { account } : {}),
});

export const failing = (text: string): Connection => ({ state: 'error', text });
