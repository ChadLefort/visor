import type { ComponentProps } from 'react';

import { PlaceList } from './PlaceList';
import { useInstances } from './useInstances';

type PlacePickerProps = Omit<ComponentProps<typeof PlaceList>, 'self' | 'others'> & {
  project?: string;
};

export const PlacePicker = ({ project, ...list }: PlacePickerProps) => {
  const { self, others } = useInstances(project);

  return <PlaceList {...list} self={self} others={others} />;
};
