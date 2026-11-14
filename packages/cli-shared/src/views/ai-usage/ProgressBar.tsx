import { TextAttributes } from '@opentui/core';
import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useEffect, useRef, useState } from 'react';

type ProgressBarProps = {
  percentage: number | null;
  width?: number;
};

const DURATION_MS = 600;
const FRAME_MS = 16;
const DEFAULT_WIDTH = 20;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

export const ProgressBar = ({ percentage, width = DEFAULT_WIDTH }: ProgressBarProps) => {
  const hex = useHex();

  const color = getUsageColor(hex, percentage);
  const [animated, setDisplay] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (percentage === null || percentage <= 0) {
      return;
    }

    const target = Math.max(0, Math.min(100, percentage));
    const start = Date.now();

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - start;
      const progress = Math.min(elapsed / DURATION_MS, 1);
      const value = easeOut(progress) * target;

      setDisplay(value);

      if (progress >= 1 && timerRef.current) clearInterval(timerRef.current);
    }, FRAME_MS);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [percentage]);

  if (percentage === null) {
    return (
      <box flexDirection="row" gap={1} flexShrink={0}>
        <text fg={hex.muted}>{'░'.repeat(width)}</text>
        <text fg={hex.muted}>N/A</text>
      </box>
    );
  }

  const display = percentage <= 0 ? 0 : animated;
  const filled = Math.round((display * width) / 100);
  const empty = width - filled;
  const bar = `${'█'.repeat(filled)}${'░'.repeat(empty)}`;

  return (
    <box flexDirection="row" gap={1} flexShrink={0}>
      <text fg={color}>{bar}</text>
      <text fg={color} attributes={TextAttributes.BOLD}>
        {`${Math.round(display)}%`.padStart(4)}
      </text>
    </box>
  );
};
