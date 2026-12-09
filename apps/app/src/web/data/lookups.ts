import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

export const chunkIds = (ids: readonly string[], size: number) => {
  const sorted = [...new Set(ids)].sort();
  const chunks: string[][] = [];

  for (let start = 0; start < sorted.length; start += size) {
    chunks.push(sorted.slice(start, start + size));
  }

  return chunks;
};

export const useInvalidateOnChange = (count: number | undefined, queryKey: readonly unknown[]) => {
  const client = useQueryClient();
  const seen = useRef(count);

  useEffect(() => {
    if (count === undefined || seen.current === count) return;

    seen.current = count;
    void client.invalidateQueries({ queryKey });
  }, [client, count, queryKey]);
};
