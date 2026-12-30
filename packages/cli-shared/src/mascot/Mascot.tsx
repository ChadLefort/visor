import type { Gaze } from '@visor/brand/dither/eye';
import { FRAME_MS, useFrame } from '@visor/cli-shared/components/frames';
import { usePageCovered } from '@visor/cli-shared/popup/page-cover';
import { useHex } from '@visor/cli-shared/theme/colors';

import { eyeDots } from './eye-dots';
import { eyeImage } from './eye-image';
import type { GazeAt } from './gaze';
import { useShowsImages } from './terminal-images';

const LEAST_ROWS = 8;

type EyeProps = { rows: number; gaze: Gaze; t: number };

const DotEye = ({ rows, gaze, t }: EyeProps) => (
  <box flexDirection="column" flexShrink={0}>
    {eyeDots(useHex(), rows, gaze, t).map((line, row) => (
      <text key={row}>
        {line.map(({ char, fg }, column) => (
          <span key={column} fg={fg}>
            {char}
          </span>
        ))}
      </text>
    ))}
  </box>
);

const ImageEye = ({ rows, gaze, t }: EyeProps) => (
  <image source={eyeImage(useHex(), gaze, t)} width={rows * 2} height={rows} flexShrink={0} />
);

type MascotProps = { rows: number; gazeAt: GazeAt };

export const Mascot = ({ rows, gazeAt }: MascotProps) => {
  const image = useShowsImages();
  const covered = usePageCovered();
  // oxlint-disable-next-line visor/comments -- a terminal draws an image's cells empty, so a popup's shade blends darker there, while dots dim like the rest of the page
  const Eye = image && !covered ? ImageEye : DotEye;
  const t = (useFrame() * FRAME_MS) / 1000;

  if (rows < LEAST_ROWS) return null;

  return (
    <box alignItems="center" flexShrink={0}>
      <Eye rows={rows} gaze={gazeAt(t)} t={t} />
    </box>
  );
};
