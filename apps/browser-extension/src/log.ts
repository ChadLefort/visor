/** Logs a failure the extension carries on past, by what it was doing. */
export const logFailure = (action: string) => (error: unknown) => {
  console.warn(`Visor ${action}:`, error instanceof Error ? error.message : 'unknown error');
};
