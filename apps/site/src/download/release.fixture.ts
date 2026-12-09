import { spyOn } from 'bun:test';

import { latestDownloads } from './release';

export const downloadsFor = async (assets: { name: string; browser_download_url: string }[]) => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ assets }));

  try {
    return await latestDownloads('token');
  } finally {
    fetch.mockRestore();
  }
};
