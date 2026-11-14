export const scrollDistance = (
  action:
    | 'scroll-half-down'
    | 'scroll-half-up'
    | 'scroll-page-down'
    | 'scroll-page-up'
    | 'scroll-line-down'
    | 'scroll-line-up'
    | 'top'
    | 'bottom',
  height: number,
) => {
  switch (action) {
    case 'scroll-half-down':
      return height / 2;
    case 'scroll-half-up':
      return -height / 2;
    case 'scroll-page-down':
      return height * 0.9;
    case 'scroll-page-up':
      return -height * 0.9;
    case 'scroll-line-down':
      return 48;
    case 'scroll-line-up':
      return -48;
    case 'top':
      return Number.NEGATIVE_INFINITY;
    case 'bottom':
      return Number.POSITIVE_INFINITY;
  }
};
