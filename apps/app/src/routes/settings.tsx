import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { clientPage } from '~/web/router/client-page';
import { availableModelCatalogOptions } from '~/web/runs/model/queries';
import { capabilitiesOptions, settingsOptions } from '~/web/settings/data';
import { pushOptions } from '~/web/settings/push-hooks';
import { SettingsPage } from '~/web/settings/SettingsPage';

export const Route = createFileRoute('/settings')({
  ...clientPage,
  loader: ({ context: { queryClient } }) => {
    void queryClient.query(settingsOptions).catch(noop);
    void queryClient.query(availableModelCatalogOptions).catch(noop);
    void queryClient.query(pushOptions).catch(noop);
    void queryClient.query(capabilitiesOptions).catch(noop);
  },
  component: SettingsPage,
});
