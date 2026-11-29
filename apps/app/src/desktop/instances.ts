import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
  InstanceSchema,
} from '@visor/shared/instances';
import type { Instance, InstanceColor, InstanceIcon, InstanceList } from '@visor/shared/instances';
import * as z from 'zod/mini';

import { readMachineSettings } from '~/server/settings/machine-settings';

import type { DesktopInstance } from './interactions';

const SettingsSchema = z.object({
  instanceName: z.catch(z.optional(InstanceNameSchema), undefined),
  instanceColor: z.catch(z.optional(InstanceColorSchema), undefined),
  instanceIcon: z.catch(z.optional(InstanceIconSchema), undefined),
  instances: z.catch(z.array(z.unknown()), []),
});

export const readDesktopInstances = async (root: string): Promise<InstanceList> => {
  const { instanceName, instanceColor, instanceIcon, instances } = z.parse(
    SettingsSchema,
    await readMachineSettings(root),
  );

  return {
    ...(instanceName ? { name: instanceName } : {}),
    ...(instanceColor ? { color: instanceColor } : {}),
    ...(instanceIcon ? { icon: instanceIcon } : {}),
    instances: instances.flatMap((item) => {
      const instance = InstanceSchema.safeParse(item);

      return instance.success ? [instance.data] : [];
    }),
  };
};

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
