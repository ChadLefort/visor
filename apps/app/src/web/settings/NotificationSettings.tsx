import type { PushSettingsView } from '@visor/shared/push';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Loading } from '@visor/ui/ui';
import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { usePush } from './push-hooks';
import { ReminderSettings } from './ReminderSettings';

const host = (url: string) => new URL(url).host;

const devicesText = ({ devices, forward }: PushSettingsView) => {
  if (devices) return devices === 1 ? '1 device gets them.' : `${devices} devices get them.`;

  if (forward) return `They go to ${host(forward)}, which leads.`;

  return 'No devices yet.';
};

// The devices and the reminder switches save as they go; the default reminder is part of the draft.
export const NotificationSettings: FC<SettingsGroupProps> = (group) => {
  const push = usePush();

  return (
    <fieldset className="settings-section">
      <legend>Notifications</legend>
      <p className="settings-section-description">
        Turn them on from the bell on each device.{push.data && ` ${devicesText(push.data)}`}
      </p>
      {push.error && <ErrorNotice>{errorText(push.error)}</ErrorNotice>}
      {push.data?.error && <ErrorNotice>{push.data.error}</ErrorNotice>}
      {!push.error && !push.data && <Loading label="Loading notifications" />}
      <ReminderSettings {...group} />
    </fieldset>
  );
};
