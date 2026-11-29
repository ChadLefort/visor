import { useFrame } from '../data/store';

export const useAreaName = (id: string | undefined) =>
  useFrame('home')?.areas.find((area) => area.id === id)?.name;
