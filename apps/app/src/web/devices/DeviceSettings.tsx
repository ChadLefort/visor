import { useQuery } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { skeleton } from '@visor/ui/feedback/Skeleton';
import { Fragment } from 'react';
import type { FC } from 'react';

import { TextBones } from '~/web/settings/SettingsBones';

import { devicesQuery } from './api';
import './assets/devices.css';

// Where each tool usually is, for its bone while it's looked for.
const USUAL_TOOLS = [
  ['Xcode', '/Applications/Xcode.app/Contents/Developer'],
  ['Android SDK', '/Users/you/Library/Android/sdk'],
  ['Device hub', 'expo-device-hub 0.0.0'],
] as const;

/** What the device panel found on this machine; nothing here to change. */
export const DeviceSettings: FC = () => {
  const devices = useQuery({ ...devicesQuery, refetchInterval: false });
  const tools = devices.data?.tools;

  return (
    <section className="settings-section" data-setting-id="devices.tools">
      <p className="settings-section-description">
        The device panel beside a conversation shows these. Visor finds Xcode and the Android SDK
        itself and runs the hub it ships with.
      </p>
      {devices.error && <ErrorNotice>{errorText(devices.error)}</ErrorNotice>}
      {devices.isPending && (
        <dl className="device-facts" {...skeleton('Checking')}>
          {USUAL_TOOLS.map(([name, usual]) => (
            <Fragment key={name}>
              <dt>{name}</dt>
              <dd>
                <TextBones text={usual} breakAnywhere />
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {tools && (
        <dl className="device-facts">
          <dt>Xcode</dt>
          <dd>{tools.xcode.path ?? tools.xcode.problem}</dd>
          <dt>Android SDK</dt>
          <dd>{tools.android.path ?? tools.android.problem}</dd>
          <dt>Device hub</dt>
          <dd>
            expo-device-hub {tools.hub.version}
            {tools.hub.running ? ', running' : ''}
          </dd>
        </dl>
      )}
    </section>
  );
};
