export const saveHashed = async (
  response: Response,
  path: string,
  onBytes?: (bytes: number) => void,
) => {
  const hasher = new Bun.CryptoHasher('sha256');
  const sink = Bun.file(path).writer();
  let bytes = 0;

  try {
    for await (const chunk of response.body ?? []) {
      hasher.update(chunk);
      await sink.write(chunk);
      await sink.flush();
      bytes += chunk.length;
      onBytes?.(bytes);
    }
  } finally {
    await sink.end();
  }

  return hasher.digest('hex');
};
