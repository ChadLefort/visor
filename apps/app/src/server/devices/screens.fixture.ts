import { createDeviceScreens } from './screens';
import type { Devices } from './service';

export const noDeviceScreens = () =>
  createDeviceScreens({ list: async () => ({ devices: [] }) } as unknown as Devices);
