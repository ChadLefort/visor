const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const settleEach = async <Item>(
  items: readonly Item[],
  run: (item: Item) => Promise<unknown>,
  name: (item: Item) => string,
  failed: string,
) => {
  const results = await Promise.allSettled(items.map(run));
  const done = items.filter((_, index) => results[index]?.status === 'fulfilled');

  const failures = items.flatMap((item, index) => {
    const result = results[index];

    return result?.status === 'rejected' ? [`${name(item)} (${reason(result.reason)})`] : [];
  });

  const failure = failures.length
    ? new Error(`${failures.length} ${failed}: ${failures.join(', ')}.`)
    : undefined;

  return { done, failure };
};
