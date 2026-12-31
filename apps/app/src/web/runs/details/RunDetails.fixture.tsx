import { QueryClient, useQuery } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { snapshotOptions } from '~/web/data/snapshots';
import { RunHeader } from '~/web/runs/header/RunHeader';
import { openPage } from '~/web/testing/page.fixture';

import { EvidencePanel } from './RunDetails';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = snapshotOptions('chat-fixture');

const Fixture = () => {
  const { data } = useQuery(options);

  if (!data) return null;

  return (
    <main>
      <RunHeader ticket={data.ticket} />
      <EvidencePanel snapshot={data} />
    </main>
  );
};

const root = createRootRoute({
  component: () => (
    <>
      <Fixture />
      <Toasts />
    </>
  ),
});

await openPage(root, { client });
