import { useQueryClient } from '@tanstack/react-query';
import type { PushSettingsView } from '@visor/shared/push';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, use } from 'react';
import { Form, Switch } from 'react-aria-components';

import { useNotificationPreference } from '~/web/notifications/useNotifications';

import type { SettingsGroupProps } from './draft';
import { SettingsDraftContext } from './draft-context';
import { NotificationDevices } from './NotificationDevices';
import { PUSH_KEY, usePush, useSetApnsEnabled } from './push-hooks';
import { ReminderSettings } from './ReminderSettings';
import { InlineBone } from './SettingsBones';

const host = (url: string) => new URL(url).host;

const devicesText = ({ devices, forward }: PushSettingsView) => {
  if (forward)
    return `This machine forwards its notifications to ${host(forward)}, which delivers them to your devices.`;

  if (devices.length)
    return devices.length === 1 ? '1 device gets them.' : `${devices.length} devices get them.`;

  return 'No devices yet.';
};

const iphoneDescription = (data: PushSettingsView | undefined) => {
  if (data && !data.relayUrl) return 'Off on this server because it has no push relay URL.';

  if (data?.forward) return `Managed on ${host(data.forward)}. Turn it on there.`;

  return "Sends alerts and Live Activities to your iPhone through Visor's Cloudflare Worker relay and Apple. Alerts are encrypted for your phone, but the relay and Apple can read what a Live Activity shows: chat and ticket titles and run progress. The relay stores nothing, and Visor first hides what looks like a password, key or token.";
};

const SystemAlertsSwitch: FC = () => {
  const client = useQueryClient();
  const { enabled, pending, error, toggle } = useNotificationPreference();

  return (
    <>
      <Switch
        className="switch"
        name="push.system"
        data-setting-id="push.system"
        isSelected={enabled}
        onChange={() => {
          void toggle().finally(() => {
            void client.invalidateQueries({ queryKey: PUSH_KEY });
          });
        }}
        isDisabled={pending}
        data-setting-field
      >
        <span className="settings-switch-label" data-setting-label>
          <strong>System alerts</strong>
          <span>Show alerts on this device while Visor is in the background.</span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </Switch>
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </>
  );
};

const IphoneNotificationsSwitch: FC<{
  data: PushSettingsView | undefined;
  loading: boolean;
}> = ({ data, loading }) => {
  const toggle = useSetApnsEnabled();
  const relayAvailable = Boolean(data?.relayUrl);
  const forwarded = Boolean(data?.forward);

  return (
    <Switch
      className="switch"
      name="push.apns"
      data-setting-id="push.apns"
      isSelected={data?.apns === true}
      onChange={(enabled) => toggle.mutate(enabled)}
      isDisabled={loading || toggle.isPending || !relayAvailable || forwarded}
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>iPhone notifications</strong>
        <span>{iphoneDescription(data)}</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

// The system alerts, iPhone relay toggle, and reminder switches save as they go; the default
// reminder is part of the draft.
export const NotificationSettings: FC<SettingsGroupProps> = (group) => {
  const push = usePush();
  const draft = use(SettingsDraftContext);

  return (
    <Form className="settings-form" onSubmit={draft?.submit}>
      <fieldset className="settings-section">
        <legend>Notifications</legend>
        <p className="settings-section-description">
          Choose how this device and your iPhone notify you. {push.data && devicesText(push.data)}
          {push.isPending && <InlineBone chars={20} />}
        </p>
        {push.error && <ErrorNotice>{errorText(push.error)}</ErrorNotice>}
        {push.data?.error && <ErrorNotice>{push.data.error}</ErrorNotice>}
        <SystemAlertsSwitch />
        <IphoneNotificationsSwitch data={push.data} loading={push.isPending} />
        <ReminderSettings {...group} />
      </fieldset>
      <NotificationDevices devices={push.data?.devices} />
    </Form>
  );
};
