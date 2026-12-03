import { PasswordInput } from '@visor/ui/forms/PasswordField';
import { Form, Label, TextField } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        document.body.dataset.submitted = 'true';
      }}
    >
      <TextField name="password" type="password" autoComplete="current-password">
        <Label>Password</Label>
        <PasswordInput />
      </TextField>
      <TextField name="disabled" type="password" isDisabled>
        <Label>Disabled password</Label>
        <PasswordInput isDisabled />
      </TextField>
    </Form>
  </PreferencesProvider>,
);
