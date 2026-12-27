import { getLogger } from '@logtape/logtape';
import {
  InstanceColorSchema,
  InstanceIconSchema,
  InstanceNameSchema,
  InstanceSchema,
} from '@visor/shared/link/instances';
import type {
  Instance,
  InstanceColor,
  InstanceIcon,
  InstanceList,
} from '@visor/shared/link/instances';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { readMachineSettings } from '~/server/settings/machine-settings';

import type { DesktopInstance } from './interactions';

const logger = getLogger(['visor', 'desktop', 'instances']);

const reportSkipped = reportOnce();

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
    instances: keepValid(instances, InstanceSchema, ({ index, problem }) => {
      reportSkipped([index, problem], () => {
        logger.warning('Saved instance {index} was skipped: {problem}', { index, problem });
      });
    }),
  };
};

export const desktopInstances = (
  origin: string,
  others: readonly Instance[],
  own: { name?: string; color?: InstanceColor; icon?: InstanceIcon } = {},
): DesktopInstance[] => [
  {
    name: own.name ?? 'This computer',
    url: origin,
    ...(own.color ? { color: own.color } : {}),
    ...(own.icon ? { icon: own.icon } : {}),
  },
  ...others.filter((instance) => instance.url !== origin),
];
