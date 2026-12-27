import { createFileRoute } from '@tanstack/react-router';

import { ConnectorSearchSchema } from '~/web/bot/connector-search';
import { ConnectorsPanel } from '~/web/bot/ConnectorsPanel';

export const Route = createFileRoute('/_workspace/bot/connectors')({
  validateSearch: ConnectorSearchSchema,
  component: ConnectorsPanel,
});
