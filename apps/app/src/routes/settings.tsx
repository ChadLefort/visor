import { createFileRoute } from '@tanstack/react-router';

import { clientPage } from '@/web/router/client-page';
import { availableModelCatalogOptions } from '@/web/runs/model/queries';
import { capabilitiesOptions, settingsOptions } from '@/web/settings/data';
import { pushOptions } from '@/web/settings/push-hooks';
import { SettingsPage } from '@/web/settings/SettingsPage';

// Each section is a page of its own under this one, which keeps the draft while moving between them.
export const Route = createFileRoute('/settings')({
  ...clientPage,
  // The model, notification and capability groups render only once the settings arrive, so their
  // own reads start with the page rather than after.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(settingsOptions);
    void queryClient.prefetchQuery(availableModelCatalogOptions);
    void queryClient.prefetchQuery(pushOptions);
    void queryClient.prefetchQuery(capabilitiesOptions);
  },
  component: SettingsPage,
});
