const LIMIT_MS = 300;

// oxlint-disable-next-line visor/comments -- refuses a run that takes far more work than reading its text once, by processor time so a busy machine doesn't fail it
export const quickly = <T>(run: () => T) => {
  const before = process.cpuUsage();
  const result = run();
  const { user, system } = process.cpuUsage(before);
  const took = (user + system) / 1000;

  if (took > LIMIT_MS) throw new Error(`Took ${Math.round(took)} ms of processor time.`);

  return result;
};
