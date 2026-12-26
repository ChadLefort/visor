import { useRenderer } from '@opentui/react';
import type { Gaze } from '@visor/brand/dither/eye';
import { FRAME_MS, useFrame } from '@visor/cli-shared/components/frames';
import { usePageCovered } from '@visor/cli-shared/popup/page-cover';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { eyeDots } from './eye-dots';
import { eyeImage, showsImages } from './eye-image';
import type { GazeAt } from './gaze';
import { markImage } from './mark-image';

const LEAST_ROWS = 8;
const MOST_MARK_ROWS = 8;

const useShowsImages = () => {
  const renderer = useRenderer();

  const subscribe = useCallback(
    (changed: () => void) => {
      renderer.on('capabilities', changed);
      renderer.on('resize', changed);

      return () => {
        renderer.off('capabilities', changed);
        renderer.off('resize', changed);
      };
    },
    [renderer],
  );

  return useSyncExternalStore(subscribe, () =>
    showsImages(renderer.capabilities, Boolean(renderer.resolution)),
  );
};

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

export const EyePicture = ({ rows, gaze, t }: EyeProps) => (
  <image source={eyeImage(useHex(), gaze, t)} width={rows * 2} height={rows} flexShrink={0} />
);

export const MarkPicture = ({ rows, gaze }: EyeProps) => {
  const tall = Math.min(MOST_MARK_ROWS, rows - 2);

  return <image source={markImage(useHex(), gaze)} width={tall * 2} height={tall} flexShrink={0} />;
};

type MascotProps = { rows: number; gazeAt: GazeAt; Picture: (props: EyeProps) => ReactNode };

export const Mascot = ({ rows, gazeAt, Picture }: MascotProps) => {
  const image = useShowsImages();
  const covered = usePageCovered();
  // oxlint-disable-next-line visor/comments -- a terminal draws an image's cells empty, so a popup's shade blends darker there
  // Dots dim like the rest of the page.
  const Eye = image && !covered ? Picture : DotEye;
  const t = (useFrame() * FRAME_MS) / 1000;

  if (rows < LEAST_ROWS) return null;

  return (
    <box height={rows} alignItems="center" justifyContent="flex-end" flexShrink={0}>
      <Eye rows={rows} gaze={gazeAt(t)} t={t} />
    </box>
  );
};
