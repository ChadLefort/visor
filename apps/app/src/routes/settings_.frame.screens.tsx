import { createFileRoute } from '@tanstack/react-router';

import { clientPage } from '~/web/router/client-page';
import { ScreensSearchSchema } from '~/web/settings/frame/screens-search';
import { ScreensPage } from '~/web/settings/frame/ScreensPage';

export const Route = createFileRoute('/settings_/frame/screens')({
  ...clientPage,
  validateSearch: ScreensSearchSchema,
  component: ScreensPage,
});
