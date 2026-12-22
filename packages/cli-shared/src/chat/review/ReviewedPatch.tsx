import { useChat } from '../screen/store';
import { Patch } from '../tool-calls/ToolBody';
import type { useReview } from './useReview';

type ReviewedPatchProps = Pick<ReturnType<typeof useReview>, 'diff' | 'cursor'> & {
  path: string;
  patch: string;
};

export const ReviewedPatch = ({ path, patch, diff, cursor }: ReviewedPatchProps) => {
  const focus = useChat((state) => state.focus);

  return (
    <box
      onMouseDown={({ y }) => {
        focus('transcript');
        cursor.pressAt(y);
      }}
      onMouseDrag={({ y }) => cursor.dragTo(y)}
    >
      <Patch patch={patch} path={path} ref={diff} />
    </box>
  );
};
