import type { Device, DevicePlatform } from '@visor/shared/devices';
import { hasFields, isRecordOf, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { setSidePaneOpen, useSidePaneOpen } from '~/web/runs/side-panes/state';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';

// A phone's screen, width over height, until a device shows its own: iPhone 17's and a Pixel's.
const SCREEN_SHAPES: Record<DevicePlatform, number> = { ios: 1206 / 2622, android: 1080 / 2400 };

type DevicePanels = {
  device?: string;
  shapes?: Partial<Record<string, number>>;
};

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export const devicePanels = persistedStore<DevicePanels>({
  key: 'visor:devices:panels',
  defaults: {},
  accept: (value): value is DevicePanels =>
    hasFields(value, {
      device: (field) => typeof field === 'string',
      shapes: (field) => isRecordOf(field, isSize),
    }),
});

export const chooseDevice = (device: string) => devicePanels.setState({ device });

export const rememberShape = (device: string, shape: number) => {
  const { shapes } = latest(devicePanels);

  if (shapes?.[device] !== shape) devicePanels.setState({ shapes: { ...shapes, [device]: shape } });
};

export const useScreenShape = (device?: Pick<Device, 'id' | 'platform'>) =>
  useStore(
    devicePanels,
    (state) => (device && state.shapes?.[device.id]) ?? SCREEN_SHAPES[device?.platform ?? 'ios'],
  );

export const closeDevice = (ticketKey: string) => setSidePaneOpen('device', ticketKey, false);

export const useDeviceVisibility = (ticketKey: string): SidePaneVisibility => {
  const shown = useSidePaneOpen('device', ticketKey) === true;

  return {
    shown,
    label: shown ? 'Close device' : 'Open device',
    toggle: () => setSidePaneOpen('device', ticketKey, !shown),
  };
};
