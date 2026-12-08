import type { BackupsView } from '@visor/shared/profile/backups';

const MB = 1024 ** 2;

export const backups: BackupsView = {
  available: true,
  beforeUpdates: true,
  keep: 3,
  build: '0.2.0 (bbbbbbbbb)',
  bootId: 'first-start',
  restarting: false,
  last: {
    action: 'backup',
    outcome: 'skipped',
    at: '2026-11-20T09:00:00.000Z',
    message: 'Under 1 GB of disk is free.',
  },
  backups: [
    {
      name: '20261120-090000-aaaaaaaaa',
      made: 'update',
      build: '0.1.0 (aaaaaaaaa)',
      at: '2026-11-20T09:00:00.000Z',
      size: 412 * MB,
    },
    { name: '20261101-080000', made: 'manual', at: '2026-11-01T08:00:00.000Z', size: 3 * MB },
  ],
};

export type Answer = (request: Request, pathname: string) => Response | undefined;

export const backupsBackend = ({
  initial = backups,
  answer,
}: { initial?: BackupsView; answer?: Answer } = {}) => {
  let view = initial;
  const sent: [string, unknown][] = [];

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (!pathname.startsWith('/api/backups')) return undefined;

    if (request.method !== 'GET') {
      sent.push([
        `${request.method} ${pathname}`,
        request.method === 'DELETE' ? null : await request.clone().json(),
      ]);
    }

    const refused = answer?.(request, pathname);

    if (refused) return refused;

    if (request.method === 'DELETE') {
      view = { ...view, backups: view.backups.filter((item) => !pathname.endsWith(item.name)) };
    } else if (request.method === 'PUT') view = { ...view, ...(await request.json()) };
    else if (request.method === 'POST') view = { ...view, bootId: 'next-start' };

    return Response.json(view);
  };

  return { handle, sent };
};
