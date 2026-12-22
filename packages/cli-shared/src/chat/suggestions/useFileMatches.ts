import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { CodeSearchSchema } from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { rankFiles } from '@visor/shared/composer/mention-options';
import { MENTION_SEARCH_WAIT } from '@visor/shared/search';

const SHOWN = 20;

export const useFileMatches = (folder: string | undefined, query: string | undefined) => {
  const { chats } = useApp();

  const { data } = useQuery({
    queryKey: ['chat', 'files', folder, query],
    queryFn:
      folder && query !== undefined
        ? async ({ signal }) => {
            await Bun.sleep(MENTION_SEARCH_WAIT);
            signal.throwIfAborted();

            const search = new URLSearchParams({ folder, mode: 'files', q: query });

            return chats.get(`${editorApiPath('search')}?${search}`, CodeSearchSchema, signal);
          }
        : skipToken,
    placeholderData: keepPreviousData,
    staleTime: 5000,
    retry: false,
  });

  if (!folder || query === undefined || data?.mode !== 'files') return [];

  return rankFiles(query, data.files)
    .slice(0, SHOWN)
    .map(({ path }) => path);
};
