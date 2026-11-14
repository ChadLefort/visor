import { Bone } from '@visor/ui/Skeleton';
import { type FC, Fragment } from 'react';

// The pieces a section's skeleton is built from, in the classes of what they stand in for, so a
// bone is the size of its control and the form keeps its shape while its reads land.

/** A word or number not known yet, inside a sentence, so the sentence wraps as it will. */
export const InlineBone: FC<{ chars: number }> = ({ chars }) => (
  <Bone width={`${chars}ch`} className="settings-inline-bone" />
);

/**
 * Text that depends on what's loading, as a bone for each of its usual words, so it takes the lines
 * it will. A path or code breaks anywhere, as `breakAnywhere` lets its bones.
 */
export const TextBones: FC<{ text: string; breakAnywhere?: boolean }> = ({
  text,
  breakAnywhere = false,
}) =>
  // Each word by where it starts in the text, and each of its parts by where it starts in the word.
  [...text.matchAll(/\S+/g)].map(({ 0: word, index: start }) => (
    <Fragment key={start}>
      {start > 0 && ' '}
      {[...word.matchAll(breakAnywhere ? /.{1,3}/g : /.+/g)].map(({ 0: part, index: at }) => (
        <Bone
          key={at}
          width={`${part.length * (breakAnywhere ? 1 : 0.9)}ch`}
          className="settings-inline-bone"
        />
      ))}
    </Fragment>
  ));

type FieldBoneProps = {
  label: number;
  className?: string;
  /** A line of help under the control. */
  description?: boolean;
};

/** A field: its label over a control as tall as the app's, and any help under it. */
export const FieldBone: FC<FieldBoneProps> = ({ label, className, description = false }) => (
  <div className={className ? `field ${className}` : 'field'}>
    <span className="field-label">
      <Bone width={label} className="settings-inline-bone" />
    </span>
    <Bone height="var(--control-height)" className="bone-field" />
    {description && (
      <span className="field-description" slot="description">
        <Bone width="45%" className="settings-inline-bone" />
      </span>
    )}
  </div>
);
