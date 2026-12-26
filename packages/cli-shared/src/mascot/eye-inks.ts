import { sentinelInks } from '@visor/brand/dither/inks';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { channels } from '@visor/shared/appearance/themes';

export const eyeInks = ({ panel, text, muted, primary }: CliColors) =>
  sentinelInks({
    page: channels(panel),
    text: channels(text),
    dim: channels(muted),
    accent: channels(primary),
  });
