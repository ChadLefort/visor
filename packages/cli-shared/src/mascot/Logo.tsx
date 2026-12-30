import { MASCOT_REACH } from '@visor/brand/intro';
import { FRAME_MS, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { GazeAt } from './gaze';
import { imageMarkSize, isDarkColor, mascotImage, scanMarkEye } from './mark-image';
import { Mascot } from './Mascot';
import { useCellAspect, useShowsImages } from './terminal-images';

const MOST_DOT_ROWS = 12;

const scanning: GazeAt = (t) => ({ x: scanMarkEye(t * 1000) / MASCOT_REACH, y: 0 });

type LogoProps = { width: number; height: number };

export const Logo = ({ width, height }: LogoProps) => {
  const hex = useHex();
  const size = imageMarkSize(width, height, useCellAspect());
  const eye = scanMarkEye(useFrame() * FRAME_MS);

  if (!useShowsImages()) {
    return <Mascot rows={Math.min(MOST_DOT_ROWS, height)} gazeAt={scanning} />;
  }

  return (
    <box alignItems="center" flexShrink={0}>
      <image
        source={mascotImage(hex.primary, eye, isDarkColor(hex.panel))}
        width={size.width}
        height={size.height}
      />
    </box>
  );
};
