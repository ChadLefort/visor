import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import type { PlaceRow } from '../file-editor/file-opener';
import { codeTreeOptions } from '../queries';

export const useListedPlaces = (directory: string, found: UseQueryResult<PlaceRow[]>) => {
  const tree = useQuery(codeTreeOptions(directory));
  const listed = new Set(tree.data?.files.map(({ path }) => path));

  return {
    places: (found.data ?? []).filter(({ path }) => listed.has(path)),
    pending: found.isPending || tree.isPending,
    failure: found.error ?? tree.error,
  };
};
