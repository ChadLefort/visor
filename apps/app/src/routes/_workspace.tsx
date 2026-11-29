import { createFileRoute } from '@tanstack/react-router';

import { App } from '~/web/dashboard/App';
import { clientPage } from '~/web/router/client-page';

export const Route = createFileRoute('/_workspace')({ ...clientPage, component: App });
