import { createFileRoute } from '@tanstack/react-router';

import { CustomizeHomeSearchSchema } from '~/web/home/customize/customize-search';
import { CustomizeHome } from '~/web/home/customize/CustomizeHome';
import { clientPage } from '~/web/router/client-page';

export const Route = createFileRoute('/settings_/home')({
  ...clientPage,
  validateSearch: CustomizeHomeSearchSchema,
  component: CustomizeHome,
});
