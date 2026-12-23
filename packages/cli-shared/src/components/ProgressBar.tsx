import { TextAttributes } from '@opentui/core';
import { useEffect, useEffectEvent, useState } from 'react';

const DURATION_MS = 600;
const FRAME_MS = 16;

const easeOut = (t: number) => 1 - (1 - t) ** 3;

const useFilling = (percentage: number | null) => {
  const [shown, setShown] = useState(0);
  const shownNow = useEffectEvent(() => shown);

  useEffect(() => {
    if (percentage === null) return;

    const from = shownNow();
    const target = Math.max(0, Math.min(100, percentage));
    const start = Date.now();

    const timer = setInterval(() => {
      const progress = Math.min((Date.now() - start) / DURATION_MS, 1);

      setShown(from + easeOut(progress) * (target - from));

      if (progress >= 1) clearInterval(timer);
    }, FRAME_MS);

    return () => clearInterval(timer);
  }, [percentage]);

  return percentage === null ? 0 : shown;
};

type ProgressBarProps = { percentage: number | null; width: number; color: string };

export const ProgressBar = ({ percentage, width, color }: ProgressBarProps) => {
  const shown = useFilling(percentage);
  const filled = Math.round((shown * width) / 100);
  const value = percentage === null ? 'N/A' : `${Math.round(shown)}%`;

  return (
    <box flexDirection="row" gap={1} flexShrink={0}>
      <text fg={color}>{`${'█'.repeat(filled)}${'░'.repeat(width - filled)}`}</text>
      <text fg={color} attributes={TextAttributes.BOLD}>
        {value.padStart(4)}
      </text>
    </box>
  );
};
