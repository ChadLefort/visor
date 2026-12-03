import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import './assets/settings.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { CalendarSettings } from './CalendarSettings';
import { settingsFixture } from './fixtures.test-utils';

export const CalendarSettingsFixture = ({
  onValue,
}: {
  onValue: (value: SettingsValues) => void;
}) => {
  const [value, setValue] = useState<SettingsValues>(settingsFixture.settings);

  useEffect(() => {
    onValue(value);
  }, [value, onValue]);

  return (
    <form className="settings-form">
      <CalendarSettings
        value={value}
        disabled={false}
        onChange={(change) => setValue((current) => ({ ...current, ...change }))}
      />
    </form>
  );
};

const element = document.getElementById('root');

if (element) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <CalendarSettingsFixture onValue={() => undefined} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
