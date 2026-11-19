import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/settings/assets/settings.css';

import { BrowserExtensionSettings } from './BrowserExtensionSettings';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

/** The section inside the settings form, which can be closed and opened again. */
export const BrowserExtensionSettingsFixture = () => {
  const [visible, setVisible] = useState(true);
  const [submissions, setSubmissions] = useState(0);

  return (
    <>
      <Button onPress={() => setVisible(!visible)}>Toggle settings</Button>
      <output aria-label="Settings saves">{submissions}</output>
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmissions(submissions + 1);
        }}
      >
        {visible && <BrowserExtensionSettings />}
      </Form>
    </>
  );
};

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <BrowserExtensionSettingsFixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
