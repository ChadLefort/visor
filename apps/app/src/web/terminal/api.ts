import { hc } from 'hono/client';

import type { TerminalsApp } from '@/server/terminals/route';

/** A shell's routes; its id goes in the path as it is, so it's encoded first. */
export const shellRoutes = (id: string) => {
  const param = { id: encodeURIComponent(id) };
  const routes = hc<TerminalsApp>('/api').terminals[':id'];

  return {
    open: (size: { cols: number; rows: number }) => routes.open.$post({ param, json: size }),
    input: (data: string) => routes.input.$post({ param, json: { data } }),
    resize: (size: { cols: number; rows: number }) => routes.resize.$post({ param, json: size }),
    close: () => routes.close.$post({ param }),
  };
};

export type ShellRoutes = ReturnType<typeof shellRoutes>;
