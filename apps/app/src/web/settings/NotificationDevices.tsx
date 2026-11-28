import type { PushDeviceView } from '@visor/shared/push';
import { relativeTime } from '@visor/ui/display-time';
import { range, skeleton } from '@visor/ui/Skeleton';
import { Trash2 } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useRemovePushDevice } from './push-hooks';
import { useRememberCounts, useRememberedCount } from './remembered-counts';
import { InlineBone } from './SettingsBones';

const COUNT = 'pushDevices';

const deviceName = ({ kind, service }: PushDeviceView) =>
  kind === 'phone' ? 'iPhone app' : `Browser through ${service}`;

type DeviceRowProps = {
  /** None while the list loads, when the row is bones around a Remove that can't be pressed yet. */
  device?: PushDeviceView;
  disabled: boolean;
  onRemove: (id: string) => void;
};

const DeviceRow: FC<DeviceRowProps> = ({ device, disabled, onRemove }) => (
  <li className="settings-link">
    <div className="settings-link-row">
      <div className="settings-link-name">
        <strong>{device ? deviceName(device) : <InlineBone chars={10} />}</strong>
        {device ? (
          device.addedAt && <span>Added {relativeTime(device.addedAt)}</span>
        ) : (
          <span>
            <InlineBone chars={16} />
          </span>
        )}
      </div>
      <div className="settings-actions">
        <Button
          className="button button-quiet settings-link-remove"
          aria-label={device ? `Remove ${deviceName(device)}` : undefined}
          isDisabled={disabled || !device}
          onPress={() => device && onRemove(device.id)}
        >
          <Trash2 size={15} aria-hidden="true" />
          Remove
        </Button>
      </div>
    </div>
  </li>
);

/**
 * The browsers and phones that get notifications, each with a way to stop sending to it. While
 * they load it shows as many rows as there were last time.
 */
export const NotificationDevices: FC<{ devices: PushDeviceView[] | undefined }> = ({ devices }) => {
  const remove = useRemovePushDevice();
  const last = useRememberedCount(COUNT, 0);

  useRememberCounts(devices && { [COUNT]: devices.length });

  if (!(devices?.length ?? last)) return null;

  return (
    <fieldset className="settings-section">
      <legend>Devices</legend>
      {devices ? (
        <ul className="settings-links" aria-label="Devices that get notifications">
          {devices.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              disabled={remove.isPending}
              onRemove={remove.mutate}
            />
          ))}
        </ul>
      ) : (
        <ul className="settings-links" {...skeleton('Loading devices')}>
          {range(last).map((index) => (
            <DeviceRow key={index} disabled onRemove={remove.mutate} />
          ))}
        </ul>
      )}
    </fieldset>
  );
};
