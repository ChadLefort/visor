import { join } from 'node:path';

import {
  type Instance,
  type InstanceColor,
  InstanceColorSchema,
  type InstanceIcon,
  InstanceIconSchema,
  InstanceNameSchema,
  InstanceSchema,
} from '@visor/shared/instances';
import * as z from 'zod/mini';

import type { DesktopInstance } from './interactions';

// The backend's settings file, read leniently: what isn't valid is left out.
const ConfigSchema = z.catch(
  z.object({
    settings: z.object({
      instanceName: z.catch(z.optional(InstanceNameSchema), undefined),
      instanceColor: z.catch(z.optional(InstanceColorSchema), undefined),
      instanceIcon: z.catch(z.optional(InstanceIconSchema), undefined),
      instances: z.catch(z.array(z.unknown()), []),
    }),
  }),
  { settings: { instances: [] } },
);

/** This instance's name and the others saved in Settings, read when the window opens. */
export const readDesktopInstances = async (
  root: string,
): Promise<{
  name?: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  instances: Instance[];
}> => {
  try {
    const config = ConfigSchema.parse(await Bun.file(join(root, 'config.json')).json());

    const { instanceName, instanceColor, instanceIcon, instances } = config.settings;

    return {
      ...(instanceName ? { name: instanceName } : {}),
      ...(instanceColor ? { color: instanceColor } : {}),
      ...(instanceIcon ? { icon: instanceIcon } : {}),
      instances: instances.flatMap((item) => {
        const instance = InstanceSchema.safeParse(item);

        return instance.success ? [instance.data] : [];
      }),
    };
  } catch {
    return { instances: [] };
  }
};

/** This Mac's backend first, so the window can always come home, then the others. */
export const desktopInstances = (
  origin: string,
  others: readonly Instance[],
  own: { name?: string; color?: InstanceColor; icon?: InstanceIcon } = {},
): DesktopInstance[] => [
  {
    name: own.name ?? 'This Mac',
    url: origin,
    ...(own.color ? { color: own.color } : {}),
    ...(own.icon ? { icon: own.icon } : {}),
  },
  ...others.filter((instance) => instance.url !== origin),
];
