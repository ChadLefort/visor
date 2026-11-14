import { createFileRoute } from '@tanstack/react-router';

import { clientPage } from '@/web/router/client-page';
import { ScreensSearchSchema } from '@/web/settings/frame/screens-search';
import { ScreensPage } from '@/web/settings/frame/ScreensPage';

// Edit screens: a page of its own, outside Settings' column, for the room it needs.
export const Route = createFileRoute('/settings_/frame/screens')({
  ...clientPage,
  validateSearch: ScreensSearchSchema,
  component: ScreensPage,
});
