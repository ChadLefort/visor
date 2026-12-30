import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';

import { openPage } from '~/web/testing/page.fixture';

import { DeployView } from './DeployView';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const root = createRootRoute({ component: DeployView });

await openPage(root, { client });
