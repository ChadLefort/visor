import { createFileRoute } from '@tanstack/react-router';

import { requireSection, SectionSearchSchema } from '~/web/settings/routes';
import { preloadSectionPage } from '~/web/settings/section-pages';
import { SectionPage } from '~/web/settings/SectionPage';

export const Route = createFileRoute('/settings/$section')({
  // The loader lists every section's page, so it loads with the page rather than with every route.
  codeSplitGroupings: [['loader', 'component']],
  validateSearch: SectionSearchSchema,
  beforeLoad: requireSection,
  loader: preloadSectionPage,
  component: SectionPage,
});
