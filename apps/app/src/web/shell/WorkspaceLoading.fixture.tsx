import { createRootRoute, createRoute } from '@tanstack/react-router';

import { markSwitched } from '~/web/pwa/launch-protocol.fixture';
import { openPage } from '~/web/testing/page.fixture';

import { WorkspaceLoading } from './WorkspaceLoading';

if (new URLSearchParams(location.search).has('switched')) markSwitched();

const root = createRootRoute();

const page = createRoute({
  getParentRoute: () => root,
  path: '/work',
  component: () => <WorkspaceLoading label="Connecting to Visor" />,
});

await openPage(root.addChildren([page]), { route: '/work' });
