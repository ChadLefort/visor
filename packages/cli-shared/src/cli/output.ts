import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export const fail = (message: string, hint?: string) => {
  if (hint) console.error(colors.warn(`${icons.lightbulb} ${hint}`));

  console.error(colors.error(`${icons.error} ${message}`));

  return 1;
};

export const succeed = (message: string) => {
  console.log(colors.success(`${icons.success} ${message}`));

  return 0;
};
