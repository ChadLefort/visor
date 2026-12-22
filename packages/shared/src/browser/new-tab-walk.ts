export type WalkStep = 'up' | 'down' | 'left' | 'right';

export type WalkFrame = { x: number; y: number; width: number; height: number };

const middle = ({ x, y, width, height }: WalkFrame) => ({ x: x + width / 2, y: y + height / 2 });

const inLine = (frame: WalkFrame, line: WalkFrame) => {
  const { y } = middle(frame);

  return y > line.y && y < line.y + line.height;
};

const nearest = <Frame extends WalkFrame>(
  frames: readonly Frame[],
  away: (frame: Frame) => number,
) => frames.toSorted((a, b) => away(a) - away(b) || a.x - b.x)[0];

const across = <Frame extends WalkFrame>(
  here: Frame,
  others: readonly Frame[],
  step: 'left' | 'right',
) =>
  nearest(
    others.filter(
      (frame) => inLine(frame, here) && (step === 'right' ? frame.x > here.x : frame.x < here.x),
    ),
    ({ x }) => Math.abs(x - here.x),
  );

const between = <Frame extends WalkFrame>(
  here: Frame,
  others: readonly Frame[],
  step: 'up' | 'down',
) => {
  const from = middle(here);

  const ahead = others.filter((frame) =>
    step === 'down' ? middle(frame).y > here.y + here.height : middle(frame).y < here.y,
  );

  const line = nearest(ahead, (frame) => Math.abs(middle(frame).y - from.y));

  return (
    line &&
    nearest(
      ahead.filter((frame) => inLine(frame, line)),
      (frame) => Math.abs(middle(frame).x - from.x),
    )
  );
};

export const newTabWalk = <Frame extends WalkFrame>(
  here: Frame,
  step: WalkStep,
  frames: readonly Frame[],
): Frame | undefined => {
  const others = frames.filter((frame) => frame !== here);

  return step === 'left' || step === 'right'
    ? across(here, others, step)
    : between(here, others, step);
};
