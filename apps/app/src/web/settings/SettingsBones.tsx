import { Bone } from '@visor/ui/feedback/Skeleton';
import { Fragment } from 'react';
import type { FC } from 'react';

export const InlineBone: FC<{ chars: number }> = ({ chars }) => (
  <Bone width={`${chars}ch`} className="settings-inline-bone" />
);

export const TextBones: FC<{ text: string; breakAnywhere?: boolean }> = ({
  text,
  breakAnywhere = false,
}) =>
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
  description?: boolean;
};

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
