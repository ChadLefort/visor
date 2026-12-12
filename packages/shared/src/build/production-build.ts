// Bun builds a library's development code unless NODE_ENV says production, so React would ship its
// development build, warnings and all.
export const PRODUCTION_DEFINE = { 'process.env.NODE_ENV': '"production"' };

export const REACT_DEVELOPMENT = 'Each child in a list should have a unique';

export const isAotAdvisory = (diagnostic: { level: string; message: string }) =>
  diagnostic.level !== 'error' && /^TS100\d+:/.test(diagnostic.message);
