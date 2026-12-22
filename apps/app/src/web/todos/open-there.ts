import { keyPage } from '@visor/shared/navigation/web-shell';

import { switchInstance } from '~/web/instances/useInstances';

export const openThere = (url: string, key: string, name: string) =>
  switchInstance(url, keyPage(key), name).catch(() => false);
