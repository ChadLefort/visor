import type { PushSettingsView } from '@visor/shared/push';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, use } from 'react';
import { Form } from 'react-aria-components';

import { ApnsKeySettings } from './ApnsKeySettings';
import type { SettingsGroupProps } from './draft';
import { SettingsDraftContext } from './draft-context';
import { usePush } from './push-hooks';
import { ReminderSettings } from './ReminderSettings';
import { InlineBone } from './SettingsBones';

const host = (url: string) => new URL(url).host;

const devicesText = ({ devices, forward }: PushSettingsView) => {
  if (devices) return devices === 1 ? '1 device gets them.' : `${devices} devices get them.`;

  if (forward) return `They go to ${host(forward)}, which leads.`;

  return 'No devices yet.';
};

// The devices and the reminder switches save as they go; the default reminder is part of the draft.
// The iPhone's push key is a form of its own beside it.
export const NotificationSettings: FC<SettingsGroupProps> = (group) => {
  const push = usePush();
  const draft = use(SettingsDraftContext);

  return (
    <>
      <Form className="settings-form" onSubmit={draft?.submit}>
        <fieldset className="settings-section">
          <legend>Notifications</legend>
          <p className="settings-section-description">
            Turn them on from the bell on each device. {push.data && devicesText(push.data)}
            {push.isPending && <InlineBone chars={20} />}
          </p>
          {push.error && <ErrorNotice>{errorText(push.error)}</ErrorNotice>}
          {push.data?.error && <ErrorNotice>{push.data.error}</ErrorNotice>}
          <ReminderSettings {...group} />
        </fieldset>
      </Form>
      <ApnsKeySettings />
    </>
  );
};
