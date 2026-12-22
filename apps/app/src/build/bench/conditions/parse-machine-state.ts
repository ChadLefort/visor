const numberIn = (text: string, pattern: RegExp) => {
  const value = Number(pattern.exec(text)?.[1]);

  if (!Number.isFinite(value)) throw new Error(`Can't read the machine's state from ${text}`);

  return value;
};

export const parseMachineState = (
  power: string,
  thermal: string,
  memory: string,
  load: number,
) => ({
  peakLoad: load,
  // oxlint-disable-next-line visor/comments -- pmset names the setting powermode on Macs with a high power mode
  // 1 is low power under either name. A Mac with neither has no such mode.
  lowPower: /\b(?:low)?powermode\s+1\b/.test(power),
  thermalPressure: numberIn(thermal, /thermalpressurelevel\s+(\d+)/),
  freeMemoryPercent: numberIn(memory, /^(\d+)$/m),
  swapBytes: numberIn(memory, /used = ([\d.]+)M/) * 1024 ** 2,
});
