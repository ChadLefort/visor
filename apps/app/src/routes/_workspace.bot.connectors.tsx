import { createFileRoute } from '@tanstack/react-router';

import { ConnectorsPanel } from '~/web/bot/connectors/ConnectorsPanel';

export const Route = createFileRoute('/_workspace/bot/connectors')({ component: ConnectorsPanel });
