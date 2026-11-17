import { useQuery } from '@tanstack/react-query';
import { mentionInstances } from '@visor/shared/mentions';

import { linkOptions } from '@/web/settings/instances/link-hooks';

/** The owner's other linked instances, each with its name, color and icon from Settings. */
export const useLinkedInstances = () =>
  useQuery({ ...linkOptions, select: mentionInstances, staleTime: 60_000 }).data;

/** A linked instance by its address, or none while the link loads or once it's left the group. */
export const useLinkedInstance = (url: string | undefined) =>
  useLinkedInstances()?.find((member) => member.url === url);
