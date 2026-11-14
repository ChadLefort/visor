import { createFileRoute } from '@tanstack/react-router';

import { UsageView } from '@/web/usage/UsageView';

export const Route = createFileRoute('/_workspace/usage')({ component: UsageView });
