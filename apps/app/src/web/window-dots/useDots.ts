import { backgroundOf } from '@visor/shared/appearance/themes';

import { useDashboardPart } from '~/web/data/dashboard';

export const useDots = () =>
  useDashboardPart(({ appearance }) => backgroundOf(appearance) === 'dots').data === true;
