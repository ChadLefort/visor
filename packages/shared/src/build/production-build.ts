export const REACT_DEVELOPMENT = 'Each child in a list should have a unique';

export const isAotAdvisory = (diagnostic: { level: string; message: string }) =>
  diagnostic.level !== 'error' && /^TS100\d+:/.test(diagnostic.message);
