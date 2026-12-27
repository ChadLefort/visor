export const evaluated = (expression: unknown, side = 1): unknown => {
  if (expression === 'document.hidden') return false;

  if (String(expression).includes('devicePixelRatio')) {
    return { width: side, height: side, scale: 1, top: 0, page: side };
  }

  return true;
};
