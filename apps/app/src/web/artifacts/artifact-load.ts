import { useQuery } from '@tanstack/react-query';
import { apiErrorFrom } from '@visor/ui/api';

const UNREADABLE = 'The artifact could not be read.';

export const fetchArtifact = async (src: string, signal: AbortSignal) => {
  const response = await fetch(src, { signal }).catch(() => undefined);

  if (response?.ok) return response;

  throw response
    ? apiErrorFrom(response.status, await response.json().catch(() => null), UNREADABLE)
    : new Error(UNREADABLE);
};

export const artifactKey = (src: string) => ['artifact', src] as const;

// oxlint-disable-next-line visor/comments -- browsers hide a sandboxed frame's status from the page
// A sandboxed frame can't tell the app whether its page loaded, so the app asks alongside it.
export const useArtifactCheck = (src: string, { attempt = 0, enabled = true } = {}) =>
  useQuery({
    queryKey: [...artifactKey(src), 'check', attempt],
    queryFn: async ({ signal }) => {
      const response = await fetchArtifact(src, signal);

      await response.body?.cancel();

      return response.status;
    },
    enabled,
    // oxlint-disable-next-line visor/comments -- the frame made a request of its own that can't be asked about
    // A later success would vouch for a frame that already failed.
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
