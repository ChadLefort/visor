import { createFileRoute } from '@tanstack/react-router';

import { CustomizeHomeSearchSchema } from '~/web/home/customize/customize-search';
import { CustomizeHome } from '~/web/home/customize/CustomizeHome';
import { clientPage } from '~/web/router/client-page';

// Customize Home: a page of its own, outside Settings' column, for the room its preview needs.
export const Route = createFileRoute('/settings_/home')({
  ...clientPage,
  validateSearch: CustomizeHomeSearchSchema,
  component: CustomizeHome,
});
