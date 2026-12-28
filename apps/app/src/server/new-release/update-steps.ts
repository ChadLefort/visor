import type { OwnUpdate } from '@visor/shared/link/link';

type Step = NonNullable<OwnUpdate['step']>;

const STEPS: Record<Step, { note: string; from: number }> = {
  checking: { note: 'Getting ready', from: 0 },
  downloading: { note: 'Downloading', from: 5 },
  unpacking: { note: 'Unpacking', from: 75 },
  installing: { note: 'Installing', from: 85 },
};

export const stepProgress = ({ step = 'checking', percent = 0 }: Partial<OwnUpdate>) =>
  step === 'downloading'
    ? STEPS.downloading.from +
      Math.round(((STEPS.unpacking.from - STEPS.downloading.from) * percent) / 100)
    : STEPS[step].from;

export const stepNote = ({ step = 'checking', percent, to }: Partial<OwnUpdate>) => {
  if (step === 'checking') return STEPS.checking.note;

  const what = `${STEPS[step].note}${to ? ` ${to}` : ''}`;

  return step === 'downloading' && percent !== undefined ? `${what}, ${percent}%` : what;
};
