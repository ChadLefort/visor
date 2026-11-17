import { useFrame } from '../data/store';

/** The name of a room, from Home Assistant's areas. */
export const useAreaName = (id: string | undefined) =>
  useFrame('home')?.areas.find((area) => area.id === id)?.name;
