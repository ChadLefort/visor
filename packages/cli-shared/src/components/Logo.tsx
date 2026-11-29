import { halfBlocks } from '@visor/cli-shared/theme/logo';
import type { Pixel } from '@visor/cli-shared/theme/logo';

export const Logo = ({ pixels }: { pixels: Pixel[][] }) => (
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
