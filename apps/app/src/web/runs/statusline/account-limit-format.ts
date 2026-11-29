const percentage = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export const formatPercent = (value: number) => percentage.format(value);

export const limitReset = ({ resetText }: { resetText?: string }) =>
  resetText ?? 'Reset time unavailable';
