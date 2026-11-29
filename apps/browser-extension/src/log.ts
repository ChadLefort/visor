export const logFailure = (action: string) => (error: unknown) => {
  console.warn(`Visor ${action}:`, error instanceof Error ? error.message : 'unknown error');
};
