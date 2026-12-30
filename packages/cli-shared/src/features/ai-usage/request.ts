export type UsageFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => Promise<Response>;

export type UsageRequestOptions = {
  fetch?: UsageFetch;
};
