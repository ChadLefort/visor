import { withQuery } from '@visor/shared/api/route-path';
import { CodeSearchSchema } from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { rankFiles } from '@visor/shared/composer/mention-options';
import { MENTION_SEARCH_WAIT } from '@visor/shared/search';

import { useAnsweredTerm, useSearch } from '../backend/useSearch';

const SHOWN = 20;

export const useFileMatches = (folder: string | undefined, query: string | undefined) => {
  const { data, isFetching, isPlaceholderData } = useSearch({
    path:
      folder && query !== undefined
        ? withQuery(editorApiPath('search'), { folder, mode: 'files', q: query })
        : undefined,
    schema: CodeSearchSchema,
    wait: MENTION_SEARCH_WAIT,
  });

  const term = useAnsweredTerm(query ?? '', isPlaceholderData);

  const files =
    query !== undefined && data?.mode === 'files'
      ? rankFiles(term, data.files)
          .slice(0, SHOWN)
          .map(({ path }) => path)
      : [];

  return { files, searching: isFetching, isOld: isPlaceholderData };
};
