import { THIS_INSTANCE } from '@visor/shared/workflow/orchestration';
import type { ComponentProps } from 'react';

import { PlaceList } from './PlaceList';
import { useInstances } from './useInstances';

type PlacePickerProps = Omit<ComponentProps<typeof PlaceList>, 'self' | 'others'> & {
  project?: string;
};

export const PlacePicker = ({ project, ...list }: PlacePickerProps) => {
  const { self, others } = useInstances(project);

  const here = others.length ? { url: THIS_INSTANCE, name: 'This computer' } : undefined;

  return <PlaceList {...list} self={self ?? here} others={others} />;
};
