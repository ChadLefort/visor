import { useQueryClient } from '@tanstack/react-query';
import type { PushSettingsView } from '@visor/shared/push';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, use } from 'react';
import { Form, Switch } from 'react-aria-components';

import { useNotificationPreference } from '@/web/notifications/useNotifications';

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

// What leaves this machine is said in full, since the relay's operator and Apple can read it.
const RELAY_SEES =
  'The relay and Apple get your device token and the words of each notification: chat and ticket titles, questions and their options, and the command or file an agent is waiting on. Visor masks what looks like a token, key or password first. The relay logs and stores nothing.';

const iphoneDescription = (data: PushSettingsView | undefined) => {
  if (data && !data.apnsRelay)
    return 'Disabled on this server because no push relay URL is configured.';

  if (data?.forward)
    return `Managed on ${host(data.forward)}. Turn this on in Settings there so forwarded alerts reach your iPhone through Visor's Cloudflare Worker relay. ${RELAY_SEES}`;

  return `Send alerts and Live Activities to the Visor iPhone app through Visor's Cloudflare Worker relay, so Apple can deliver them. ${RELAY_SEES}`;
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
  const relayAvailable = data?.apnsRelay === true;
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
