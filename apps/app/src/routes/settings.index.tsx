import { createFileRoute } from '@tanstack/react-router';

import { SettingsIndex } from '@/web/settings/SettingsPage';

export const Route = createFileRoute('/settings/')({
  component: SettingsIndex,
});
