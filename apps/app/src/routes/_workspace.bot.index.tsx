import { createFileRoute } from '@tanstack/react-router';

import { OverviewPanel } from '~/web/bot/overview/OverviewPanel';

export const Route = createFileRoute('/_workspace/bot/')({ component: OverviewPanel });
