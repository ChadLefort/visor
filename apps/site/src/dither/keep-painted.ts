export const DOT = 3;

export const keepPainted = (canvas: HTMLCanvasElement, paint: (dot: number) => void) => {
  const box = canvas.parentElement;

  if (!box) return;

  const draw = () => {
    const { width, height } = box.getBoundingClientRect();

    canvas.width = Math.ceil(width / DOT);
    canvas.height = Math.ceil(height / DOT);
    canvas.style.width = `${canvas.width * DOT}px`;
    canvas.style.height = `${canvas.height * DOT}px`;

    if (canvas.width && canvas.height) paint(DOT);
  };

  const resized = new ResizeObserver(draw);
  const themed = new MutationObserver(draw);

  resized.observe(box);
  themed.observe(document.documentElement, { attributeFilter: ['data-site-theme'] });

  return () => {
    resized.disconnect();
    themed.disconnect();
  };
};
