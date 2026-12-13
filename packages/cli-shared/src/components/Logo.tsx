import { useRenderer } from '@opentui/react';
import { useHex } from '@visor/cli-shared/theme/colors';
import {
  cellAspectRatio,
  halfBlocks,
  imageMarkSize,
  isDarkColor,
  markPixels,
  markSize,
  mascotImage,
  scanEye,
  scanMarkEye,
  supportsPixelLogo,
} from '@visor/cli-shared/theme/logo';
import type { Pixel } from '@visor/cli-shared/theme/logo';
import { useCallback, useSyncExternalStore } from 'react';

const HalfBlockLogo = ({ pixels }: { pixels: Pixel[][] }) => (
  <box flexDirection="column" flexShrink={0}>
    {halfBlocks(pixels).map((line, y) => (
      <text key={y}>
        {line.map((cell, x) => (
          <span key={x} fg={cell.fg} bg={cell.bg}>
            {cell.char}
          </span>
        ))}
      </text>
    ))}
  </box>
);

type LogoProps = {
  width: number;
  height: number;
  elapsed: number;
};

export const Logo = ({ width, height, elapsed }: LogoProps) => {
  const hex = useHex();
  const renderer = useRenderer();

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      renderer.on('capabilities', onStoreChange);
      renderer.on('resize', onStoreChange);

      return () => {
        renderer.off('capabilities', onStoreChange);
        renderer.off('resize', onStoreChange);
      };
    },
    [renderer],
  );

  const pixelMode = useSyncExternalStore(subscribe, () =>
    supportsPixelLogo(renderer.capabilities, Boolean(renderer.resolution)),
  );

  const cellAspect = useSyncExternalStore(subscribe, () =>
    cellAspectRatio(renderer.resolution, renderer.terminalWidth, renderer.terminalHeight),
  );

  if (pixelMode) {
    const size = imageMarkSize(width, height, cellAspect);
    const source = mascotImage(hex.primary, scanMarkEye(elapsed), isDarkColor(hex.panel));

    return <image source={source} width={size.width} height={size.height} fit="fit" />;
  }

  const size = markSize(width, height);

  return <HalfBlockLogo pixels={markPixels(hex.primary, size, scanEye(elapsed, size))} />;
};
