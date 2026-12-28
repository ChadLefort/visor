export const wholePercents = (total: number, onPercent: (percent: number) => void) => {
  let last = -1;

  return (bytes: number) => {
    const percent = Math.min(100, Math.floor((bytes / total) * 100));

    if (!total || percent === last) return;

    last = percent;
    onPercent(percent);
  };
};
