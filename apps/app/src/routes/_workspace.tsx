import { createFileRoute } from '@tanstack/react-router';

import { App } from '~/web/dashboard/App';
import { clientPage } from '~/web/router/client-page';

// Every view shares the workspace: sidebar, top bar and terminal. The path picks the view.
export const Route = createFileRoute('/_workspace')({ ...clientPage, component: App });
